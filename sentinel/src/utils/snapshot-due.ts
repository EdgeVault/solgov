import * as path from 'path';
import { readJsonLoose } from './json-file';

// Half an hour of slack, so a run that starts slightly early still counts.
const SLACK_MS = 30 * 60_000;

export function isDue(scannedAt: string | undefined, everyHours: number, now = Date.now()): boolean {
  const last = Date.parse(scannedAt ?? '');
  return !(now - last < everyHours * 3600_000 - SLACK_MS);
}

// Whether a snapshot in data/ needs writing again. A missing or unreadable file counts as due.
export function snapshotDue(file: string, everyHours: number): boolean {
  return isDue(readJsonLoose<{ scannedAt?: string }>(path.join(__dirname, '..', '..', 'data', file), {}).scannedAt, everyHours);
}
