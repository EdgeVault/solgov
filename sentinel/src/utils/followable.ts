// The name a subscription is stored under, or null when solgov sends no alerts for what was typed.

import * as fs from 'fs';
import * as path from 'path';
import { WATCH_LIST } from '../watch-list';
import { resolveName } from '../llm-tools';
import { currentRows } from './live-rows';
import { isNotTheirs } from './not-theirs';
import { protocolOf } from './protocol-names';

const DATA = path.join(__dirname, '..', '..', 'data');
const read = (file: string): any => { try { return JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf-8')); } catch { return null; } };

export function followableName(query: string, state: any = read('monitor-state.json'), programs: any = read('programs/tracked-program-watch.json')): string | null {
  const rows = state ? Object.keys(currentRows(state)).filter(k => !k.startsWith('_')) : [];
  const watched = WATCH_LIST.map(w => w.name);
  const labels = (Array.isArray(programs) ? programs : programs?.programs ?? []).filter((x: any) => x?.name && !isNotTheirs(x.programId)).map((x: any) => x.name);
  const direct = resolveName(rows, query) ?? resolveName(watched, query);
  if (direct) return direct;
  // A program label ("Marginfi (Lending V2)") is followed as its whole protocol unless the part was typed.
  const label = resolveName(labels, query);
  return label ? (query.includes('(') ? label : protocolOf(label)) : null;
}
