// Protocol-level self-test of the remote server: starts dist/solgov-mcp-http.cjs on a spare port and
// calls it the way a client does. Exits non-zero on any failure.
import { spawn } from 'node:child_process';

const PORT = 38480 + Math.floor(Math.random() * 100);
const URL_ = `http://127.0.0.1:${PORT}/api/mcp`;
const child = spawn(process.execPath, ['dist/solgov-mcp-http.cjs'], { env: { ...process.env, SOLGOV_MCP_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

async function rpc(method, params, id = 1, headers = {}) {
  const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

try {
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => { if (String(d).includes('listening')) resolve(); });
    setTimeout(() => reject(new Error('server did not start')), 10000);
  });

  const init = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'selftest', version: '1' } });
  ok(init.status === 200 && init.json?.result?.serverInfo?.name === 'solgov', `initialize -> ${init.status} ${init.json?.result?.serverInfo?.name} ${init.json?.result?.serverInfo?.version}`);
  ok(typeof init.json?.result?.instructions === 'string', 'initialize returns instructions');

  const list = await rpc('tools/list', {});
  const tools = list.json?.result?.tools || [];
  ok(tools.length === 19, `tools/list -> ${tools.length} tools`);
  for (const t of tools) ok(t.title && t.annotations?.title && t.annotations?.readOnlyHint === true && t.name.length <= 64, `annotations on ${t.name}`);

  const calls = [
    ['solgov_list_protocols', {}],
    ['solgov_protocol_summary', { protocol: 'Kamino' }],
    ['solgov_protocol_summary', { protocol: 'marginfi' }],
    ['solgov_protocol_summary', { protocol: 'Velocity' }],
    ['solgov_protocol_summary', { protocol: 'Adrena' }],
    ['solgov_security_guides', {}],
    ['solgov_security_guides', { protocol: 'Kamino' }],
    ['solgov_security_guides', { protocol: 'Velocity' }],
    ['solgov_security_guides', { protocol: 'Adrena' }],
    ['solgov_circuit_breakers', {}],
    ['solgov_circuit_breakers', { protocol: 'Jupiter Perps' }],
    ['solgov_exploit_history', {}],
    ['solgov_exploit_history', { protocol: 'Hylo' }],
    ['solgov_exploit_history', { chain: 'all', since: '2026-11-01' }],
    ['solgov_explain_terms', { term: 'timelock' }],
    ['solgov_explain_terms', {}],
    ['solgov_get_governance', { protocol: 'Orca' }],
    ['solgov_recent_events', { limit: 5 }],
    ['solgov_changelog', { protocol: 'Kamino', limit: 5 }],
    ['solgov_pending_upgrades', { protocol: 'Loopscale' }],
    ['solgov_signer_independence', { team: 'Kamino' }],
    ['solgov_verified_builds', { protocol: 'Kamino' }],
    ['solgov_upgrade_cadence', {}],
    ['solgov_health', {}],
    ['solgov_stride_mapping', {}],
    ['solgov_money_at_risk', {}],
    ['solgov_money_at_risk', { protocol: 'sanctum' }],
    ['solgov_money_at_risk', { protocol: 'USDC', lostPercent: 10 }],
    ['solgov_money_at_risk', { protocol: 'Pyth' }],
    ['solgov_audits_and_bounties', {}],
    ['solgov_audits_and_bounties', { protocol: 'Kamino' }],
    ['solgov_outside_tokens', {}],
    ['solgov_outside_tokens', { token: 'usdc' }],
    ['solgov_outside_tokens', { token: 'WBTC' }],
    ['solgov_staked_sol', {}],
    ['solgov_staked_sol', { token: 'jitosol' }],
  ];
  const results = {};
  let id = 10;
  for (const [name, args] of calls) {
    const r = await rpc('tools/call', { name, arguments: args }, id++);
    const res = r.json?.result;
    const text = res?.content?.[0]?.text || '';
    ok(r.status === 200 && res && !res.isError && text.length > 2, `${name} ${JSON.stringify(args)} -> ${r.status}${res?.isError ? ' ERROR ' + text.slice(0, 200) : ''} (${text.length} chars)`);
    results[`${name}:${JSON.stringify(args)}`] = text;
  }

  const amb = await rpc('tools/call', { name: 'solgov_protocol_summary', arguments: { protocol: 'Jupiter' } }, 90);
  ok(amb.json?.result?.isError === true && /more than one/.test(amb.json.result.content[0].text), 'ambiguous name returns candidates');
  const unk = await rpc('tools/call', { name: 'solgov_protocol_summary', arguments: { protocol: 'NotAProtocol' } }, 91);
  ok(amb.json && unk.json?.result?.isError === true && /not a protocol solgov tracks/.test(unk.json.result.content[0].text), 'unknown name returns a clear message');

  const get = await fetch(URL_);
  ok(get.status === 405, `GET -> ${get.status}`);
  const bad = await rpc('tools/list', {}, 92, { Origin: 'https://evil.example' });
  ok(bad.status === 403, `foreign Origin -> ${bad.status}`);
  const good = await rpc('tools/list', {}, 93, { Origin: 'https://solgov.xyz' });
  ok(good.status === 200, `solgov.xyz Origin -> ${good.status}`);

  const post = (body) => fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const big = await post({ x: 'a'.repeat(70_000) });
  ok(big.status === 413, `body over 64 KB -> ${big.status}`);
  const batch = await post(Array.from({ length: 101 }, (_, id) => ({ jsonrpc: '2.0', id, method: 'ping' })));
  ok(batch.status === 400, `batch of 101 -> ${batch.status}`);

  console.log(results['solgov_money_at_risk:{}'].slice(0, 700));
  console.log(results['solgov_money_at_risk:{"protocol":"sanctum"}']);
  console.log(results['solgov_money_at_risk:{"protocol":"USDC","lostPercent":10}'].slice(0, 900));
  console.log(results['solgov_money_at_risk:{"protocol":"Pyth"}'].slice(0, 700));
  const k = JSON.parse(results['solgov_protocol_summary:{"protocol":"Kamino"}'] || '{}');
  console.log('\n--- Kamino plainEnglish ---\n' + (k.plainEnglish || []).join('\n'));
  console.log('sources:', JSON.stringify(k.sources));
  const m = JSON.parse(results['solgov_protocol_summary:{"protocol":"marginfi"}'] || '{}');
  console.log('\nmarginfi ->', m.protocol, '| Velocity ->', JSON.parse(results['solgov_protocol_summary:{"protocol":"Velocity"}'] || '{}').protocol);
  const a = JSON.parse(results['solgov_protocol_summary:{"protocol":"Adrena"}'] || '{}');
  console.log('\n--- Adrena plainEnglish ---\n' + (a.plainEnglish || []).join('\n'));
  const sq = JSON.parse(results['solgov_security_guides:{"protocol":"Kamino"}'] || '{}');
  console.log('\n--- Kamino guides ---\n' + sq.context + '\n' + sq.sharedMinimum?.result + ' | ' + JSON.stringify(sq.byGuide) + '\n' + sq.table);
  const all = JSON.parse(results['solgov_security_guides:{}'] || '{}');
  console.log('\n' + all.summary + '\n' + all.table);
} catch (e) {
  console.error('selftest error:', e); failures++;
} finally {
  child.kill();
  console.log(`\n${failures ? failures + ' FAILURE(S)' : 'ALL PASS'}`);
  process.exit(failures ? 1 : 0);
}
