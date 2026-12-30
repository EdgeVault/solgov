// Money alerts for people who follow a protocol: a message when money leaves its vaults much faster than usual.
// They are off for everyone until a solgov admin switches them on in the bot, and after that each person
// chooses them for themselves.

import * as path from 'path';
import { readJsonLoose, writeJsonAtomic } from './json-file';
import { follows } from './protocol-names';

const DIR = path.join(__dirname, '..', '..', 'data', 'early');
const SWITCH_FILE = path.join(DIR, 'followers.json'), VAULTS_FILE = path.join(DIR, 'vaults.json');

export const moneyAlertsOpen = (): boolean => readJsonLoose<{ open?: boolean }>(SWITCH_FILE, {}).open === true;
export const openMoneyAlerts = (open: boolean): void => writeJsonAtomic(SWITCH_FILE, { open, changedAt: new Date().toISOString() });

export const watchedForMoney = (): string[] => [...new Set((readJsonLoose<{ vaults?: { protocol: string }[] }>(VAULTS_FILE, {}).vaults ?? []).map(v => v.protocol))];

/** Which of the followed names have vaults solgov watches. A multisig someone tracks by its address never does. */
export function moneyCover(followed: string[], watched = watchedForMoney()): { yes: string[]; no: string[] } {
  const has = (p: string) => !/^tracked: /i.test(p) && watched.some(w => follows(w, p));
  return { yes: followed.filter(has), no: followed.filter(p => !has(p)) };
}
