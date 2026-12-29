// Which open DAO votes the vote watch has already told people about, so the scan doesn't say them twice.

import * as path from 'path';
import { readJsonLoose } from './json-file';
import { escapeHtml } from './telegram-html';

export const VOTES_FILE = path.join(__dirname, '..', '..', 'data', 'early', 'votes-state.json');

export function voteWasTold(dao: string, message: string): boolean {
  const s = readJsonLoose<{ watching?: Record<string, { dao: string; name: string; toldOpen?: boolean }> } | null>(VOTES_FILE, null);
  return Object.values(s?.watching ?? {}).some(v => v.dao === dao && v.toldOpen && !!v.name && message.includes(escapeHtml(v.name)));
}
