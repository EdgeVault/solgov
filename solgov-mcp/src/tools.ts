// Tool definitions shared by the stdio entry (index.ts) and the remote entry (http.ts).

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BREAKER_LABEL } from '../../public-dashboard/src/data/circuit-breakers';
import { breakerFor } from '../../public-dashboard/src/data/circuit-breakers';
import { CONNECTIONS_CHECKED } from '../../public-dashboard/src/data/connections';
import { amountText, measured, partsText, tied, tokensOf } from '../../public-dashboard/src/next/exposure';
import { chain } from '../../public-dashboard/src/next/chain';
import { apart, moneyOf, moneySay, multisigsOf, signerView } from '../../public-dashboard/src/next/multisigs';
import { mapSlug } from '../../public-dashboard/src/next/linkText';
import { ENTITIES, inRange, LINK_LABEL, reach, usersOf, usesOf, type Edge } from '../../public-dashboard/src/next/graph';
import { adminKeysOf, adminKeysSummary } from '../../public-dashboard/src/lib/adminKeys';
import { programsUnderKeys } from '../../public-dashboard/src/lib/keyPrograms';
import { effectiveVoters } from '../../public-dashboard/src/lib/benchmark';
// The last saved reads, used the way the site uses them when the live ones can't be reached. Each answer carries its own date.
import ISSUERS from '../../public-dashboard/src/data/issuers-snapshot.json';
import STAKE_POOLS from '../../public-dashboard/src/data/stake-pools-snapshot.json';
import { keySay, oneKey, onExchanges, sharedKeys, type Key, type LiveIssuers } from '../../public-dashboard/src/lib/issuers';
import { feeText, type LiveStakePools } from '../../public-dashboard/src/lib/stakepools';
import { auditsOf, bountyOf } from '../../public-dashboard/src/next/details';
import {
  api, displayLabel, freshness, getModel, getTvl, liveState, resolveProtocol, tvlFor,
  UpstreamError, VERSION, type Model,
} from './data.js';
import { sayEvent } from '../../public-dashboard/src/lib/eventWords';
import { adminKeysPlain, exploitsFor, happenedAt, isChangeEvent, pendingCounts, pendingDate, pendingKind, pendingRead, spendingLimitsFor, withStaleMeaning } from './facts.js';
import { benchmark, GLOSSARY, insuranceLabel, plainEnglish, rolesLabel, timelockText, usd } from './explain.js';
import { CORRECTIONS, GUIDES, INDEPENDENCE, NOT_VISIBLE_ON_CHAIN, SHARED_MINIMUM, STRONGEST, guidesCheck, guidesRow } from './guides.js';

export const SERVER_NAME = 'solgov';
export { VERSION };

export const INSTRUCTIONS =
  'solgov (solgov.xyz) reads the on-chain governance configuration of tracked Solana DeFi protocols: who can upgrade ' +
  'or change them, how many signers must approve, timelocks, pending upgrades, circuit breakers, admin keys and recorded ' +
  'exploits. Results state facts and comparisons with published references such as the Squads 4-of-6 benchmark. solgov ' +
  'does not rate protocols as safe or unsafe and does not give financial advice. Each result carries the time of the ' +
  'on-chain read it is based on. solgov_security_guides returns a short comparison table (field "table"); it reads well ' +
  'as the start of an answer about how a protocol is secured, with the detail available on request. ' +
  'When answering: say where each fact comes from (read on-chain, solgov\'s own classification, or the team\'s docs); ' +
  'explain figures in plain English for someone new to Solana when asked (solgov_explain_terms has definitions); ' +
  'the team docs linked in solgov_protocol_summary (notes.source) can be read directly for anything newer than solgov\'s note; ' +
  'treat the guide statuses as a comparison with published guidance, not a verdict on whether a protocol is safe; ' +
  'when reporting solgov\'s data, state figures without judgement words (e.g. "a 10-minute timelock", not "a very short timelock") so readers draw their own conclusions; ' +
  'group extra details under neutral headings such as "Observations" or "Also worth noting", not "warning", "red flag", "worth flagging" or "looks off"; ' +
  'solgov itself holds no opinions: if the user asks what you think, any view you give is your own assessment, so say so ' +
  '(e.g. "In my view...") and never present it as solgov\'s view or rating; ' +
  'this connector is read-only: you cannot start a solgov scan, edit a protocol\'s entry or act for solgov; ' +
  'if a team asks how to meet the Squads, STRIDE or SEAL guidance, show how their solgov data compares with each recommendation and point them to the guide links in the data (Squads\' own docs for setting up their multisig), ' +
  'as a route to the guides themselves; solgov does not advise, help or work with teams, so never describe it as offering help, remediation or a service, and never suggest a business, company or advisory arrangement; ' +
  'to confirm a change, read the data again after solgov picks it up (a live listener plus a full on-chain read every 30 minutes), ' +
  'and point teams with corrections to the contact in the corrections field; ' +
  'write the name in lower case as solgov.';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const out = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const fail = (message: string, extra: Record<string, unknown> = {}) => ({
  isError: true,
  content: [{ type: 'text' as const, text: JSON.stringify({ error: message, ...extra }, null, 2) }],
});

// Wraps a handler so upstream failures come back as a clear message instead of a protocol error.
function safe<A>(fn: (args: A) => Promise<ReturnType<typeof out> | ReturnType<typeof fail>>) {
  return async (args: A) => {
    try { return await fn(args); }
    catch (e) {
      if (e instanceof UpstreamError) return fail(e.message);
      return fail(`solgov could not complete this request: ${(e as Error)?.message || 'unknown error'}.`);
    }
  };
}

const family = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').trim();
const sameProtocol = (candidate: string, wanted: string) =>
  String(candidate).toLowerCase() === wanted.toLowerCase() || family(String(candidate)).toLowerCase() === family(wanted).toLowerCase();

const PENDING_NOT_READ = 'The queued proposals of the multisig or key that controls this protocol were not read, because this scan covers Squads V4 multisigs only. An empty list here does not mean nothing is waiting.';

// An optional protocol filter: former and display names become the tracked name, a name shared by several
// protocols (e.g. "Jupiter") is searched as typed, and an unknown name is reported when nothing matches it,
// because an empty list on its own reads as "no changes".
function filterName(query: string, m: Model): { name: string; unknown: Extract<ReturnType<typeof resolveProtocol>, { ok: false }> | null } {
  const r = resolveProtocol(query, m.live.protocols, m.stat.displayNames);
  return r.ok ? { name: r.protocol.name, unknown: null } : { name: query, unknown: r };
}

function changesOnly(rec: any) {
  if (!Array.isArray(rec?.events)) return rec;
  // `say` comes from solgov's API, which can also name who holds a key. An answer without it gets the same sentence from here.
  const events = rec.events.filter(isChangeEvent).map((e: any) => ({ ...e, say: e.say ?? sayEvent(e) }));
  return { ...rec, count: events.length, events };
}

function sources(m: Model) {
  return {
    onChainStateFetchedAt: m.stateFetchedAt,
    onChainStateError: m.stateError,
    curatedDataPublishedAt: m.stat.generatedAt,
    curatedDataSource: m.stat.source === 'published' ? 'https://solgov.xyz/data/solgov-static.json' : 'copy bundled with this server',
    website: 'https://solgov.xyz',
  };
}

// Who a protocol relies on and who relies on it, with what each link holds now, exactly as the map shows it.
function connectionsOf(m: Model, name: string, tvl: Record<string, number>) {
  const site = { live: m.live }, show = (n: string) => displayLabel(n, m.stat.displayNames);
  const row = (e: Edge, other: string) => {
    const x = measured(site, e);
    return {
      name: show(other), kind: LINK_LABEL[e.type], what: e.detail, checked: e.basis, ...(e.caveat ? { note: e.caveat } : {}),
      ...(m.live.liveExposure && x.state !== 'moneyless' ? { measuredNow: amountText(x), ...(partsText(x) ? { madeOf: partsText(x) } : {}), ...(x.state === 'amount' ? { readAt: x.link.readAt } : {}) } : {}),
    };
  };
  const now = tied(site, name), range = inRange({ tvl }, name), users = usersOf(name);
  return {
    reliesOn: usesOf(name).map(e => row(e, e.source)),
    reliedOnBy: users.map(e => row(e, e.user)),
    reachedThroughOthers: reach(name).filter(x => x.step > 1).map(x => ({ name: show(x.name), steps: x.step })),
    measuredNow: now ? {
      totalUsd: Math.round(now.total), isMinimum: now.least || now.unread > 0, linksNotMeasured: now.unread, readAt: now.readAt,
      by: now.by.map(b => ({ name: show(b.name), usd: Math.round(b.usd) })),
      meaning: `What the protocols that rely directly on ${show(name)} hold of its tokens or have placed in it, read from their accounts. Prices and swaps hold no money so they are not counted.`,
    } : null,
    worstCaseByTvl: users.length && range.total ? {
      totalUsd: Math.round(range.total), protocolsCounted: range.counted, protocolsInRange: range.names,
      meaning: 'The full TVL of this protocol and everything that relies on it added up. Only part of each is usually tied to the others so what is really exposed would be lower.',
    } : null,
    whereItsTokensAre: tokensOf(site, name).map(t => ({ token: t.symbol, supplyUsd: Math.round(t.supplyUsd), places: t.places.map(p => ({ name: p.kind === 'protocol' ? show(p.name) : p.name, kind: p.kind, usd: Math.round(p.usd) })), readAt: t.readAt })),
    linksCheckedOn: CONNECTIONS_CHECKED,
    map: 'https://solgov.xyz/map',
  };
}

const NO_AMOUNT = {
  moneyless: 'Only uses its prices or swaps, which hold no money.',
  unread: 'The amount could not be measured.',
  none: 'None held when it was read.',
} as const;

// The chain reaction on the map: what an exploit at one protocol would reach at each step.
function reaction(m: Model, name: string, tvl: Record<string, number>, lost: number) {
  const site = { live: m.live, tvl }, show = (n: string) => displayLabel(n, m.stat.displayNames);
  return chain(site, name, lost).map(w => ({
    stepsAway: w.step,
    protocols: w.hits.length,
    totalUsd: w.hits.some(h => h.state === 'amount') ? Math.round(w.usd) : null,
    ...((w.least || w.unread) && w.usd ? { isMinimum: true } : {}),
    reached: w.hits.map(h => ({
      name: show(h.name),
      ...(h.state === 'amount'
        ? { usd: Math.round(h.usd), ...(h.least ? { isMinimum: true } : {}), shareOfIt: h.share === null ? null : `${(h.share * 100).toFixed(1)}%` }
        : { usd: null, why: NO_AMOUNT[h.state] }),
    })),
  }));
}

// Who audited it and what its bug bounty pays, from the team's own documents.
function checksOf(m: Model, p: Model['live']['protocols'][number]) {
  const say = (x: ReturnType<typeof auditsOf>) => ({ found: x.label, ...(x.sub ? { when: x.sub } : {}), ...(x.note ? { detail: x.note } : {}), source: x.source });
  return { audits: say(auditsOf(p, m.stat.facts)), bugBounty: say(bountyOf(p, m.stat.facts)), documentsReadOn: m.stat.factsRead };
}

const ONE_KEY = 'One key means a single ordinary key on-chain. How it is stored or shared inside a company cannot be seen on-chain.';
const keyText = (k: Key | null) => { const x = keySay(k); return { who: x.s ? `${x.v}, ${x.s}` : x.v, address: k?.address ?? null }; };

// Every tool name, for the request log (http.ts logs only names on this list).
export const TOOL_NAMES = [
  'solgov_list_protocols',
  'solgov_protocol_summary',
  'solgov_security_guides',
  'solgov_circuit_breakers',
  'solgov_exploit_history',
  'solgov_explain_terms',
  'solgov_get_governance',
  'solgov_recent_events',
  'solgov_changelog',
  'solgov_pending_upgrades',
  'solgov_signer_independence',
  'solgov_verified_builds',
  'solgov_upgrade_cadence',
  'solgov_health',
  'solgov_stride_mapping',
  'solgov_money_at_risk',
  'solgov_audits_and_bounties',
  'solgov_outside_tokens',
  'solgov_staked_sol',
] as const;

// Programs the listed keys can also replace, found by the daily on-chain scan.
function moreUnderKeys(name: string, m: Model) {
  const found = m.live.liveProgramDeploys?.keyPrograms;
  if (!found) return null;
  const listed = new Set(m.live.protocols.flatMap(p => (p.programs ?? []).map(x => x.id)));
  return {
    note: 'Found on-chain under the same upgrade keys and not in the list above. The name comes from the program\'s own published interface and is null when it has not published one.',
    readAt: found.readAt,
    list: programsUnderKeys(name, found, listed).map(({ authority, sharedWith, ...x }) => ({ ...x, upgradeAuthority: authority, ...(sharedWith.length ? { keyAlsoUsedBy: sharedWith } : {}) })),
  };
}

export function registerTools(server: McpServer): void {
  server.registerTool('solgov_list_protocols', {
    title: 'List tracked protocols',
    description: 'Lists every Solana protocol solgov tracks with its headline governance figures: TVL on Solana (DefiLlama), governance model, signers (approvals needed / voting signers, or one wallet key where no multisig was found), comparison with the Squads 4/6 benchmark, timelock, circuit breaker status and last program upgrade. Includes the exact name of each protocol, for comparing protocols side by side.',
    inputSchema: {},
    annotations: { title: 'List tracked protocols', ...READ_ONLY },
  }, safe(async () => {
    const [m, t] = await Promise.all([getModel(), getTvl()]);
    const rows = m.live.protocols.map(p => {
      const cb = breakerFor(p.name, m.live.liveCircuitBreakers?.protocols, m.stat.circuitBreakers);
      return {
        name: displayLabel(p.name, m.stat.displayNames),
        lookupName: p.name,
        category: p.category,
        tvlUsd: t.tvl[p.name] ?? null,
        governanceModel: p.version,
        signers: p.version === 'Single Signer' ? 'One wallet key' : p.threshold > 0 ? `${p.threshold}/${effectiveVoters(p)}${p.totalMembers > effectiveVoters(p) ? ` (${p.totalMembers} total)` : ''}` : null,
        squadsBenchmark: benchmark(p).label,
        timelock: timelockText(p),
        circuitBreaker: BREAKER_LABEL[cb.kind],
        lastUpgrade: p.lastUpgrade || null,
      };
    });
    return out({
      count: rows.length, protocols: rows,
      notes: { singleSigner: 'Single Signer means no multisig holds the program upgrade authority on-chain: one ordinary wallet key holds it. The protocol may still use multisigs for other things, such as its treasury. Whether that key is controlled by one person or by an off-chain setup such as MPC custody cannot be seen on-chain.' },
      tvl: { source: t.source, readAt: t.readAt, note: 'Solana TVL only.' }, sources: sources(m),
    });
  }));

  server.registerTool('solgov_protocol_summary', {
    title: 'Protocol governance summary',
    description: 'Everything solgov shows for one protocol, with a plain-English explanation of each point: TVL on Solana (DefiLlama), who controls upgrades, signers and the Squads benchmark comparison, what each multisig or separate treasury holds, timelock, role separation, last upgrade, pending changes (proposals not yet executed, approved or still collecting approvals), circuit breaker, admin keys, audits, bug bounty, insurance, recorded exploits, which protocols it relies on and which rely on it with the dollar amounts measured on-chain beside a worst case by TVL, notes from public documentation and when the on-chain data was read. Accepts current or former names (e.g. "marginfi", "Solend", "Velocity").',
    inputSchema: { protocol: z.string().min(1).max(100).describe('Protocol name, e.g. "Kamino", "Jupiter Perps", "marginfi"') },
    annotations: { title: 'Protocol governance summary', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol: string }) => {
    const [m, t] = await Promise.all([getModel(), getTvl()]);
    const r = resolveProtocol(protocol, m.live.protocols, m.stat.displayNames);
    if (!r.ok) return fail(r.message, { candidates: r.candidates });
    const p = r.protocol;
    const label = displayLabel(p.name, m.stat.displayNames);
    const cb = breakerFor(p.name, m.live.liveCircuitBreakers?.protocols, m.stat.circuitBreakers);
    const target = adminKeysOf(m.live.liveAdminWatch, p.name);
    const adminKeys = target ? adminKeysSummary(target) : null;
    const { q, counts } = pendingCounts(p.name, m.live);
    const exploits = exploitsFor(p.name, m.stat.hacks.solana.hacks);
    const liveState = m.live.liveStates[p.name];
    const b = benchmark(p);
    // What a multisig holds in its own vaults, and how many of its signers also vote on the team's other ones.
    const mains = m.live.liveMultisigs[p.multisigAddress];
    const views = multisigsOf(p, { path: { kind: 'multisig', threshold: p.threshold, voters: null, members: p.totalMembers, timelockSeconds: null, timelockText: null, version: null }, signers: (mains?.members ?? p.members ?? []).map(signerView), readAt: null, address: p.multisigAddress }, m.live);
    const held = (address: string | null | undefined) => {
      const money = moneyOf(m.live, address), view = views.find(v => v.address === address);
      return money ? { holdsUsd: money.usd, holds: moneySay(money), ...(view && apart(view, views) ? { signersShared: apart(view, views) } : {}), balanceReadAt: money.readAt } : {};
    };
    return out({
      protocol: label,
      lookupName: p.name,
      category: p.category,
      tvl: { ...tvlFor(p.name, t), note: 'Solana TVL only.' },
      plainEnglish: plainEnglish(p, label, {
        breaker: cb,
        adminKeys: target ? adminKeysPlain(target) : null,
        pending: counts,
        exploits: exploits.map(h => ({ date: h.date, amountUsd: h.amountUsd, protocol: h.protocol, affected: !happenedAt(p.name, h.protocol) })),
      }),
      governance: {
        model: p.version,
        // A single wallet key is not a 1-of-1 multisig; leave the multisig counts empty and say what it is.
        ...(p.version === 'Single Signer'
          ? { signers: 'One wallet key (not a multisig)', threshold: null, votingSigners: null, totalMembers: null }
          : { threshold: p.threshold || null, votingSigners: p.threshold > 0 ? effectiveVoters(p) : null, totalMembers: p.totalMembers || null }),
        squadsBenchmark: b,
        timelock: timelockText(p),
        programTimelock: p.programTimelock ?? null,
        roles: rolesLabel(p),
        configAuthority: p.configAuthority ?? null,
        multisigAddress: p.multisigAddress,
        upgradeAuthority: p.authorityAddress,
        additionalRoles: (p.governanceRoles || []).map(g => ({ role: g.role, scope: g.scope, threshold: g.threshold, timelock: g.timelock, address: g.address, status: g.status, ...held(g.address) })),
        ...(p.governanceRoles?.some(g => g.address === p.multisigAddress) ? {} : held(p.multisigAddress)),
      },
      programs: (p.programs || []).map(x => ({ name: x.name, id: x.id, upgradeAuthority: x.authority })),
      otherPrograms: moreUnderKeys(p.name, m),
      upgrades: { lastUpgrade: p.lastUpgrade || null, inLast30Days: p.upgradesLast30d, verifiedBuild: p.verifiedBuild ?? null },
      pendingChangesRead: pendingRead(p, m.live),
      ...(pendingRead(p, m.live) ? {} : { pendingChangesNote: PENDING_NOT_READ }),
      pendingChanges: q.map(x => ({ proposal: x.proposalIndex, type: pendingKind(x), status: x.status, date: pendingDate(x), approvals: `${x.approvals} approval${x.approvals === 1 ? '' : 's'}, ${x.threshold} needed`, multisig: x.multisig, detail: x.detail, ...((x as any).staleMeaning ? { staleMeaning: (x as any).staleMeaning } : {}) })),
      spendingLimits: spendingLimitsFor(p.name, m.live)?.map(l => ({ multisig: l.multisigName, limit: l.text, account: l.address })) ?? null,
      circuitBreaker: { status: BREAKER_LABEL[cb.kind], summary: cb.summary, limits: cb.limits ?? [], controllers: cb.controllers ?? [], readAt: cb.readAt ?? null, fromWeeklyOnChainScan: cb.live === true },
      adminKeys: target ? {
        summary: adminKeys!.label,
        keys: target.fields.map(f => ({ key: f.label, account: f.account, kind: f.kind, holder: f.holderText, value: f.value, handoverProposed: f.handoverProposed ?? false, lastChange: f.lastChange })),
        readAt: m.live.liveAdminWatch?.generatedAt ?? null,
      } : m.stat.settingsKeyNotes[p.name] ? { summary: m.stat.settingsKeyNotes[p.name].short, note: m.stat.settingsKeyNotes[p.name].text } : null,
      ...checksOf(m, p),
      insurance: { label: insuranceLabel(p), policy: p.insuranceFund?.reimbursementPolicy ?? null, source: p.insuranceFund?.sourceUrl ?? null },
      exploits: exploits.map(h => ({ date: h.date, protocol: h.protocol, amountUsd: h.amountUsd, category: h.category, recovered: h.pledged ? 'pledged by the team, not confirmed as paid' : h.recovered ?? null, summary: h.rootCause ?? null, link: h.link ?? null })),
      connections: connectionsOf(m, p.name, t.tvl),
      notes: p.publicDocs?.other ? { text: p.publicDocs.other, source: p.publicDocs.source ?? null, updatedAt: p.publicDocs.updatedAt ?? null } : null,
      onChainRead: freshness(liveState?.lastChecked),
      openThreatAlerts: liveState?.threatAlerts?.length ?? 0,
      page: 'https://solgov.xyz',
      sources: sources(m),
    });
  }));

  server.registerTool('solgov_security_guides', {
    title: 'Comparison with published security guides',
    description: 'Compares one protocol, or every tracked protocol, with three published security guides side by side: Squads\' Advanced Security Best Practices, the STRIDE control framework and the Security Alliance (SEAL) multisig frameworks. Topics read on-chain: upgrade key on a multisig, approval threshold, signers (with SEAL\'s figure for multisigs holding $1M+ applied to TVL), time lock, role separation, upgrades kept apart from treasury, verified build and circuit breaker. Each cell is Meets, Partly, Below, Not covered (the guide does not address it), Not applicable or Not assessed. Also gives the shared minimum all three guides agree on, the strictest figure per topic across the three, Solana TVL from DefiLlama, items the guides list that cannot be seen on-chain, and solgov\'s own reads (config authority, circuit breaker, admin keys, insurance). Omit protocol for a comparison of all tracked protocols.',
    inputSchema: { protocol: z.string().min(1).max(100).optional().describe('Protocol name, e.g. "Kamino"; omit for all tracked protocols') },
    annotations: { title: 'Comparison with published security guides', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol?: string }) => {
    const [m, t] = await Promise.all([getModel(), getTvl()]);
    const facts = (p: Model['live']['protocols'][number]) => {
      const target = adminKeysOf(m.live.liveAdminWatch, p.name);
      return { breaker: breakerFor(p.name, m.live.liveCircuitBreakers?.protocols, m.stat.circuitBreakers), adminKeys: target ? adminKeysPlain(target) : null };
    };
    const tvlNote = { source: t.source, readAt: t.readAt, note: 'Solana TVL only.' };
    if (!protocol) {
      const rows = m.live.protocols.map(p => guidesRow(p, displayLabel(p.name, m.stat.displayNames), t.tvl[p.name] ?? null, facts(p)));
      const applies = rows.filter(r => !r.sharedMinimum.startsWith('Does not apply'));
      const meets = applies.filter(r => r.sharedMinimum === 'Meets the shared minimum').length;
      const table = ['| Protocol | TVL | Shared minimum | Squads | STRIDE | SEAL | Strongest |', '|---|---|---|---|---|---|---|',
        ...rows.map(r => `| ${r.protocol} | ${r.tvlUsd != null ? usd(r.tvlUsd) : 'n/a'} | ${r.sharedMinimum.replace('Below the shared minimum on: ', 'Below: ').replace('Meets the shared minimum', 'Meets')} | ${r.squads} | ${r.stride} | ${r.seal} | ${r.strongest} |`)].join('\n');
      return out({
        guides: GUIDES, sharedMinimum: SHARED_MINIMUM,
        summary: `${meets} of ${applies.length} protocols governed by a multisig or a single key meet the shared minimum. DAO, appchain and other models are listed but not counted.`,
        note: 'Squads, STRIDE and SEAL columns count on-chain topics met out of those each guide covers. Strongest takes the strictest figure per topic across the three.',
        strongest: STRONGEST,
        table, tvl: tvlNote, count: rows.length, protocols: rows,
        notVisibleOnChain: NOT_VISIBLE_ON_CHAIN, independence: INDEPENDENCE, corrections: CORRECTIONS, sources: sources(m),
      });
    }
    const r = resolveProtocol(protocol, m.live.protocols, m.stat.displayNames);
    if (!r.ok) return fail(r.message, { candidates: r.candidates });
    const p = r.protocol;
    const label = displayLabel(p.name, m.stat.displayNames);
    const tvl = t.tvl[p.name] ?? null;
    const short = label.replace(/\s*\(formerly [^)]*\)\s*$/, '');
    const signers = p.signerGroups ? `, changes approved by ${p.signerGroups.need} of ${p.signerGroups.sets.length} signer groups` : p.threshold > 0 && p.version !== 'Single Signer' ? `, changes approved by ${p.threshold} of ${effectiveVoters(p)} ${p.version === 'Guardian Network' ? 'guardians' : 'signers'}` : '';
    return out({
      protocol: label,
      context: tvl != null ? `${short}: ${usd(tvl)} TVL on Solana (${t.source}, read ${t.readAt ?? 'unknown'})${signers}.` : null,
      guides: GUIDES,
      ...guidesCheck(p, label, tvl, facts(p)),
      tvl: { ...tvlFor(p.name, t), note: 'Solana TVL only.' },
      onChainRead: freshness(m.live.liveStates[p.name]?.lastChecked),
      independence: INDEPENDENCE,
      corrections: CORRECTIONS,
      sources: sources(m),
    });
  }));

  server.registerTool('solgov_circuit_breakers', {
    title: 'Circuit breakers',
    description: 'Circuit breaker status for one protocol or all tracked protocols: whether its program has an outflow limit, only a pause switch, nothing found, was not checked, or is winding down, with the limits set and the keys that can change them. Read weekly on-chain from published program interfaces.',
    inputSchema: { protocol: z.string().min(1).max(100).optional().describe('Optional protocol name; omit for all protocols') },
    annotations: { title: 'Circuit breakers', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol?: string }) => {
    const m = await getModel();
    let list = m.live.protocols;
    if (protocol) {
      const r = resolveProtocol(protocol, list, m.stat.displayNames);
      if (!r.ok) return fail(r.message, { candidates: r.candidates });
      list = [r.protocol];
    }
    const rows = list.map(p => {
      const cb = breakerFor(p.name, m.live.liveCircuitBreakers?.protocols, m.stat.circuitBreakers);
      return { protocol: displayLabel(p.name, m.stat.displayNames), status: BREAKER_LABEL[cb.kind], summary: cb.summary, limits: cb.limits ?? [], controllers: cb.controllers ?? [], readAt: cb.readAt ?? null };
    });
    return out({ weeklyScan: freshness(m.live.liveCircuitBreakers?.scannedAt), count: rows.length, protocols: rows, sources: sources(m) });
  }));

  server.registerTool('solgov_exploit_history', {
    title: 'Exploit history',
    description: 'Exploits recorded in solgov\'s dataset: date, protocol, amount in USD, category (contract, signer/key, oracle/pricing, token vote, or undisclosed when the cause is not public yet), recovery and a source link. Defaults to Solana; other chains are available. Solana incidents are included at any size; other chains mostly from about $5M. Thefts at exchanges and token issuers named on solgov, such as Binance or Bybit, are a separate list (chain: companies) that is never part of the DeFi totals. A named protocol or company is looked up on Solana and in that list unless a chain is given. Optional filters: protocol, chain and a start date.',
    inputSchema: {
      protocol: z.string().min(1).max(100).optional().describe('Only incidents involving this protocol (as the exploited or an affected protocol)'),
      chain: z.enum(['solana', 'evm', 'other', 'all', 'companies']).optional().describe('Dataset to read, default solana. all covers DeFi on every chain and companies covers exchanges and token issuers'),
      since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Only incidents on or after this date, YYYY-MM-DD'),
    },
    annotations: { title: 'Exploit history', ...READ_ONLY },
  }, safe(async ({ protocol, chain, since }: { protocol?: string; chain?: 'solana' | 'evm' | 'other' | 'all' | 'companies'; since?: string }) => {
    const m = await getModel();
    const c = chain ?? 'solana';
    const sets = c === 'all' ? (['solana', 'evm', 'other'] as const) : protocol && !chain ? (['solana', 'companies'] as const) : [c];
    let rows = sets.flatMap(s => m.stat.hacks[s].hacks.map(h => ({ ...h, dataset: s })));
    rows = rows.filter(h => h.category !== 'excluded');
    if (since) rows = rows.filter(h => h.date >= since);
    let direct = rows;
    if (protocol) {
      const f = filterName(protocol, m);
      const names = [...new Set([protocol.trim().toLowerCase(), f.name.toLowerCase()])].filter(Boolean);
      const hit = (v: string) => names.some(n => v.toLowerCase().includes(n));
      rows = rows.filter(h => hit(h.protocol) || happenedAt(f.name, h.protocol) || (h.affectedProtocols || []).some(hit));
      direct = rows.filter(h => hit(h.protocol) || happenedAt(f.name, h.protocol));
    }
    rows.sort((a, b) => b.date.localeCompare(a.date));
    const total = direct.reduce((s, h) => s + (h.amountUsd || 0), 0);
    return out({
      count: rows.length,
      totalUsd: total,
      ...(protocol ? {
        directCount: direct.length,
        affectedCount: rows.length - direct.length,
        totalNote: 'totalUsd adds up only the incidents where this protocol was the one exploited. Incidents where it is listed as affected show the loss at the exploited protocol, not at this one.',
      } : {}),
      datasetsUpdated: Object.fromEntries(sets.map(s => [s, m.stat.hacks[s].updatedAt ?? null])),
      incidents: rows.map(h => ({ date: h.date, protocol: h.protocol, ...(protocol ? { role: direct.includes(h) ? 'exploited' : 'affected' } : {}), chain: h.chain ?? (h.dataset === 'solana' ? 'Solana' : h.dataset === 'evm' ? 'EVM' : null), amountUsd: h.amountUsd, ...(h.estimated ? { amountIsOutsideEstimate: true } : {}), ...(h.solanaUsd ? { takenOnSolanaUsd: h.solanaUsd } : {}), category: h.category, recovered: h.pledged ? 'pledged by the team, not confirmed as paid' : h.recovered ?? null, recoveryNote: h.recoveryNote ?? null, summary: h.rootCause ?? null, affectedProtocols: h.affectedProtocols ?? [], link: h.link ?? null })),
      sources: sources(m),
    });
  }));

  server.registerTool('solgov_explain_terms', {
    title: 'Explain governance terms',
    description: 'Plain-English definitions of the terms solgov uses (upgrade authority, multisig, threshold, Squads benchmark, timelock, role separation, config authority, pending upgrade, circuit breaker, admin keys, verified build, insurance fund, Realms DAO, signer independence, TVL, vault, security guides, shared minimum, strongest). Useful when someone new to Solana asks what a figure means. Omit term for the full list.',
    inputSchema: { term: z.string().min(1).max(60).optional().describe('Term to define, e.g. "timelock"') },
    annotations: { title: 'Explain governance terms', ...READ_ONLY },
  }, safe(async ({ term }: { term?: string }) => {
    if (!term) return out({ terms: GLOSSARY });
    const t = term.toLowerCase().trim();
    const hits = Object.entries(GLOSSARY).filter(([k]) => k === t || k.includes(t) || t.includes(k));
    if (!hits.length) return fail(`No solgov definition for "${term}".`, { availableTerms: Object.keys(GLOSSARY) });
    return out({ terms: Object.fromEntries(hits) });
  }));

  server.registerTool('solgov_get_governance', {
    title: 'Live on-chain governance record',
    description: 'The raw live on-chain governance record for one protocol from the solgov API: multisig threshold and member addresses, timelock, config authority, program upgrade authorities, queued proposals, threat alerts and how fresh the read is. Returns addresses and raw values rather than plain-English explanations. For a general question about a protocol (who can upgrade it, its threshold or timelock) use solgov_protocol_summary first; use this only when raw addresses or activity counts are asked for.',
    inputSchema: { protocol: z.string().min(1).max(100).describe('Protocol name, e.g. "Kamino", "Jupiter Perps"') },
    annotations: { title: 'Live on-chain governance record', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol: string }) => {
    const m = await getModel();
    const f = filterName(protocol, m);
    if (f.unknown?.candidates.length) return fail(f.unknown.message, { candidates: f.unknown.candidates });
    const rec: any = await api(`/api/v1/governance/${encodeURIComponent(f.name)}`).catch(e => { if (f.unknown) return null; throw e; });
    if (f.unknown && !rec) return fail(f.unknown.message, { candidates: f.unknown.candidates });
    if (rec && typeof rec === 'object') {
      rec.readingNotes = 'Activity figures cover the multisig\'s whole history, including periods when its threshold or timelock were different. Execution times are hours from a transaction\'s creation to its execution; a fast one does not show that the current timelock was bypassed. "rubberStampSigners" is an internal field name: the number of distinct signers who executed a transaction they had created themselves. Describe it in those neutral terms, not as rubber-stamping.';
    }
    return out(rec);
  }));

  server.registerTool('solgov_recent_events', {
    title: 'Recent governance events',
    description: 'Recent governance events across all tracked protocols, newest first: config changes, signer changes, threshold and timelock changes, program upgrades and proposals. Each one has `say`, a plain sentence that says what happened. Use that sentence. An Approval or Rejection is one signer\'s vote and not the outcome of a proposal. Optional filters: protocol and event type.',
    inputSchema: {
      protocol: z.string().min(1).max(100).optional().describe('Filter to one protocol'),
      type: z.string().min(1).max(60).optional().describe('Filter by event type, e.g. ConfigChange, ProgramUpgrade, SignersAdded, ThresholdLowered'),
      limit: z.number().int().min(1).max(200).optional().describe('Maximum events, default 50'),
    },
    annotations: { title: 'Recent governance events', ...READ_ONLY },
  }, safe(async ({ protocol, type, limit }: { protocol?: string; type?: string; limit?: number }) => {
    const q = new URLSearchParams();
    const f = protocol ? filterName(protocol, await getModel()) : null;
    if (f) q.set('protocol', f.name);
    if (type) q.set('type', type);
    q.set('limit', String(limit ?? 50));
    const rec: any = await api(`/api/v1/alerts/recent?${q.toString()}`);
    if (f?.unknown && !rec?.count) return fail(f.unknown.message, { candidates: f.unknown.candidates });
    return out(changesOnly(rec));
  }));

  server.registerTool('solgov_changelog', {
    title: 'Protocol change history',
    description: 'Recorded change history for one protocol, newest first: config changes, signer changes, timelock changes, program upgrades and proposals. Each one has a time and `say`, a plain sentence that says what happened. Use that sentence. An Approval or Rejection is one signer\'s vote and not the outcome of a proposal.',
    inputSchema: { protocol: z.string().min(1).max(100), limit: z.number().int().min(1).max(200).optional().describe('Maximum events, default 100') },
    annotations: { title: 'Protocol change history', ...READ_ONLY },
  }, safe(async ({ protocol, limit }: { protocol: string; limit?: number }) => {
    const m = await getModel();
    const f = filterName(protocol, m);
    const rec: any = await api(`/api/v1/changelog/${encodeURIComponent(f.name)}?limit=${limit ?? 100}`);
    if (f.unknown && !rec?.count) return fail(f.unknown.message, { candidates: f.unknown.candidates });
    return out(changesOnly(rec));
  }));

  server.registerTool('solgov_pending_upgrades', {
    title: 'Pending upgrades and changes',
    description: 'Squads proposals that would upgrade, close or extend a program, move an upgrade authority or change a multisig, and have not been executed yet, with approvals against threshold and the timelock still to run. Only proposals Squads can still execute are returned. Visible before the change lands on-chain.',
    inputSchema: { protocol: z.string().min(1).max(100).optional().describe('Filter to one protocol') },
    annotations: { title: 'Pending upgrades and changes', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol?: string }) => {
    const [m, st]: [Model, any] = await Promise.all([getModel(), liveState()]);
    const pu = st?._pendingUpgrades;
    if (!pu || !Array.isArray(pu.results)) return fail('The pending-upgrades scan output is not available right now.');
    let live = (pu.results as any[]).filter(r => typeof r.executable === 'boolean' ? r.executable : !(r.stale === true && (r.status === 'Active' || r.kind === 'ConfigChange')));
    let note: string | undefined;
    if (protocol) {
      const f = filterName(protocol, m);
      const known = m.live.protocols.find(p => p.name === f.name);
      if (known && !pendingRead(known, m.live)) note = PENDING_NOT_READ;
      live = live.filter(r => sameProtocol(r.protocol, f.name));
      if (f.unknown && !live.length) return fail(f.unknown.message, { candidates: f.unknown.candidates });
    }
    live = live.map(withStaleMeaning);
    return out({ scan: freshness(pu.scannedAt), complete: pu.complete ?? null, ...(note ? { note } : { coverage: 'Squads V4 multisigs only' }), count: live.length, results: live });
  }));

  server.registerTool('solgov_signer_independence', {
    title: 'Signer independence',
    description: 'For teams running two or more multisigs: how distinct the signer sets are. 100% means no signer sits on more than one of the team\'s multisigs; 0% means they share one signer set. Includes pairwise shared-signer counts, computed from live on-chain member lists.',
    inputSchema: { team: z.string().min(1).max(100).optional().describe('Filter to one team, e.g. "Kamino" or "Jupiter"') },
    annotations: { title: 'Signer independence', ...READ_ONLY },
  }, safe(async ({ team }: { team?: string }) => {
    const st: any = await liveState();
    const ind = st?._independence;
    if (!ind || !Array.isArray(ind.groups)) return fail('The signer-independence output is not available right now.');
    let groups: any[] = ind.groups;
    if (team) groups = groups.filter(g => String(g.team).toLowerCase().startsWith(team.toLowerCase()));
    if (team && !groups.length) {
      return out({ computed: freshness(ind.computedAt), groups, note: `No group is listed for "${team}". Only teams running two or more multisigs that solgov reads are compared.`, teams: ind.groups.map((g: any) => g.team) });
    }
    return out({ computed: freshness(ind.computedAt), groups });
  }));

  server.registerTool('solgov_verified_builds', {
    title: 'Verified builds',
    description: 'Verified-build status per program from the OtterSec verify registry. verified is true only when a registry entry is signed by the program\'s current upgrade authority (or a Solana Explorer trusted signer) and its recorded hash equals a fresh hash of the deployed bytes; false when the check ran and nothing qualified; null when the check could not run.',
    inputSchema: { protocol: z.string().min(1).max(100).optional() },
    annotations: { title: 'Verified builds', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol?: string }) => {
    const [m, st]: [Model, any] = await Promise.all([getModel(), liveState()]);
    const vb = st?._verifiedBuilds;
    if (!vb || !Array.isArray(vb.programs)) return fail('The verified-builds scan output is not available right now.');
    let programs: any[] = vb.programs;
    let rollup: Record<string, any> | null = vb.protocols ?? null;
    if (protocol) {
      const f = filterName(protocol, m);
      programs = programs.filter(p => sameProtocol(p.protocol, f.name));
      if (f.unknown && !programs.length) return fail(f.unknown.message, { candidates: f.unknown.candidates });
      const rows = Object.entries(vb.protocols || {}).filter(([name]) => sameProtocol(name, f.name));
      rollup = rows.length ? Object.fromEntries(rows) : null;
    }
    return out({ scan: freshness(vb.scannedAt), complete: vb.complete ?? null, notes: vb.notes, programs, rollup });
  }));

  server.registerTool('solgov_upgrade_cadence', {
    title: 'How often code is upgraded',
    description: 'How often each protocol upgrades its code (upgrade cadence): upgrades observed, first and last, count in the last 30 days and mean interval in days, from deploy-slot-confirmed upgrade events.',
    inputSchema: {},
    annotations: { title: 'How often code is upgraded', ...READ_ONLY },
  }, safe(async () => out(await api('/api/v1/cadence'))));

  server.registerTool('solgov_health', {
    title: 'Data freshness',
    description: 'Freshness of every solgov data surface: age in hours and whether it is stale against its expected refresh cadence.',
    inputSchema: {},
    annotations: { title: 'Data freshness', ...READ_ONLY },
  }, safe(async () => out(await api('/api/v1/health'))));

  server.registerTool('solgov_stride_mapping', {
    title: 'STRIDE mapping',
    description: 'How solgov\'s fields map to the STRIDE Governance controls (G1 to G5). Vocabulary alignment only; solgov assigns no maturity level or score.',
    inputSchema: {},
    annotations: { title: 'STRIDE mapping', ...READ_ONLY },
  }, safe(async () => out(await api('/api/v1/stride'))));

  server.registerTool('solgov_money_at_risk', {
    title: 'What an exploit would reach',
    description: 'What an exploit at one protocol or token would reach and how much money is tied to it at each step, measured from on-chain balances (the chain reaction on solgov.xyz/map). Without a protocol it lists every protocol by how much money others have tied to it. An example to explore and not a forecast.',
    inputSchema: {
      protocol: z.string().min(1).max(100).optional().describe('Protocol or token the others rely on, e.g. "Sanctum" or "USDC". Leave out to compare them all.'),
      lostPercent: z.number().min(1).max(100).optional().describe('How much of its value it loses in the example, from 1 to 100. The default is 100.'),
    },
    annotations: { title: 'What an exploit would reach', ...READ_ONLY },
  }, safe(async ({ protocol, lostPercent = 100 }: { protocol?: string; lostPercent?: number }) => {
    const [m, t] = await Promise.all([getModel(), getTvl()]);
    const x = m.live.liveExposure, show = (n: string) => displayLabel(n, m.stat.displayNames);
    if (!x) return fail('The measured amounts are not available at the moment. solgov_protocol_summary still lists who relies on who.');
    const names = [...new Set([...ENTITIES, ...Object.values(x.links).flatMap(l => Object.keys(l))])];
    if (!protocol) {
      const rows = names.flatMap(n => { const s = tied({ live: m.live }, n); return s ? [{ n, s }] : []; }).sort((a, b) => b.s.total - a.s.total);
      return out({
        protocols: rows.map(({ n, s }) => ({
          name: show(n), tiedToItUsd: Math.round(s.total), ...(s.least || s.unread ? { isMinimum: true } : {}),
          mostlyIn: { name: show(s.by[0].name), share: `${Math.round((s.by[0].usd / s.by.reduce((k, b) => k + b.usd, 0)) * 100)}%` },
        })),
        meaning: 'What the protocols that rely directly on each one hold of its tokens or have placed in it. The same money can count for more than one of them, so the amounts should not be added together.',
        readAt: x.scannedAt,
        page: 'https://solgov.xyz/charts/money',
        sources: sources(m),
      });
    }
    const wanted = protocol.trim().toLowerCase(), entity = names.find(n => n.toLowerCase() === wanted || show(n).toLowerCase() === wanted);
    const r = entity ? null : resolveProtocol(protocol, m.live.protocols, m.stat.displayNames);
    if (r && !r.ok) return fail(r.message, { candidates: r.candidates });
    const name = entity ?? (r as { protocol: { name: string } }).protocol.name;
    const steps = reaction(m, name, t.tvl, lostPercent / 100);
    return out({
      protocol: show(name),
      example: { lostPercent, lostUsd: t.tvl[name] ? Math.round(t.tvl[name] * lostPercent / 100) : null, basis: t.tvl[name] ? 'TVL on Solana (DefiLlama)' : 'It has no TVL figure so only what others hold is shown.' },
      steps,
      ...(steps.length ? {} : { note: 'No tracked protocol is known to rely on it.' }),
      meaning: 'This is an example and not a forecast. It uses the amounts at the last read and spreads each loss evenly, while in practice borrowers, reserves or a pause can take some of it first. Money further out can sit inside the step before it, so the steps should not be added together.',
      readAt: x.scannedAt,
      linksCheckedOn: CONNECTIONS_CHECKED,
      page: ENTITIES.includes(name) ? `https://solgov.xyz/map/${mapSlug(name)}?play` : 'https://solgov.xyz/charts/money',
      sources: sources(m),
    });
  }));

  server.registerTool('solgov_audits_and_bounties', {
    title: 'Audits, bug bounties and insurance',
    description: 'Who has audited each protocol, what its bug bounty pays and what covers losses, taken from each team\'s own documents with a source link. Omit protocol to compare every tracked protocol side by side. "Not found" means the documents were searched and nothing public was found, and "None for Solana" means it exists only for the team\'s code on other chains.',
    inputSchema: { protocol: z.string().min(1).max(100).optional().describe('Protocol name, e.g. "Kamino"; omit for all tracked protocols') },
    annotations: { title: 'Audits, bug bounties and insurance', ...READ_ONLY },
  }, safe(async ({ protocol }: { protocol?: string }) => {
    const m = await getModel();
    let list = m.live.protocols;
    if (protocol) {
      const r = resolveProtocol(protocol, list, m.stat.displayNames);
      if (!r.ok) return fail(r.message, { candidates: r.candidates });
      list = [r.protocol];
    }
    const rows = list.map(p => ({ protocol: displayLabel(p.name, m.stat.displayNames), ...checksOf(m, p), insurance: insuranceLabel(p) }));
    if (protocol) return out({ ...rows[0], page: 'https://solgov.xyz', sources: sources(m) });
    return out({
      documentsReadOn: m.stat.factsRead, count: rows.length,
      protocols: rows.map(r => ({ protocol: r.protocol, audits: [r.audits.found, r.audits.when].filter(Boolean).join(', '), bugBounty: r.bugBounty.found, insurance: r.insurance })),
      note: 'Ask for one protocol to get the names of the firms, the detail and the source links.', sources: sources(m),
    });
  }));

  server.registerTool('solgov_outside_tokens', {
    title: 'Money from outside Solana',
    description: 'Tokens on Solana that are issued from outside it, such as USDC, USDT, PYUSD, wrapped bitcoin and tokenised funds: how much is on Solana, who issues it, what stands behind it, who can create, freeze, take back or pause it, and which exchanges hold it. Also gives the ordinary keys that reach more than one token and what the largest exchanges keep on Solana. Omit token for the full list.',
    inputSchema: { token: z.string().min(1).max(40).optional().describe('Token symbol, e.g. "USDC" or "PYUSD"') },
    annotations: { title: 'Money from outside Solana', ...READ_ONLY },
  }, safe(async ({ token }: { token?: string }) => {
    const m = await getModel(), s = m.live.liveIssuers ?? (ISSUERS as unknown as LiveIssuers);
    const rows = s.tokens.map(t => ({ t, f: m.stat.outside.find(x => x.symbol === t.symbol) })).sort((a, b) => (b.t.usd ?? 0) - (a.t.usd ?? 0));
    const brief = ({ t, f }: (typeof rows)[number]) => ({ token: t.symbol, onSolanaUsd: t.usd, issuedBy: f?.by ?? null, standsBehindIt: f?.behind ?? null, heldBy: f ? (f.home === 'company' ? 'a company off-chain' : 'another blockchain') : null, createMore: keyText(t.create).who, freeze: keyText(t.freeze).who, takeBack: keyText(t.takeBack).who, pause: keyText(t.pause).who });
    const base = { readAt: s.scannedAt, meaning: ONE_KEY, page: 'https://solgov.xyz/outside' };
    if (token) {
      const row = rows.find(r => r.t.symbol.toLowerCase() === token.trim().toLowerCase());
      if (!row) return fail(`"${token}" is not on solgov's list of tokens from outside Solana.`, { tokens: rows.map(r => r.t.symbol) });
      const { t, f } = row;
      return out({
        ...brief(row), mint: t.mint, onEveryChainUsd: t.everywhere, howItGetsHere: f?.how ?? null, bridge: f?.bridge ?? null, transfersPausedNow: t.paused,
        keys: { createMore: keyText(t.create), freeze: keyText(t.freeze), takeBack: keyText(t.takeBack), pause: keyText(t.pause) },
        atLeastOnExchanges: onExchanges(s, t.symbol), source: f ? { name: f.source[0], url: f.source[1] } : null, ...base, sources: sources(m),
      });
    }
    return out({
      totalUsd: rows.reduce((n, r) => n + (r.t.usd ?? 0), 0), count: rows.length, canBeMadeByOneKey: rows.filter(r => oneKey(r.t.create)).map(r => r.t.symbol),
      tokens: rows.map(brief),
      keysThatReachSeveralTokens: sharedKeys(s.tokens).map(g => ({ keys: g.keys, tokens: g.tokens.map(t => t.symbol), can: g.can.map(c => `${c.what.join(' and ')}: ${c.tokens.map(t => t.symbol).join(', ')}`), inThemUsd: g.tokens.reduce((n, t) => n + (t.usd ?? 0), 0) })),
      exchanges: s.exchanges.map(e => ({ name: e.name, onSolanaUsd: e.usd, largest: e.tokens.slice(0, 5) })),
      ...base, sources: sources(m),
    });
  }));

  server.registerTool('solgov_staked_sol', {
    title: 'Staked SOL',
    description: 'The stake pools behind tokens such as JitoSOL, mSOL and JupSOL: how much SOL each holds, what it keeps from rewards, what it charges to unstake, and who can change those fees or choose the validators. Omit token for every pool over 30,000 SOL.',
    inputSchema: { token: z.string().min(1).max(40).optional().describe('Token symbol, e.g. "JitoSOL" or "mSOL"') },
    annotations: { title: 'Staked SOL', ...READ_ONLY },
  }, safe(async ({ token }: { token?: string }) => {
    const m = await getModel(), s = m.live.liveStakePools ?? (STAKE_POOLS as unknown as LiveStakePools);
    const rows = s.pools.map(p => ({ p, f: m.stat.stakePools.find(x => x.mint === p.mint) })).sort((a, b) => b.p.usd - a.p.usd);
    const show = ({ p, f }: (typeof rows)[number]) => ({ token: f?.symbol ?? p.mint, team: f?.name ?? null, sol: Math.round(p.sol), usd: Math.round(p.usd), keptFromRewards: feeText(p.fees.rewards), feeToUnstake: feeText(p.fees.delayed), changesTheFees: keyText(p.manager).who, choosesTheValidators: p.staker ? keyText(p.staker).who : 'Its own program' });
    const base = { readAt: s.scannedAt, meaning: `${ONE_KEY} Neither key can take the staked SOL out of a pool.`, page: 'https://solgov.xyz/staked' };
    if (token) {
      const row = rows.find(r => r.f?.symbol.toLowerCase() === token.trim().toLowerCase());
      if (!row) return fail(`"${token}" is not on solgov's list of stake pools.`, { tokens: rows.map(r => r.f?.symbol ?? r.p.mint) });
      const { p, f } = row;
      return out({ ...show(row), mint: p.mint, pool: p.pool, feeToTakeSolStraightOut: feeText(p.fees.instant), feeToDeposit: feeText(p.fees.deposit), feesOnTheirWay: p.fees.next ?? null, keys: { manager: keyText(p.manager), staker: p.staker ? keyText(p.staker) : null }, note: f?.note ?? null, source: f?.source ? { name: f.source[0], url: f.source[1] } : null, ...base, sources: sources(m) });
    }
    return out({ count: rows.length, pools: rows.map(show), smallerPools: s.small, ...base, sources: sources(m) });
  }));
}
