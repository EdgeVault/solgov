#!/usr/bin/env node
// solgov MCP server, local (stdio) entry for desktop and IDE clients. The remote connector is http.ts.
// Read-only tools over solgov.xyz's public data; see tools.ts.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { INSTRUCTIONS, registerTools, SERVER_NAME, VERSION } from './tools.js';

async function main() {
  const server = new McpServer({ name: SERVER_NAME, version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server);
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error('solgov-mcp failed to start:', err);
  process.exit(1);
});
