// The monitor-state rows that describe a multisig solgov tracks today. The state file keeps a row after
// its multisig stops being scanned, so every reader that lists protocols goes through this first.

import { dropNotTheirs } from './not-theirs';

type Obj = Record<string, any>;
const isRow = (k: string, v: any) => !k.startsWith('_') && !!v && typeof v === 'object';

// Drops addresses that belong to another project, and a "Name (role)" row whose address is the same
// multisig as the plain "Name" row.
export function currentRows(state: Obj): Obj {
  const out = dropNotTheirs(state);
  for (const [k, v] of Object.entries(out)) {
    const head = out[k.replace(/\s*\(.*\)\s*$/, '')];
    if (isRow(k, v) && head && head !== v && v.address && head.address === v.address) delete out[k];
  }
  return out;
}

// The row read longest ago. One row that has stopped updating is then visible, where the newest read
// would hide it. A row with no usable time counts as the oldest.
export function oldestRead(state: Obj): { name: string; at: string | null } | null {
  let worst: { name: string; at: string | null } | null = null;
  for (const [name, v] of Object.entries(currentRows(state))) {
    if (!isRow(name, v)) continue;
    const at = typeof v.lastChecked === 'string' && !Number.isNaN(Date.parse(v.lastChecked)) ? v.lastChecked : null;
    if (at === null) return { name, at };
    if (!worst || Date.parse(at) < Date.parse(worst.at!)) worst = { name, at };
  }
  return worst;
}
