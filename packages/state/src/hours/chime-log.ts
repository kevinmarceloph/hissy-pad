// The chimes that rang, on this device (core/hours/chime-log.ts has the rules). A browser
// writes one when it rings; a phone hands over what it scheduled and the ones that have come
// due since are worked out when the app next runs. Kept in the device's meta, never synced.
import { createStore } from 'zustand/vanilla';

import {
  formatLog, formatSchedule, logAdd, logReadAll, logUnread, parseLog, parseSchedule, ranSince,
  type ChimeEntry, type ChimeSchedule, type ChimeSleep,
} from '@hissypad/core/hours';

const LOG_KEY = 'chime.log';
const SCHEDULE_KEY = 'chime.schedule';

// Where the list is kept: the device's meta, as Hours' store has it.
export type ChimeLogMeta = {
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string | null): Promise<void>;
};

export type ChimeLogState = { entries: ChimeEntry[]; unread: number };
export const chimeLog = createStore<ChimeLogState>(() => ({ entries: [], unread: 0 }));

let meta: ChimeLogMeta | null = null;
let schedule: ChimeSchedule | null = null;
let sleepNow: () => ChimeSleep | null = () => null;

const show = (entries: ChimeEntry[]) => chimeLog.setState({ entries, unread: logUnread(entries) });
const keep = (entries: ChimeEntry[]) => {
  show(entries);
  void meta?.setMeta(LOG_KEY, formatLog(entries)).catch(() => undefined);
};
const keepSchedule = () => void meta?.setMeta(SCHEDULE_KEY, schedule ? formatSchedule(schedule) : null).catch(() => undefined);

// Reads what the device holds. What rang before this (a chime in the first moments of the
// app) is kept with it. `sleep` answers with the sleeping time as it is now, for a phone's
// hourly chimes.
export async function openChimeLog(device: ChimeLogMeta, sleep: () => ChimeSleep | null = () => null, now: number = Date.now()): Promise<void> {
  meta = device;
  sleepNow = sleep;
  const early = chimeLog.getState().entries;
  const [log, plan] = await Promise.all([device.getMeta(LOG_KEY).catch(() => null), device.getMeta(SCHEDULE_KEY).catch(() => null)]);
  schedule = parseSchedule(plan);
  show(logAdd(parseLog(log), early));
  settleChimeLog(now);
}

// A chime rang now (a browser's page, which rings for itself).
export function chimeLogged(entry: ChimeEntry | null): void {
  if (entry) keep(logAdd(chimeLog.getState().entries, [entry]));
}

// A phone: the chimes of the schedule it last made that have come due go in the list.
// Called when the app opens, when it comes to the front and before a new schedule is made.
export function settleChimeLog(now: number = Date.now()): void {
  if (!schedule) return;
  const ran = ranSince(schedule, now, sleepNow());
  schedule = { ...schedule, loggedUntil: Math.max(schedule.loggedUntil, now) };
  keepSchedule();
  if (ran.length > 0) keep(logAdd(chimeLog.getState().entries, ran));
}

// A phone made its schedule again: the one before is read back up to now, then this one
// stands. Null when the chimes were turned off.
export function chimeScheduled(next: Omit<ChimeSchedule, 'madeAt' | 'loggedUntil'> | null, now: number = Date.now()): void {
  settleChimeLog(now);
  schedule = next ? { ...next, madeAt: now, loggedUntil: now } : null;
  keepSchedule();
}

// The list was looked at.
export function readChimeLog(): void {
  const { entries, unread } = chimeLog.getState();
  if (unread > 0) keep(logReadAll(entries));
}

// Tests: nothing left from the one before.
export function resetChimeLog(): void {
  meta = null;
  schedule = null;
  sleepNow = () => null;
  chimeLog.setState({ entries: [], unread: 0 });
}
