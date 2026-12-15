// Prints the plain-English summary for one or more protocols from a running server.
// Usage: node scripts/ask.mjs <port> <protocol> [protocol...]
const [port, ...names] = process.argv.slice(2);
for (const name of names) {
  const res = await fetch(`http://127.0.0.1:${port}/api/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'solgov_protocol_summary', arguments: { protocol: name } } }),
  });
  const r = (await res.json()).result;
  const d = JSON.parse(r.content[0].text);
  console.log(`=== ${d.protocol ?? name}`);
  console.log(r.isError ? d.error : d.plainEnglish.join('\n'));
}
