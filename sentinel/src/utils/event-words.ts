// What a recorded event means, in a sentence. The channel, the private alerts, the bot, the API and the
// website all take their wording from here, so one event never reads two ways.
//
// public-dashboard/src/lib/eventWords.ts is an exact copy of this file (a test compares them), so it
// imports nothing.
//
// The rule for every line: say what was seen and no more. One signer's vote is not a passed proposal, an
// account that changed is not a transaction that was sent, and a bare address says nothing about who holds it.

export interface EventRow { type: string; protocol: string; detail?: string; timestamp?: string; date?: string; multisig?: string }
/** Describes the holder of a key from the start of its address, or null when nothing is known about it. */
export type KeyName = (start: string) => string | null;
export interface KeyMove { protocol: string; parts: string[]; from: string | null; to: string; at: number }

export const EVENT_LABELS: Record<string, string> = {
  ConfigChange: 'Multisig settings changed',
  GuardianChange: 'Guardians changed',
  PauseChange: 'Something was paused or switched back on',
  LimitChange: 'A limit on money leaving was changed',
  DaoVote: 'A DAO vote would move a large amount',
  LinkedChanges: 'Several changes came close together',
  SignerGroupsChange: 'Approvals needed changed',
  VaultTx: 'A transaction was sent from the multisig',
  SpendingLimit: 'Spending limit used',
  SpendingLimitAdded: 'Spending limit added',
  SpendingLimitRemoved: 'Spending limit removed',
  ProgramUpgrade: 'Program code updated',
  Approval: 'A signer approved a proposal',
  Rejection: 'A signer voted against a proposal',
  Cancellation: 'A signer voted to cancel a proposal',
  ProposalCreated: 'A new proposal was made',
  TreasuryProposal: 'A proposal to move treasury funds was made',
  AuthorityActivity: 'A transaction involved a key solgov watches',
  AuthorityChange: 'The key that can change the code moved',
  ProposalPending: 'Proposal waiting',
  GovernanceActivity: 'Activity on the multisig',
  MintAuthorityChange: 'The key that can create the token changed',
  DVNConfigChange: 'Cross-chain message checks changed',
  OFTRouteChange: 'Cross-chain token route changed',
  IntegrityChange: 'Daily check found a change',
  NONCE: 'A signer used a wallet that can send pre-signed transactions',
  GovernanceConfigProposal: 'A change to the DAO voting rules was proposed',
  TimelockAdded: 'Timelock added',
  TimelockRemoved: 'Timelock removed',
  TimelockChanged: 'Timelock changed',
  ThresholdRaised: 'Approvals needed went up',
  ThresholdLowered: 'Approvals needed went down',
  SignersAdded: 'Signers added',
  SignersRemoved: 'Signers removed',
  SignerRotation: 'Signers swapped',
  ExternalAdminKeyAdded: 'A key outside the multisig can now change its settings',
  ExternalAdminKeyCleared: 'The outside key that could change the multisig settings was removed',
  ExternalAdminKeyChanged: 'The outside key that can change the multisig settings was replaced',
  AdminKeyChanged: 'A settings key moved',
  AdminHandoverProposed: 'A settings key is being handed over',
  AdminHandoverCleared: 'No settings key handover is waiting any more',
  VotersChanged: 'Signers who can vote changed',
  VoteConcentration: 'Voting power concentrated',
  Composability: 'Protocol connection changed',
};

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const joinAnd = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const s = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const family = (protocol: string) => protocol.replace(/\s*\(.*\)\s*$/, '').trim() || protocol;
// "Save (Solend) (Lending)" is the Lending part.
const partOf = (protocol: string) => { const p = /\(((?:[^()]|\([^()]*\))*)\)\s*$/.exec(protocol)?.[1]; return p ? partName(p) : null; };
/** A part's name as it reads in a list: "Mobile Fanout (mfan)" without its short code and "Scope, prices" as "Scope (prices)". */
export const partName = (p: string): string => p.trim().replace(/\s+\([^()\s]*\)$/, '').replace(/^([^,()]+), ([^()]+)$/, '$1 ($2)');

// What a program is, for people who don't know its name. The first word or two replaces a name that says nothing,
// such as the start of an address, and the rest follows "which". Each comes from the program's own published
// interface, from what it writes on-chain or from the team's docs. A program that isn't here is called by its name.
const PROGRAMS: Record<string, [name: string | null, does?: string]> = {
  'Ore|Liq3': ['buyback', 'uses SOL to buy ORE'],
  'Ore|3jSk': ['randomness', 'supplies the random numbers for its mining rounds'],
  'Ore|Staking': [null, 'holds staked ORE'],
  'Ore|stORE': [null, 'issues the liquid version of staked ORE'],
  'Jito|Steward': [null, "shares JitoSOL's stake between validators"],
  'Jito|Tip Payment': [null, 'collects the tips traders pay'],
  'Jito|Tip Distribution': [null, 'pays tips out to validators and their stakers'],
  'Jito|Validator History': [null, 'keeps a record of how validators have performed'],
  'Jito|Vault': [null, 'holds the tokens people restake'],
  'Kamino|kLend': ['lending'],
  'Kamino|Scope (prices)': ['Scope', 'supplies the prices Kamino uses'],
  'Kamino|KFarms': ['farms', 'pays out rewards'],
  'Kamino|Limit Orders (Limo)': ['limit order'],
  'Jupiter Perps|Doves (prices)': ['Doves', 'supplies the prices it trades at'],
  'Jupiter Agg|Aggregator V6': ['swap'],
  'Loopscale|Beam': [null, 'supplies prices for its loans'],
  'Orca|Whirlpools': [null, 'runs its main trading pools'],
  'Orca|Wave (waveQX)': ['Wavebreak', 'runs token launches'],
  'Raydium|AMM V4': [null, 'runs trading pools'],
  'Raydium|CLMM': [null, 'runs trading pools'],
  'Raydium|CP-Swap': [null, 'runs trading pools'],
  'Raydium|LaunchLab': [null, 'runs token launches'],
  'Pumpfun + PumpSwap|Bonding Curve': [null, 'runs new token launches'],
  'Pumpfun + PumpSwap|PumpSwap': [null, 'runs trading pools'],
  'Meteora|DLMM': [null, 'runs trading pools'],
  'Meteora|DLMM Pro': [null, 'runs trading pools'],
  'Meteora|DAMM V2': [null, 'runs trading pools'],
  'Meteora|Dynamic AMM': [null, 'runs trading pools'],
  'Meteora|DBC': [null, 'runs token launches'],
  'Meteora|PreS': ['presale', 'runs token presales'],
  'Meteora|DFSDO': ['fee sharing'],
  'Meteora|Distribution (pDis)': ['distribution', 'hands tokens out to a list of wallets'],
  'Magic Eden|CMZY': ['NFT minting'],
  'Magic Eden|M3MX': ['M3 marketplace'],
  'MetaDAO|Autocrat': [null, 'runs its proposals'],
  'GMSOL|TimeBQ': ['timelock', 'makes approved changes wait'],
  'Phoenix Eternal|Ember': [null, 'wraps tokens for trading'],
  'Phoenix Eternal|Flight': [null, 'lets other apps charge a fee on orders'],
  'Phoenix Eternal|Flicker': [null, 'runs orders that are split over time'],
  'Perena|Numeraire': [null, 'runs its stablecoin pools'],
  'Pyth|PytER': ['Express Relay'],
  'Pyth|rec2HHDD': ['second price receiver'],
  'Pyth|pyt2F414': ['second price feed'],
  'Helium|TukTuk': [null, 'runs scheduled tasks'],
  'Helium|Top (topqq)': ['auto top-up', 'keeps Data Credits topped up'],
  'Helium|Stake Controller (stcfi)': ['vote outcome', 'acts on the result of votes'],
  'Helium|HcrLP': ['scheduled claims'], 'Helium|hcrLP': ['scheduled claims'],
  'Helium|We1cG': ['welcome pack'], 'Helium|we1cG': ['welcome pack'],
};
const MAIN = new Set(['Drift|Velocity', 'Ore|Ore V3']);
// Names that are only the start of an address, with what the program does still unknown.
const ONLY_ADDRESS = /^(LUCK57|Luck|WDPK|PCKj|TitanLoz|sponsorK|ALTMANw3|sSo1i|endoLNCK|12cJK|HDw2E7P8|Aux 1|Parcl Perps Aux)\b/i;
/** A program in plain words: "its main program", "the Steward program" with what it does, or null when it isn't named. */
export function programWords(label: string, part = partOf(label)): { called: string; does: string | null; main: boolean } | null {
  if (!part) return null;
  const f = family(label), hit = PROGRAMS[`${f}|${part}`];
  if (MAIN.has(`${f}|${part}`) || part.toLowerCase() === f.toLowerCase()) return { called: 'main program', does: null, main: true };
  if (!hit && ONLY_ADDRESS.test(part)) return { called: 'one of its programs', does: null, main: false };
  return { called: `${hit?.[0] ?? part} program`, does: hit?.[1] ?? null, main: false };
}
const timeOfRow = (e: EventRow) => Date.parse(e.timestamp || e.date || '') || 0;

// An older multisig's account changes with every step taken on it, whatever the step was.
export const accountOnly = (e: EventRow): boolean => e.type === 'VaultTx' && /^Account data changed$/.test(e.detail ?? '');
// Anyone can send SOL to a watched key, so a transaction that touches one says nothing about the team. The
// scan's notes on what a signer's own wallet did (logged as "[HIGH] ...") aren't about the protocol either.
export const internalOnly = (e: { type: string; detail?: string }): boolean =>
  e.type === 'AuthorityActivity' || e.type === 'NONCE' || (e.type === 'VaultTx' && /^\[(CRITICAL|HIGH|MEDIUM|MONITOR|LOW)\]/.test(e.detail ?? ''));

// Steps on a multisig that Helius reports without a type of their own.
const STEPS: [RegExp, string][] = [
  [/^config change$/i, 'The multisig settings were changed'],
  [/^(create|propose) config transaction$/i, 'A change to the multisig settings was proposed'],
  [/^(create|propose) (vault |batch )?transaction$/i, 'A new proposal was made'],
  [/^execute (vault |batch )?transaction$/i, 'A transaction was sent from the multisig'],
  [/^approve /i, 'A signer approved a proposal'],
  [/^reject /i, 'A signer voted against a proposal'],
  [/^cancel /i, 'A signer voted to cancel a proposal'],
];
export const stepSay = (what: string): string | null => STEPS.find(([re]) => re.test(what.replace(/_/g, ' ')))?.[1] ?? null;

export function eventName(e: { type: string; detail?: string }): string | null {
  return accountOnly(e as EventRow) ? 'Activity on the multisig' : EVENT_LABELS[e.type] ?? null;
}

// The same kind of event several times over, where "A signer approved a proposal 9 times" would read as one person.
export function timesOver(e: { type: string; detail?: string }, n: number): string {
  if (accountOnly(e as EventRow) || e.type === 'GovernanceActivity') return `Activity on the multisig ${times(n)}`;
  if (e.type === 'Approval') return `Signers approved proposals ${times(n)}`;
  if (e.type === 'Rejection') return `Signers voted against proposals ${times(n)}`;
  if (e.type === 'Cancellation') return `Signers voted to cancel proposals ${times(n)}`;
  if (e.type === 'ProposalCreated') return `${n} new proposals were made`;
  if (e.type === 'TreasuryProposal') return `${n} proposals to move treasury funds were made`;
  if (e.type === 'VaultTx') return `${n} transactions were sent from the multisig`;
  return `${EVENT_LABELS[e.type] ?? e.type} ${times(n)}`;
}

/**
 * Who holds a key, from the text detectors/holder.ts writes. `name` is the protocol the key belongs to, so
 * its own multisig is called that. `wait` is the timelock when a multisig holds it.
 */
export function holderWords(text: string, name: string): { who: string; wait: string | null } {
  let m: RegExpExecArray | null;
  const t = text.trim();
  const noted = EARLIER[t.slice(0, 8)];
  if (noted && noted !== t) return holderWords(noted, name);
  const own = `${name}'s own`;
  // "Jupiter Agg" is the name the scanner uses for Jupiter's main multisig.
  const plain = (label: string) => family(label).replace(/ Agg$/, '');
  if (/^nobody\b/.test(t)) return { who: 'nobody', wait: null };
  if ((m = /^(.+) vault \((\d+) of (\d+) signers, (.+?)(, external admin key set)?\)$/.exec(t))) {
    const same = family(m[1]).toLowerCase() === family(name).toLowerCase();
    return { who: same ? `${own} ${m[2]} of ${m[3]} multisig` : `the ${m[2]} of ${m[3]} ${plain(m[1])} multisig`, wait: m[4] };
  }
  if ((m = /^(.+) vault$/.exec(t))) return { who: family(m[1]).toLowerCase() === family(name).toLowerCase() ? `${own} multisig` : `the ${plain(m[1])} multisig`, wait: null };
  if ((m = /^(.+) council \(/.exec(t))) return { who: `the ${m[1]} council`, wait: null };
  if ((m = /^(.+) governance treasury \(/.exec(t))) return { who: `the ${m[1].replace(/ DAO$/, '')} DAO`, wait: null };
  const key = /^([1-9A-HJ-NP-Za-km-z]{6,44})(?=\.\.\.|$)/.exec(t)?.[1];
  if (/quantum-resistant key/.test(t)) return { who: `one wallet with a quantum-resistant key${key ? ` (${key.slice(0, 6)}...)` : ''}`, wait: null };
  if (/one ordinary wallet/.test(t)) return { who: `one ordinary wallet${key ? ` (${key.slice(0, 6)}...)` : ''}`, wait: null };
  if (key) return { who: `an account solgov hasn't identified (${key.slice(0, 6)}...)`, wait: null };
  return { who: t || 'an unknown holder', wait: null };
}

/** "a" or "an" before a waiting time, since it is read aloud as "an 8 hour wait". */
export const withA = (wait: string): string => `${/^(8\d*|11|18)(?!\d)/.test(wait) ? 'an' : 'a'} ${wait}`;

// Holders identified on-chain by hand: keys that have since moved and keys that are not a multisig.
const EARLIER: Record<string, string> = {
  BCTmawGz: "deBridge's own governance program",
  FMP7rvAs: 'FMP7rvAs... (one ordinary wallet)',
  GoFoFfED: "Chainlink CCIP's own signer groups",
  '2rCAC1VK': "Wormhole's guardians",
  DHyAcRbF: "Wormhole's guardians",
  '3cVZHphy': "Wormhole's guardians",
};
const ARROW = / → /;
/** The move of an upgrade key, from any of the ways it has been logged. */
export function keyMove(e: EventRow, nameOf: KeyName = () => null): KeyMove | null {
  if (e.type !== 'AuthorityChange') return null;
  const d = (e.detail ?? '').trim();
  const known = (raw: string) => {
    const start = /^([1-9A-HJ-NP-Za-km-z]{6,44})(?:\.\.\.)?$/.exec(raw.trim())?.[1];
    return (start && (EARLIER[start.slice(0, 8)] ?? nameOf(start))) || (/^[1-9A-HJ-NP-Za-km-z]{8}\.\.\. \(not a vault /.test(raw) && EARLIER[raw.slice(0, 8)]) || raw.trim();
  };
  const part = partOf(e.protocol);
  const row = (what: string | null, from: string | null, to: string): KeyMove => ({ protocol: family(e.protocol), parts: what ? [what] : [], from, to, at: timeOfRow(e) });
  let m: RegExpExecArray | null;
  if ((m = /^Who can upgrade it: (.+)$/.exec(d)) && ARROW.test(m[1])) { const [a, b] = m[1].split(ARROW); return row(part, known(a), known(b)); }
  if ((m = /^Who can upgrade program \S+ changed to (.+)$/.exec(d))) return row(part, null, known(m[1]));
  if ((m = /^(.+?): who can upgrade it changed from (\S+) to (.+)$/.exec(d))) return row(m[1], known(m[2]), known(m[3]));
  if ((m = /^(.*?) authority CHANGED:\s*(\S+)\s*→\s*(\S+)/.exec(d))) return row(m[1] || part, known(m[2]), known(m[3]));
  if ((m = /upgrade authority changed to (\S+)/.exec(d))) return row(part, null, known(m[1]));
  return null;
}

/**
 * Every upgrade key move once. The live watch and the daily check can both log one, and a team often moves
 * several programs together, so moves to the same holder within a day become one row that names each program.
 */
export function keyMoves(events: EventRow[], nameOf?: KeyName): KeyMove[] {
  const out: KeyMove[] = [];
  const rows = events.map(e => keyMove(e, nameOf)).filter((m): m is KeyMove => !!m).sort((a, b) => a.at - b.at);
  for (const r of rows) {
    const who = (t: string) => holderWords(t, r.protocol).who;
    const hit = out.find(o => o.protocol === r.protocol && who(o.to) === who(r.to) && Math.abs(o.at - r.at) <= 24 * 3600_000);
    if (!hit) { out.push({ ...r, parts: [...r.parts] }); continue; }
    for (const p of r.parts) if (!hit.parts.includes(p)) hit.parts.push(p);
    hit.from ??= r.from;
  }
  return out;
}

/** "The code of Main and Settings is now controlled by deBridge's own 2 of 3 multisig". */
export function moveSay(m: KeyMove, name = m.protocol): string {
  const { who } = holderWords(m.to, name);
  const code = m.parts.length ? `The code of ${joinAnd(m.parts)}` : 'The code of one of its programs';
  const wallet = /^one ordinary wallet( \(.+\))?$/;
  if (wallet.test(who) && m.from && wallet.test(holderWords(m.from, name).who)) return `Control of ${code.charAt(0).toLowerCase()}${code.slice(1)} moved from one ordinary wallet to another${wallet.exec(who)![1] ?? ''}`;
  return who === 'nobody' ? `${code} can no longer be changed by anyone` : `${code} is now controlled by ${who}`;
}

/** Where the key was before, or null when it isn't known. */
export const movedFrom = (m: KeyMove, name = m.protocol): string | null => (m.from && m.from !== 'unknown' && !/^Control of /.test(moveSay(m, name)) ? holderWords(m.from, name).who : null);

// "Voltr protocol admin (the key for program-wide settings)" without its note.
const bare = (label: string) => label.replace(/\s*\([^()]*\)$/, '');
/** What the key can do, from the note after its label. */
export const keyNote = (detail: string): string | null => /^[^:]*?\(([^()]*)\): /.exec(detail)?.[1] ?? null;

/** An admin watch record in a sentence: "Main admin: A → B" becomes "Main admin is now held by B". */
export function settingsKeySay(detail: string, name: string): string {
  const who = (t: string) => holderWords(t, name);
  const wait = (w: string | null) => (w ? ` with ${/^no /.test(w) ? w : withA(w)}` : '');
  let m: RegExpExecArray | null;
  if ((m = /^(.+?): handover proposed to (.+?)\. It takes effect only once the new key claims it\.?$/.exec(detail))) return `${bare(m[1])} is being handed over to ${who(m[2]).who} and stays where it is until the new holder accepts it`;
  if ((m = /^(.+?): no handover pending \(was proposed to (.+)\)$/.exec(detail))) return `The handover of ${bare(m[1])} is no longer waiting`;
  if ((m = /^(.+?): (.+) → (.+)$/.exec(detail))) {
    const to = who(m[3]), from = m[2] === 'unknown' || m[2] === 'none' ? null : who(m[2]).who;
    if (m[3] === 'none' || to.who === 'nobody') return `${bare(m[1])} was removed so nobody holds it now`;
    return `${bare(m[1])} is now held by ${to.who}${wait(to.wait)}${from ? `. Before this it was held by ${from}` : ''}`;
  }
  return detail;
}

export interface SettingWords { protocol: string; words: string[] }
/** A change to a multisig's own settings, which settingsFrom puts into words together with the others. */
export const isSetting = (e: EventRow): boolean => SETTING.test(e.detail ?? '') || e.type.startsWith('ExternalAdminKey');
const SETTING = /^((Threshold|Timelock|Total signers|Members|Members who can vote on proposals|Members with vote permission|Signer rotation|Added|Removed):|Voting rights changed for )/;

/** What changed on each multisig from the first record to the last, so a set of steps reads as one change. */
export function settingsFrom(events: EventRow[]): SettingWords[] {
  const by = new Map<string, EventRow[]>();
  for (const e of events) if (isSetting(e)) by.set(e.protocol, [...(by.get(e.protocol) ?? []), e]);
  const out: SettingWords[] = [];
  for (const [protocol, all] of by) {
    const rows = [...all].sort((a, b) => timeOfRow(a) - timeOfRow(b));
    const span = (re: RegExp): [string, string] | null => {
      const hits = rows.map(r => re.exec(r.detail ?? '')).filter((m): m is RegExpExecArray => !!m);
      return hits.length ? [hits[0][1].trim(), hits[hits.length - 1][2].trim()] : null;
    };
    const words: string[] = [];
    const need = span(/^Threshold:\s*(\d+)\s*→\s*(\d+)/), lock = span(/^Timelock:\s*(.+?)\s*→\s*(.+?)\s*$/);
    const total = span(/^(?:Total signers|Members):\s*(\d+)\s*→\s*(\d+)/), voters = span(/^Members (?:who can vote on proposals|with vote permission):\s*(\d+)\s*→\s*(\d+)/);
    const none = (x: string) => /^(none|0|0s)$/i.test(x);
    if (need && need[0] !== need[1]) words.push(`approvals needed went from ${need[0]} to ${need[1]}`);
    if (lock && lock[0] !== lock[1]) words.push(none(lock[0]) ? `${withA(lock[1])} timelock was added` : none(lock[1]) ? `the ${lock[0]} timelock was removed` : `the timelock went from ${lock[0]} to ${lock[1]}`);
    const moved = (sign: string) => {
      const seen = new Set<string>();
      return rows.reduce((n, r) => {
        const m = /^Total signers:\s*(\d+)\s*→\s*(\d+)\s*\(([+-])(\d+)\)/.exec(r.detail ?? '');
        const k = `${r.detail}|${(r.timestamp ?? '').slice(0, 16)}`;
        if (!m || m[3] !== sign || seen.has(k)) return n;
        seen.add(k);
        return n + +m[4];
      }, 0);
    };
    let came = moved('+'), left = moved('-');
    const were = (n: number, what: string) => `${s(n, 'signer')} ${n === 1 ? 'was' : 'were'} ${what}`;
    const swap = rows.map(r => /^Signer rotation:\s*(\d+) swapped \(total signers unchanged at (\d+)\)/.exec(r.detail ?? '')).filter((m): m is RegExpExecArray => !!m);
    if (total) {
      // "13 → 12 (-4)" on its own is one half of a swap, so 3 must have joined. A count that is too small
      // to explain the total means a step was logged without one, and then only the total is said.
      const net = +total[1] - +total[0];
      if (came - left !== net) {
        if (came && !left && came > net) left = came - net;
        else if (left && !came && left > -net) came = left + net;
        else came = left = 0;
      }
      if (total[0] !== total[1]) words.push(came && left ? `signers went from ${total[0]} to ${total[1]} with ${came} added and ${left} removed` : `signers went from ${total[0]} to ${total[1]}`);
      else words.push(came && came === left ? `${were(came, 'replaced')} and there are still ${total[1]}` : `signers changed and there are still ${total[1]}`);
    } else if (swap.length) words.push(`${were(swap.reduce((n, m) => n + +m[1], 0), 'replaced')} and there are still ${swap[swap.length - 1][2]}`);
    else {
      const keys = (re: RegExp) => new Set(rows.flatMap(r => re.exec(r.detail ?? '')?.[1].split(/,\s*/) ?? [])).size;
      const a = keys(/^Added:\s*(.+)$/), r = keys(/^Removed:\s*(.+)$/);
      if (a || r) words.push(a && a === r ? were(a, 'replaced') : a && r ? `${were(a, 'added')} and ${r} removed` : were(a || r, a ? 'added' : 'removed'));
    }
    // Said on its own only when it isn't the same change as the signers.
    if (voters && voters[0] !== voters[1] && !(total && total[1] === voters[1])) words.push(`signers who can vote went from ${voters[0]} to ${voters[1]}`);
    const rights = rows.map(r => /^Voting rights changed for .*\((\d+) can vote, as before\)/.exec(r.detail ?? '')).filter((m): m is RegExpExecArray => !!m);
    if (rights.length && !(voters && voters[0] !== voters[1])) words.push(`a different set of signers can now vote and there are still ${rights[rights.length - 1][1]} of them`);
    for (const t of new Set(rows.filter(r => r.type.startsWith('ExternalAdminKey')).map(r => r.type))) words.push(EVENT_LABELS[t].charAt(0).toLowerCase() + EVENT_LABELS[t].slice(1));
    if (words.length) out.push({ protocol, words });
  }
  return out;
}

// ---- DAO proposals --------------------------------------------------------------------------------

// The state a proposal had when it was read.
const PROPOSAL_STATE: Record<string, string> = {
  Draft: 'was still a draft', SigningOff: 'was waiting to open for voting', Voting: 'was open for voting', Succeeded: 'had passed', Executing: 'was being carried out',
  Completed: 'had been carried out', Cancelled: 'had been cancelled', Defeated: 'had been voted down', ExecutingWithErrors: 'was being carried out with errors', Vetoed: 'had been vetoed',
};

// What the proposal would do if it was carried out. A proposal has changed nothing yet, so each part says "would".
function wouldDo(note: string): string {
  return joinAnd(note.split('; ').map(n => {
    let m: RegExpExecArray | null;
    if ((m = /^sets governance config(?:: (.+))?$/.exec(n))) return `would change the DAO's voting rules${m[1] ? ` (${m[1].replace(/hold-up time/g, 'wait after passing').replace(/vote threshold/g, 'votes needed').replace(/Disabled/g, 'off')})` : ''}`;
    if (/^sets realm config$/.test(n)) return "would change the DAO's own settings";
    if (/^removes realm authority$/.test(n)) return "would remove the key that can change the DAO's own settings";
    if (/^transfers realm authority$/.test(n)) return "would give the key that can change the DAO's own settings to a new holder";
    if ((m = /^transfers ([\d.,]+\w*)( SOL)?(?: ~(\S+?))?(?:, ([\d.]+% of supply))?(?: to (\S+?)\.\.)?$/.exec(n))) return `would send ${m[1]}${m[2] ?? ' tokens'}${m[3] ? ` worth about ${m[3]}` : ''}${m[4] ? ` (${m[4]})` : ''} from the treasury${m[5] ? ` to ${m[5]}...` : ''}`;
    if (/^token authority change$/.test(n)) return 'would change who controls one of its token accounts';
    if (/^delegates spend authority over treasury$/.test(n)) return 'would let another account spend from the treasury';
    if (/^program authority change$/.test(n)) return 'would change who can update a program';
    return `would do this: ${n}`;
  }));
}

/** A DAO record from the log ("Name [Voting] · what it sets") or a DAO alert, as a sentence. */
export function daoSay(text: string): string | null {
  const d = text.trim();
  const called = (name: string) => `A proposal called "${name}"`;
  let m: RegExpExecArray | null;
  if ((m = /^governance config changed: (.+?), timelock ([\d.]+)h$/.exec(d))) return `The DAO's voting rules changed and a proposal now needs ${m[1]}${+m[2] ? ` and then waits ${s(+m[2], 'hour')}` : ' with no wait after it passes'}`;
  if ((m = /^new proposal: (.+) \[(\w+)\]$/.exec(d)) && PROPOSAL_STATE[m[2]]) return m[2] === 'Voting' ? `${called(m[1])} is open for voting` : `${called(m[1])} was made and it ${PROPOSAL_STATE[m[2]]} when it was read`;
  if ((m = /^proposal (.+?): "(.+)"(?: \[(\w+)\])?$/.exec(d))) return `${called(m[2])} ${wouldDo(m[1])}${m[3] ? ` and it ${PROPOSAL_STATE[m[3]]} when it was read` : ''}`;
  if ((m = /^(.+) \[(\w+)\](?: · (.+))?$/.exec(d)) && PROPOSAL_STATE[m[2]]) return m[3] ? `${called(m[1])} ${wouldDo(m[3])} and it ${PROPOSAL_STATE[m[2]]} when it was read` : `${called(m[1])} ${PROPOSAL_STATE[m[2]]} when it was read`;
  if (/^one wallet \(/.test(d)) return upperFirst(d);
  return null;
}

// ---- Token keys and cross-chain checks ------------------------------------------------------------

/** The twice-daily check on token keys and cross-chain settings, without its technical words. */
function integritySay(d: string): string | null {
  let m: RegExpExecArray | null;
  if ((m = /^(.+?) \(.+\) (mint|freeze) authority changed: (.+) → (.+)$/.exec(d))) {
    const who = (t: string): string => {
      const [, kind, key] = /^(.+?)(?: ([1-9A-HJ-NP-Za-km-z]{8}))?$/.exec(t.trim())!;
      const at = key ? ` (${key.slice(0, 6)}...)` : '';
      const sig = /^(\d+)\/(\d+) SPL Multisig$/.exec(kind);
      if (/^(null|renounced)$/.test(kind)) return 'nobody';
      if (sig) return `a ${sig[1]} of ${sig[2]} multisig${at}`;
      if (kind === 'single keypair') return `one ordinary wallet${at}`;
      if (kind === 'Squads vault') return `a Squads multisig${at}`;
      if (/PDA$/.test(kind)) return `a program${at}`;
      return `an account solgov hasn't identified${at}`;
    };
    const can = `${m[2] === 'mint' ? 'create' : 'freeze'} ${m[1]}`, now = who(m[4]), was = who(m[3]);
    return `${now === 'nobody' ? `Nobody can ${can} any more` : `The key that can ${can} is now held by ${now}`}. Before this ${was === 'nobody' ? 'nobody held the key' : `${now === 'nobody' ? 'the key' : 'it'} was held by ${was}`}`;
  }
  if ((m = /^(.+) DVN quorum (?:lowered|raised) from (\d+) to (\d+)$/.exec(d))) return `${m[1]}, which checks cross-chain messages, now needs ${s(+m[3], 'signature')} to confirm one instead of ${m[2]}`;
  if ((m = /^(.+) DVN signer count changed from (\d+) to (\d+)$/.exec(d))) return `${m[1]}, which checks cross-chain messages, went from ${s(+m[2], 'signer')} to ${m[3]}`;
  if ((m = /^(.+) → (.+): new route that needs 1 DVN/.exec(d))) return `${m[1]} can now move to ${m[2]} and 1 checker has to confirm each transfer`;
  if ((m = /^(.+) → (.+): route removed$/.exec(d))) return `The route for moving ${m[1]} to ${m[2]} was removed`;
  if ((m = /^(.+) → (.+): required DVN count (?:lowered|raised) from (\d+) to (\d+)$/.exec(d))) return `Moving ${m[1]} to ${m[2]} now needs ${s(+m[4], 'checker')} to confirm each transfer instead of ${m[3]}`;
  return null;
}

/** One event as a full sentence without its protocol's name. */
export function sayEvent(e: EventRow, nameOf?: KeyName): string {
  const name = family(e.protocol), d = (e.detail ?? '').trim();
  const move = keyMove(e, nameOf);
  if (move) return moveSay(move, name);
  if (e.type === 'AdminKeyChanged' || e.type === 'AdminHandoverProposed' || e.type === 'AdminHandoverCleared') return settingsKeySay(d, name);
  const set = settingsFrom([e])[0];
  if (set) return upperFirst(joinAnd(set.words));
  if (e.type === 'ProgramUpgrade') {
    const what = /^(.+?) upgraded:/.exec(d)?.[1] ?? partOf(e.protocol);
    const w = what ? programWords(`${name} (${what})`, partName(what)) : null;
    return !w || w.called === 'one of its programs' ? 'The code of one of its programs was updated' : `The code of ${w.main ? 'its' : 'the'} ${w.called} was updated`;
  }
  if (e.type === 'GovernanceActivity' && stepSay(d)) return stepSay(d)!;
  const more = daoSay(d) ?? integritySay(d);
  if (more) return more;
  // These already say what happened in words of their own.
  if (/^(SpendingLimitAdded|SpendingLimitRemoved|GuardianChange|PauseChange|LimitChange|DaoVote|LinkedChanges)$/.test(e.type) && d) return d.replace(/^Spending limit added: (.+)$/, 'A new spending limit means $1').replace(/^Spending limit removed: before this, (.+)$/, 'A spending limit was removed. Before this $1');
  if (e.type === 'SignerGroupsChange') return d.replace(/^They went from /, 'The approvals needed went from ');
  const label = eventName(e) ?? upperFirst(e.type.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
  const filler = /^(Account data changed|Authority activity at .*|Multisig transaction|Vault transaction executed|unknown|Program finalised|Proposal (approved|rejected|created|cancelled).*)$/i;
  return d && d !== label && !filler.test(d) ? `${label}: ${d}` : label;
}
