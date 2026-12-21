// solgov MCP server, remote entry: the connector people add in Claude (Settings > Connectors) at
// https://solgov.xyz/api/mcp.
//
// Request path: client -> Vercel rewrite (/api/*) -> Cloudflare -> solgov-api (port 3847), which forwards
// /api/mcp to this process on 127.0.0.1.
//
// Stateless Streamable HTTP with JSON responses: a fresh server and transport per POST, no session and no
// SSE stream, so GET and DELETE answer 405. No sign-in: every tool reads public data.
//
//   405  GET or DELETE
//   403  a browser Origin that is not solgov.xyz's own (requests without Origin, such as Claude's, go on)
//   413  a body over 64 KB
//   429  over the per-client or overall request limit
//
// Requests from Claude arrive from Anthropic's servers, so one address carries many users: the per-client
// limit is generous and the overall cap protects the box. Nothing identifying is logged; the client
// address is held in memory for the current minute only, to apply the limit. Request logs are kept 30 days.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { INSTRUCTIONS, registerTools, SERVER_NAME, TOOL_NAMES, VERSION } from './tools.js';

const PORT = parseInt(process.env.SOLGOV_MCP_PORT || '3848', 10);
const HOST = process.env.SOLGOV_MCP_HOST || '127.0.0.1';
const MAX_BODY = 64 * 1024;
const WINDOW_MS = 60_000;
const PER_CLIENT_MAX = parseInt(process.env.SOLGOV_MCP_CLIENT_LIMIT || '300', 10);
const GLOBAL_MAX = parseInt(process.env.SOLGOV_MCP_GLOBAL_LIMIT || '1500', 10);
const ALLOWED_ORIGINS = new Set(['https://solgov.xyz', 'https://www.solgov.xyz', ...(process.env.SOLGOV_MCP_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)]);
const PATHS = new Set(['/mcp', '/api/mcp']);

// Request log: one line per request (time, method or tool name, status, duration; never inputs or
// addresses), in daily files that are deleted after LOG_RETENTION_DAYS. This is what the connector's
// privacy policy describes, so it does not depend on pm2's log rotation settings.
const LOG_DIR = process.env.SOLGOV_MCP_LOG_DIR || path.join(process.cwd(), 'logs');
const LOG_RETENTION_DAYS = 30;
fs.mkdirSync(LOG_DIR, { recursive: true });

function logRequest(line: string) {
  const day = new Date().toISOString().slice(0, 10);
  fs.appendFile(path.join(LOG_DIR, `requests-${day}.log`), line + '\n', () => {});
}

function pruneLogs() {
  const cutoff = new Date(Date.now() - LOG_RETENTION_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const f of fs.readdirSync(LOG_DIR)) {
    const m = /^requests-(\d{4}-\d{2}-\d{2})\.log$/.exec(f);
    if (m && m[1] < cutoff) fs.rmSync(path.join(LOG_DIR, f), { force: true });
  }
}
pruneLogs();
setInterval(pruneLogs, 6 * 3600_000).unref();

type Bucket = { count: number; start: number };
const buckets = new Map<string, Bucket>();
const globalBucket: Bucket = { count: 0, start: Date.now() };

function bump(b: Bucket, max: number, now: number): boolean {
  if (now - b.start >= WINDOW_MS) { b.count = 0; b.start = now; }
  if (b.count >= max) return false;
  b.count++;
  return true;
}

// First X-Forwarded-For entry is the client as Vercel saw it.
function clientKey(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.start >= WINDOW_MS) buckets.delete(k);
}, WINDOW_MS).unref();

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', error: { code, message }, id: null });

function readBody(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { chunks.length = 0; resolve(null); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

// Tool names in a request, for the one-line log. No arguments or addresses are logged.
// Only names from a fixed list are logged, so nothing a client sends lands on disk verbatim.
const KNOWN_METHODS = new Set(['initialize', 'notifications/initialized', 'ping', 'tools/list', 'tools/call', 'prompts/list', 'resources/list', 'resources/templates/list']);
const KNOWN_TOOLS = new Set<string>(TOOL_NAMES);
function describe(body: unknown): string {
  const msgs = Array.isArray(body) ? body : [body];
  return msgs.map((m: any) => {
    const method = KNOWN_METHODS.has(m?.method) ? m.method : 'other';
    if (method !== 'tools/call') return method;
    return `tools/call:${KNOWN_TOOLS.has(m?.params?.name) ? m.params.name : 'other'}`;
  }).join(',');
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/health') return send(res, 200, { ok: true, name: SERVER_NAME, version: VERSION });
  if (!PATHS.has(url.pathname)) return send(res, 404, { error: 'Not found. The solgov MCP endpoint is /api/mcp.' });

  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.length > 0 && !ALLOWED_ORIGINS.has(origin)) {
    return send(res, 403, rpcError(-32000, 'Origin not allowed.'));
  }
  if (req.method === 'GET' || req.method === 'DELETE') {
    return send(res, 405, rpcError(-32000, 'Method not allowed. This server is stateless and answers POST only.'), { Allow: 'POST' });
  }
  if (req.method !== 'POST') return send(res, 405, rpcError(-32000, 'Method not allowed.'), { Allow: 'POST' });

  const now = Date.now();
  if (!bump(globalBucket, GLOBAL_MAX, now)) return send(res, 429, rpcError(-32000, 'solgov is handling a lot of requests. Try again in a minute.'), { 'Retry-After': '60' });
  const key = clientKey(req);
  let b = buckets.get(key);
  if (!b) { b = { count: 0, start: now }; buckets.set(key, b); }
  if (!bump(b, PER_CLIENT_MAX, now)) return send(res, 429, rpcError(-32000, 'Too many requests from this client. Try again in a minute.'), { 'Retry-After': '60' });

  const raw = await readBody(req);
  if (raw === null) {
    // Answered first and cut off a second later, so the client sees the 413 rather than a dropped connection.
    res.on('finish', () => setTimeout(() => req.destroy(), 1000).unref());
    return send(res, 413, rpcError(-32000, 'Request body too large.'), { Connection: 'close' });
  }
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return send(res, 400, rpcError(-32700, 'Parse error: the request body is not valid JSON.')); }

  const started = Date.now();
  const server = new McpServer({ name: SERVER_NAME, version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server);
  // The web-standard transport returns a Response, written out here so Node does its own framing
  // (the SDK's Node adapter declared chunked encoding but wrote an unchunked body).
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(', '));
    }
    // The spec asks clients to accept both JSON and SSE, and the SDK refuses with 406 otherwise. Some
    // clients send only application/json or no Accept at all; this server always answers in JSON, so
    // those requests are served rather than refused.
    const accept = headers.get('accept') || '';
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) headers.set('accept', 'application/json, text/event-stream');
    const request = new Request(`http://localhost${url.pathname}`, { method: 'POST', headers, body: raw });
    const response = await transport.handleRequest(request, { parsedBody: body });
    const text = await response.text();
    const outHeaders: Record<string, string> = { 'Cache-Control': 'no-store' };
    response.headers.forEach((v, k) => { if (k !== 'transfer-encoding' && k !== 'content-length' && k !== 'connection') outHeaders[k] = v; });
    res.writeHead(response.status, outHeaders);
    res.end(text);
    logRequest(`${new Date().toISOString()} ${describe(body)} ${response.status} ${Date.now() - started}ms`);
  } finally {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  }
}

const httpServer = http.createServer((req, res) => {
  handle(req, res).catch((e: any) => {
    logRequest(`${new Date().toISOString()} error ${String(e?.name || 'Error').slice(0, 40)}`);
    send(res, 500, rpcError(-32603, 'solgov could not process this request. Try again shortly.'));
  });
});

// Node closes an idle connection after 5 seconds by default, and a request sent on it at that moment fails.
httpServer.keepAliveTimeout = 65_000;

httpServer.listen(PORT, HOST, () => {
  console.log(`solgov MCP ${VERSION} listening on http://${HOST}:${PORT}/api/mcp`);
});
