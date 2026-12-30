import type { AdminHolder, AdminWatch } from '../hooks/useLiveData';

type AdminTarget = AdminWatch['targets'][number];

function timelock(sec: number): string {
  if (!sec) return 'no timelock';
  const h = sec / 3600;
  return h >= 1 ? `${Math.round(h)}h` : `${Math.round(sec / 60)}min`;
}

// "Kamino Lend main market owner (the key that controls the market's settings)" without the bracketed part.
const title = (label: string) => {
  const i = label.indexOf(' (');
  return i > 0 && label.endsWith(')') ? label.slice(0, i) : label;
};

function describe(h: AdminHolder | null): string {
  if (!h) return 'None set';
  if (h.kind === 'immutable') return 'Nobody (fixed)';
  if (h.kind === 'dao-treasury') return h.vote?.by === 'council' && h.vote.council ? `DAO council ${h.vote.council.threshold}/${h.vote.council.seats}` : 'DAO';
  if (h.kind === 'multisig-vault') return `Multisig ${h.threshold}/${h.memberCount} · ${timelock(h.timeLock)}`;
  return h.quantum ? 'One wallet, quantum-resistant' : h.wallet ? 'One wallet' : 'Unlinked key';
}

// Every key solgov reads for a protocol, which can sit in the settings of several of its programs.
export function adminKeysOf(watch: AdminWatch | null | undefined, protocol: string) {
  const targets = watch?.targets.filter(t => t.protocol === protocol) ?? [];
  return targets.length ? { ...targets[0], fields: targets.flatMap(t => t.fields.map(f => ({ ...f, account: t.account }))) } : null;
}

// Who holds a protocol's admin keys, in a few words.
export function adminKeysSummary(t: AdminTarget): { label: string; tip: string } {
  const active = t.fields.filter(f => f.kind === 'active');
  const label = active[0] ? describe(active[0].holder) + (active.length > 1 ? ` +${active.length - 1}` : '') : '-';
  const pending = t.fields.some(f => f.kind === 'pending' && f.handoverProposed);
  const tip = active.map(f => `${title(f.label)}: ${describe(f.holder)}`).join('. ') + (pending ? '. A handover is proposed.' : '') + ' Open the row for details.';
  return { label: pending ? `${label} · handover` : label, tip };
}
