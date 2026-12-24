// The further facts on a protocol page: what the key is used for, oracles, the token and its holders,
// published security contacts, what the team states, and how the multisig has been used.

import type { Protocol } from '../data/protocols';
import { GOV_PROFILES, GOV_PROFILES_AS_OF } from '../data/governance';
import custody from '../data/token-custody.json';
import type { LiveDataResult } from '../hooks/useLiveData';
import { CONNECTIONS, CONNECTIONS_CHECKED } from '../data/connections';
import { FACTS, FACTS_READ, type Facts } from '../data/facts';
import { fmtDate, joined } from './fmt';

interface HolderView { owner: string; name: string | null; tags: string[]; usd: number | null; pct: number; custody: string; linked: number | null }
export interface TokenView {
  symbol: string; mint: string; marketCapUsd: number | null; priceUsd: number | null; mintAuthority: string; freezeAuthority: string;
  topPct: number; topSplit: string; linked: number[]; holders: HolderView[]; readAt: string; daily: boolean;
  listFrom: string | null; // set when only the balances were read again, with the day the list was last read in full
  program: string | null; powers: string[] | null;
}
// One short answer that can sit beside the same answer for every other protocol.
export interface Metric { label: string; sub: string | null; note: string | null; source: string | null; blank: boolean; rank: number }
export interface DetailsView {
  tvlNote: string | null;
  keyUse: { label: string; note: string | null } | null;
  vaults: { label: string; address: string; note: string | null }[];
  unpricedTokens: number; upgradeLinked: boolean; holdingsSource: string | null;
  squadsApp: string | null;            // the address the Squads app opens, for V4 multisigs
  squadsPrivate: boolean;
  canAddTimelock: boolean;
  programTimelock: 'read' | 'docs' | null;
  splitAuthority: boolean | null;
  rolesSource: string | null;
  oracles: { names: string[]; note: string; source?: string } | null;
  audits: Metric;
  bounty: Metric;
  token: TokenView | null;
  contacts: { programs: number; withTxt: number; withMeta: number; contact: string | null; policy: string | null } | null;
  stated: { compliance: string[]; complianceLink: string | null; custody: string | null; custodyNote: string | null; other: string | null; updatedAt: string | null } | null;
  insurance: { size: string | null; record: string | null; type: string } | null;
  balances: Record<string, number>;
  nonceSigners: number | null;
  nonceShared: boolean;
  dated: { asOf: string; defiKeys: number; names: { address: string; name: string }[]; funders: { name: string; signers: number; first: string }[]; pipeline: string | null } | null;
}

const family = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').trim();

const TVL_PARTS: Record<string, string> = {
  'Pumpfun + PumpSwap': "This is the PumpSwap DEX only and doesn't count SOL in the bonding curve.",
  'Drift': 'This counts Drift Trade and Drift Staked SOL together.',
  'Sanctum': 'This counts Validator LSTs, Infinity and Reserve together.',
  'Marinade': 'This counts Liquid, Native and Select staking together.',
  'Meteora': 'This counts DLMM, DAMM V1, DAMM V2 and Vaults together.',
  'Jito': 'This counts liquid staking and restaking together.',
};

// Squads vaults, DAO treasuries, exchange wallets and single keys look alike at the account level, so the
// holder's public label is used to tell them apart. Where no label exists the owner type is not known.
const EXCHANGES = ['binance', 'coinbase', 'okx', 'kucoin', 'bybit', 'kraken', 'gate', 'crypto.com', 'huobi', 'mexc', 'bitkub', 'bitstamp', 'gemini', 'upbit'];
const CUSTODIANS = ['fireblocks', 'coinbase prime', 'bitgo', 'copper', 'bitkub deposit', 'fireblocks custody'];
function holderType(raw: string, label?: string, tags?: string[]): string {
  const name = (label || '').toLowerCase();
  const all = `${name} ${(tags || []).join(' ').toLowerCase()}`;
  if (all.includes('squads multisig v4')) return 'squads-v4';
  if (all.includes('squads multisig v3')) return 'squads-v3';
  if (all.includes('squads')) return 'squads-v4';
  if (all.includes('multisig') || all.includes(' msig') || / ms ?#/i.test(name)) return 'multisig';
  if (all.includes('realms') || all.includes('spl governance') || name.includes('dao treasury') || name.includes('dao vault') || name.includes('realm treasury')) return 'dao-realms';
  if (EXCHANGES.some(n => all.includes(n)) || CUSTODIANS.some(t => all.includes(t)) || name.includes('hot wallet') || name.includes('exchange deposit') || name.endsWith('deposit')) return 'cex-custody';
  if (name.includes('foundation') || name.includes('treasury')) return 'foundation-treasury';
  if (name.includes('vesting') || name.includes('lockup') || name.includes('cliff') || name.includes('escrow')) return 'vesting';
  if (name.endsWith(' vault') || name.includes('insurance fund') || name.includes('protocol vault')) return 'protocol-vault';
  if (raw === 'single-key' || raw === 'system-program') return 'unverified';
  return raw;
}
const TYPE: Record<string, string> = {
  'squads-v4': 'Squads V4 multisig', 'squads-v3': 'Squads V3 multisig', multisig: 'Multisig', 'serum-multisig': 'Serum multisig', 'spl-governance': 'Realms DAO',
  'dao-realms': 'DAO', 'cex-custody': 'Exchange or custodian', 'foundation-treasury': 'Foundation or treasury', vesting: 'Vesting or lockup', 'protocol-vault': 'Protocol vault',
  'program-pda': 'Held by a program', 'token-account': 'Token account', unverified: 'Not identified', unknown: 'Not identified',
};
const typeName = (t: string) => TYPE[t] ?? t;

interface Snapshot {
  mint: string; symbol: string; fetchedAt: string; listFrom?: string; mintAuthority: string | null; mintAuthorityCustody: string | null; freezeAuthority: string | null; freezeAuthorityCustody: string | null;
  priceUsd: number | null; marketCapUsd: number | null; summary: { topNPct: number };
  topHolders: { owner: string; pctOfSupply: number; ownerCustody: string; usdValue?: number; identityName?: string; identityTags?: string[] }[];
  fundingClusters?: { funder: string; count: number; holderOwners: string[] }[];
}
const SNAPSHOTS = (custody as unknown as { snapshots: Record<string, Snapshot> }).snapshots;

// Powers a Token-2022 mint can give to a named key. Only the ones that are set are listed.
function powers(e: Record<string, unknown>): string[] {
  const k = (v: unknown) => `${String(v).slice(0, 8)}...`;
  const out: string[] = [];
  if (e.permanentDelegate) out.push(`Permanent delegate ${k(e.permanentDelegate)} can move or burn any holder's tokens`);
  if (e.transferHookProgram) out.push(`Transfer hook program ${k(e.transferHookProgram)} runs on every transfer`);
  else if (e.transferHookAuthority) out.push(`Transfer hook authority ${k(e.transferHookAuthority)} can install a hook program but none is installed`);
  if (e.pauseAuthority) out.push('A pause authority can halt transfers');
  if (e.burnAuthority) out.push('A burn authority must co-sign burns');
  if (e.scaledUiAmountAuthority) out.push('A scaled amount authority can change the displayed multiplier');
  if (e.confidentialAuditorSet) out.push('An auditor key is set for confidential transfers');
  if (e.mintCloseAuthority) out.push('A mint close authority is set');
  return out;
}

function tokenOf(p: Protocol, live: LiveDataResult): TokenView | null {
  const tok = (live.liveTokenTransparency?.tokens as { protocol: string; program: string; extensions?: Record<string, unknown>; mint?: string; symbol?: string }[] | undefined)?.find(x => x.protocol === p.name || family(x.protocol) === p.name);
  const fresh = p.tokenMint ? (live.liveTokenHolders?.[p.name] as Snapshot | undefined) : undefined;
  const s = fresh ?? (p.tokenMint ? SNAPSHOTS[p.name] : undefined);
  if (!s) return null;
  const linkOf = new Map<string, number>();
  (s.fundingClusters ?? []).forEach((c, i) => c.holderOwners.forEach(o => linkOf.set(o, i + 1)));
  const holders = s.topHolders.map(h => ({ owner: h.owner, name: h.identityName ?? null, tags: h.identityTags ?? [], usd: h.usdValue ?? null, pct: h.pctOfSupply, type: holderType(h.ownerCustody, h.identityName, h.identityTags), linked: linkOf.get(h.owner) ?? null }));
  const count = (f: (t: string) => boolean) => holders.filter(h => f(h.type)).length;
  const split = [
    [count(t => t.startsWith('squads') || ['multisig', 'serum-multisig', 'spl-governance', 'dao-realms', 'foundation-treasury'].includes(t)), 'multisig, DAO or treasury'],
    [count(t => t === 'cex-custody'), 'exchange or custodian'],
    [count(t => ['program-pda', 'token-account', 'vesting', 'protocol-vault'].includes(t)), 'program or lockup'],
    [count(t => ['unverified', 'unknown'].includes(t)), 'not identified'],
  ] as const;
  return {
    symbol: p.tokenSymbol ?? s.symbol, mint: s.mint, marketCapUsd: s.marketCapUsd, priceUsd: s.priceUsd,
    mintAuthority: s.mintAuthority === null ? 'None so no more can be minted' : typeName(holderType(s.mintAuthorityCustody ?? 'unknown')),
    freezeAuthority: s.freezeAuthority === null ? 'None' : typeName(holderType(s.freezeAuthorityCustody ?? 'unknown')),
    topPct: s.summary.topNPct, topSplit: split.filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`).join(', '),
    linked: (s.fundingClusters ?? []).map(c => c.count),
    holders: holders.map(({ type, ...h }) => ({ ...h, custody: typeName(type) })), readAt: s.fetchedAt, daily: !!fresh, listFrom: s.listFrom ?? null,
    program: tok ? (tok.program === 'token-2022' ? 'Token-2022' : 'SPL Token') : null,
    powers: tok?.program === 'token-2022' ? powers(tok.extensions ?? {}) : null,
  };
}

// The scan's own labels, in words. An account it could not name is counted, not shown as an address.
const SOURCE_NAME: Record<string, string> = { JupiterLend: 'Jupiter Lend', StakeAccount: 'Stake accounts', TokenMint: 'Token mint accounts', Dove: 'Dove (Chaos Labs)' };
function sources(list: string[]): string[] {
  const known = list.filter(x => !x.startsWith('unknown:')).map(x => SOURCE_NAME[x] ?? x);
  const rest = list.length - known.length;
  return rest ? [...known, `${rest} not identified`] : known;
}

function oraclesOf(key: string, live: LiveDataResult): DetailsView['oracles'] {
  const fam = (n: string) => n.replace(/\s*\(.*\)\s*$/, '').replace(/\s+kLend$/i, '').trim();
  const cfg = (live.liveOracleConfig?.results as { protocol: string; networks?: string[]; oracleAccounts?: unknown[]; marketsSampled?: number; marketsTotal?: number }[] | undefined)?.find(r => Array.isArray(r.networks) && (r.protocol === key || fam(r.protocol) === key));
  const seen = live.liveOracles.find(o => o.protocol === key)?.networks ?? [];
  if (cfg?.networks?.length) {
    const read = cfg.marketsSampled ?? (Array.isArray(cfg.oracleAccounts) ? cfg.oracleAccounts.length : 0);
    // Feeds that arrive inside a transaction never appear in a settings account, so they are added from recent use.
    const extra = seen.filter(x => !cfg.networks!.some(c => c.toLowerCase().startsWith(x.toLowerCase()) || x.toLowerCase().startsWith(c.toLowerCase())));
    return { names: sources([...cfg.networks, ...extra]), note: `This was read on-chain from ${(cfg.marketsTotal ?? 0) > read ? `${read.toLocaleString('en-GB')} of its ${cfg.marketsTotal!.toLocaleString('en-GB')} market or reserve accounts and the sample can include markets no longer in use` : `${read} market or reserve account${read === 1 ? '' : 's'}`}.${extra.length ? ` ${joined(sources(extra))} ${extra.length === 1 ? 'was' : 'were'} seen in recent transactions but not in those accounts.` : ''}` };
  }
  if (seen.length) return { names: sources(seen), note: "This comes from recent transactions because the oracle accounts the protocol is set to use weren't read." };
  const f = FACTS[key]?.prices;
  if (f) return { names: f.names, note: `${f.say} This was read on ${fmtDate(FACTS_READ)}.`, source: f.src };
  if (f === null) return { names: ['None named'], note: `Its documents were searched on ${fmtDate(FACTS_READ)} and don't name an outside price source.` };
  // The map's links were each checked, so a protocol with a price link there isn't left blank here.
  const links = (CONNECTIONS[key] ?? []).filter(c => c.kind === 'prices');
  if (!links.length) return null;
  const docs = links.filter(c => c.basis === 'docs').map(c => c.on);
  return {
    names: links.map(c => c.on),
    note: `${docs.length === links.length ? "This comes from the team's documents" : docs.length ? `${joined(docs)} ${docs.length === 1 ? 'comes' : 'come'} from the team's documents and the rest was read from the protocol itself` : 'This was read from the protocol itself'} and was checked on ${fmtDate(CONNECTIONS_CHECKED)}.${links.map(c => c.note).filter(Boolean).slice(0, 1).map(n => ` ${n}`).join('')}`,
  };
}

const UNREAD: Metric = { label: 'Not checked', sub: null, note: "solgov couldn't open this team's documents or found none to check.", source: null, blank: true, rank: -2 };
const MISSING: Metric = { label: 'Not found', sub: null, note: `solgov looked on ${fmtDate(FACTS_READ)} and found nothing public.`, source: null, blank: true, rank: -1 };
const ELSEWHERE: Metric = { label: 'None for Solana', sub: null, note: null, source: null, blank: true, rank: -1 };

export function auditsOf(p: Protocol, facts: Record<string, Facts> = FACTS): Metric {
  const a = facts[p.name]?.audits;
  if (a === null) return MISSING;
  if (!a || a === 'unread') return UNREAD;
  if (!a.by.length) return { ...ELSEWHERE, note: a.say ?? null, source: a.src ?? null };
  const one = a.by.length === 1;
  return {
    label: one ? a.by[0] : `${a.by.length} firms`, sub: a.latest ? `latest ${a.latest.replace(/^([A-Z][a-z]{2})[a-z]+ /, '$1 ')}` : null,
    note: one ? a.say ?? null : `These were done by ${joined(a.by)}.${a.say ? ` ${a.say}` : ''}`, source: a.src ?? p.publicDocs?.source ?? null, blank: false, rank: a.by.length,
  };
}

const money = (n: number) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);

export function bountyOf(p: Protocol, facts: Record<string, Facts> = FACTS): Metric {
  const b = facts[p.name]?.bounty;
  if (b === null) return MISSING;
  if (!b || b === 'unread') return UNREAD;
  if (b.elsewhere) return { ...ELSEWHERE, note: b.say ?? null, source: b.src ?? null };
  return { label: b.usd ? `Up to ${money(b.usd)}` : b.label!, sub: null, note: b.say ?? null, source: b.src ?? p.publicDocs?.source ?? null, blank: false, rank: b.usd ?? 0 };
}

const KEY_USE: Record<string, string> = { both: 'Program upgrades and treasury', 'program-upgrade': 'Program upgrades', treasury: 'Treasury', unknown: 'Not established' };
const FUND: Record<string, string> = { none: 'Not found in public documents', socialized_loss: 'Losses are spread across users', stablecoin: 'Stablecoin fund', token_treasury: 'Token treasury', backstop: 'Shortfall fund', one_product: 'Covers one product only', unread: 'Documentation could not be read' };

export function detailsOf(p: Protocol, live: LiveDataResult): DetailsView {
  const progs = live.liveTokenTransparency?.programs.filter(x => x.protocol === p.name || family(x.protocol) === p.name) ?? [];
  const txt = progs.filter(x => x.securityTxt.present);
  const d = p.protocolDisclosed;
  const st = live.liveStates[p.name];
  const g = GOV_PROFILES[p.name];
  const act = live.liveGovActivity?.entries[p.multisigAddress];
  // The May 2026 notes describe the multisig of that day. They are shown only while it is still the same one.
  const same = !!g && (!act?.created || act.created === g.created);
  const dated = same && (g.hotWalletSigners || g.identifiedSigners?.length || g.fundingSources?.length || g.singlePipelineNote)
    ? { asOf: GOV_PROFILES_AS_OF, defiKeys: g.hotWalletSigners ?? 0, names: g.identifiedSigners ?? [], funders: (g.fundingSources ?? []).map(f => ({ name: f.funderName, signers: f.signerCount, first: f.firstSeen })), pipeline: g.singlePipelineNote ?? null }
    : null;
  // A program with no upgrade key can't be changed, so it doesn't count as a second key.
  const keys = (p.programs ?? []).map(x => x.authority).filter(a => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a));
  const nonce = (st?.threatAlerts ?? []).filter(a => a.category === 'NONCE');
  return {
    tvlNote: TVL_PARTS[p.name] ?? null,
    keyUse: p.authorityRole ? { label: KEY_USE[p.authorityRole], note: p.authorityRoleNote ?? null } : p.authorityRoleNote ? { label: KEY_USE.unknown, note: p.authorityRoleNote } : null,
    vaults: (p.secondaryVaults ?? []).map(v => ({ label: v.label, address: v.address, note: v.note ?? null })),
    unpricedTokens: p.upgradeHoldings?.unpricedTokens ?? 0, upgradeLinked: p.upgradeHoldings?.upgradeLinked ?? false, holdingsSource: p.upgradeHoldings?.thresholdSource ?? null,
    squadsApp: p.version === 'Squads V4' && /^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(p.authorityAddress) ? `https://app.squads.so/squads/${p.authorityAddress}/home` : null,
    squadsPrivate: p.squadsProfilePublic === false,
    canAddTimelock: p.canAddTimelock,
    programTimelock: p.programTimelock === 'verified' ? 'read' : p.programTimelock === 'self-reported' ? 'docs' : null,
    splitAuthority: p.version === 'Guardian Network' ? null : keys.length > 1 ? new Set(keys).size > 1 : null,
    rolesSource: p.governanceRolesSource ?? null,
    oracles: oraclesOf(p.name, live),
    audits: auditsOf(p),
    bounty: bountyOf(p),
    token: tokenOf(p, live),
    contacts: progs.length ? { programs: progs.length, withTxt: txt.length, withMeta: progs.filter(x => x.securityMetadata.exists).length, contact: txt.map(x => x.securityTxt.contacts).find(Boolean) ?? null, policy: txt.map(x => x.securityTxt.policy).find(Boolean) ?? null } : null,
    stated: d ? { compliance: d.compliance ?? [], complianceLink: d.complianceLink ?? null, custody: d.custodyModel ?? null, custodyNote: d.custodyNote ?? null, other: d.other ?? null, updatedAt: d.updatedAt ?? null } : null,
    insurance: p.insuranceFund ? { size: p.insuranceFund.fundSizeEstimate, record: p.insuranceFund.historicalReimbursement, type: FUND[p.insuranceFund.fundType] ?? p.insuranceFund.fundType } : null,
    balances: st?.signerBalances ?? {},
    nonceSigners: st ? new Set(nonce.map(a => a.signer)).size : null,
    // Every record names the same long-used account, so the signers share it.
    nonceShared: nonce.length > 1 && nonce.every(a => /established nonce/.test(a.detail)) && new Set(nonce.map(a => /nonce: (\w+)/.exec(a.detail)?.[1])).size === 1,
    dated,
  };
}
