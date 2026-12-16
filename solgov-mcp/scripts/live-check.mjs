// Calls the public connector URL end to end: initialize, tools/list, two tool calls.
const URL_ = process.argv[2] || 'https://solgov.xyz/api/mcp';
const call = async (id, method, params) => {
  const r = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j, t };
};
const i = await call(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'live-check', version: '1' } });
console.log('initialize', i.status, i.j?.result?.serverInfo ?? i.t.slice(0, 200));
const l = await call(2, 'tools/list', {});
console.log('tools/list', l.status, (l.j?.result?.tools || []).length, 'tools');
for (const [n, a] of [['solgov_protocol_summary', { protocol: 'Jupiter Perps' }], ['solgov_exploit_history', { since: '2026-12-01' }]]) {
  const c = await call(3, 'tools/call', { name: n, arguments: a });
  const d = JSON.parse(c.j?.result?.content?.[0]?.text || '{}');
  console.log(n, c.status, c.j?.result?.isError ? 'ERROR' : 'ok');
  if (d.plainEnglish) console.log('  ' + d.plainEnglish.join('\n  ') + '\n  sources: ' + JSON.stringify(d.sources));
  if (d.incidents) console.log('  ' + d.incidents.map(x => `${x.date} ${x.protocol} ${x.amountUsd}`).join('\n  '));
}
const g = await fetch(URL_);
console.log('GET', g.status);
