// The classic view reads links in an older shape. This turns the checked list in connections.ts into it, so
// both views show the same links.
import { ABOUT, TEAM_SAID } from './about';
import { CONNECTIONS, type Connection, type ConnectionBasis, type ConnectionKind } from './connections';
import { PROTOCOLS } from './protocols';

export interface Relationship {
  protocol: string;
  type: 'oracle' | 'collateral' | 'routing' | 'settlement' | 'lending';
  direction: 'upstream' | 'downstream';
  detail: string;
  verified: string;
  caveat?: string;
}

export interface ExposureNode {
  name: string;
  role: string;
  governance: string;
  timelock: string;
  activeVoters: string;
  configChanges: number;
  note?: string;
}

export interface ProtocolExposure {
  name: string;
  tvl?: string;
  description: string;
  oracles: ExposureNode[];
  collateral: ExposureNode[];
  routing: ExposureNode[];
  settlement: ExposureNode[];
  protocolDisclosed?: string;
}

const TYPE: Record<ConnectionKind, Relationship['type']> = { prices: 'oracle', collateral: 'collateral', deposits: 'lending', swaps: 'routing', 'built-on': 'settlement' };
const BASIS: Record<ConnectionBasis, string> = { chain: 'on-chain', live: 'live data', docs: 'docs', news: 'news' };

const toRelationship = (c: Connection): Relationship => ({ protocol: c.on, type: TYPE[c.kind], direction: 'downstream', detail: c.what, verified: BASIS[c.basis], caveat: c.note });

export const RELATIONSHIPS: Record<string, Relationship[]> = Object.fromEntries(Object.entries(CONNECTIONS).map(([name, list]) => [name, list.map(toRelationship)]));

export function getRelationships(protocol: string): { upstream: Relationship[]; downstream: Relationship[] } {
  const upstream: Relationship[] = [];
  for (const [name, list] of Object.entries(RELATIONSHIPS)) {
    for (const r of list) if (r.protocol === protocol) upstream.push({ ...r, protocol: name, direction: 'upstream' });
  }
  return { upstream, downstream: RELATIONSHIPS[protocol] ?? [] };
}

export function connectionCount(protocol: string): number {
  const { upstream, downstream } = getRelationships(protocol);
  return upstream.length + downstream.length;
}

export const exposureNodeProtocol = (name: string): string => name;

export function resolveExposureNode(node: ExposureNode): ExposureNode {
  const live = PROTOCOLS.find(p => p.name === node.name);
  if (!live) return node;
  if (!live.threshold) {
    const how = live.version === 'Realms DAO' ? 'DAO vote' : live.version;
    return { ...node, governance: how, timelock: live.timelockLabel, activeVoters: 'N/A' };
  }
  const voters = live.activeVoters > 0 ? live.activeVoters : live.totalMembers;
  const versionTag = live.version === 'Squads V4' ? ' V4' : live.version === 'Squads V3' ? ' V3' : live.version === 'Squads Mesh' ? ' Mesh' : '';
  return { ...node, governance: `${live.threshold}/${voters}${versionTag}`, timelock: live.timelockLabel, activeVoters: `${live.activeVoters || voters}/${voters}` };
}

const layer = (name: string, kinds: ConnectionKind[]): ExposureNode[] =>
  (CONNECTIONS[name] ?? [])
    .filter(c => kinds.includes(c.kind))
    .map(c => ({ name: c.on, role: c.what, governance: 'External', timelock: 'N/A', activeVoters: 'External', configChanges: 0, note: c.note }));

export const EXPOSURES: Record<string, ProtocolExposure> = Object.fromEntries(
  Object.entries(ABOUT).map(([name, description]) => [name, {
    name, description, protocolDisclosed: TEAM_SAID[name],
    oracles: layer(name, ['prices']), collateral: layer(name, ['collateral']), routing: layer(name, ['swaps', 'deposits']), settlement: layer(name, ['built-on']),
  }]),
);

export const EXPOSURE_PROTOCOLS = Object.keys(EXPOSURES);
