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
  if (h.kind === 'dao-treasury') return 'DAO';
  if (h.kind === 'multisig-vault') return `Multisig ${h.threshold}/${h.memberCount} · ${timelock(h.timeLock)}`;
  return 'Unlinked key';
}

// Who holds a protocol's admin keys, in a few words.
export function adminKeysSummary(t: AdminTarget): { label: string; tip: string } {
  const active = t.fields.filter(f => f.kind === 'active');
  const label = active[0] ? describe(active[0].holder) + (active.length > 1 ? ` +${active.length - 1}` : '') : '-';
  const pending = t.fields.some(f => f.kind === 'pending' && f.handoverProposed);
  const tip = active.map(f => `${title(f.label)}: ${describe(f.holder)}`).join('. ') + (pending ? '. A handover is proposed.' : '') + ' Open the row for details.';
  return { label: pending ? `${label} · handover` : label, tip };
}
