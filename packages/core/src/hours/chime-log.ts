// The chimes that rang, kept on the device so they can be read in the app (Kevin,
// 2026-12-15: "an internal notification list so I can see what chimes ran when"). A chime
// is the device's, so the list is too: it is in the device's meta and never syncs.
//
// One that rang is unread until the list is looked at, or until a chime of a later hour
// has rung too: by then the hour it asked about is over (Kevin: "auto-mark as read if the
// next hour's chimes have already run too"). So only the latest hour's can be unread.
import { agendaNote, asleep, chimeTitle, type ChimeSleep } from './chime';

// 'chime' asks where the hour is going; 'list' is the hour's items on the hour.
export type ChimeKind = 'chime' | 'list';
export type ChimeEntry = { at: number; kind: ChimeKind; title: string; body: string; read: boolean };

// How many are kept: a week of one an hour, and some.
export const LOG_MAX = 200;

const hourOf = (at: number) => {
  const d = new Date(at);
  d.setMinutes(0, 0, 0);
  return d.getTime();
};

const isEntry = (e: unknown): e is ChimeEntry => {
  const x = e as Partial<ChimeEntry> | null;
  return !!x && typeof x.at === 'number' && Number.isFinite(x.at) && (x.kind === 'chime' || x.kind === 'list') && typeof x.title === 'string' && typeof x.body === 'string';
};

// In order of time, each moment and kind once (the later one handed in wins nothing: what
// is already there keeps its read mark), the oldest dropped past LOG_MAX, and everything
// before the latest hour read.
function settle(entries: readonly ChimeEntry[]): ChimeEntry[] {
  const seen = new Set<string>();
  const list: ChimeEntry[] = [];
  for (const e of entries) {
    const key = `${e.at}:${e.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ at: e.at, kind: e.kind, title: e.title, body: e.body, read: e.read === true });
  }
  list.sort((a, b) => a.at - b.at);
  const kept = list.slice(-LOG_MAX);
  const latest = kept.length > 0 ? hourOf(kept[kept.length - 1]!.at) : 0;
  return kept.map((e) => (!e.read && hourOf(e.at) < latest ? { ...e, read: true } : e));
}

export function logAdd(log: readonly ChimeEntry[], ran: readonly ChimeEntry[]): ChimeEntry[] {
  return ran.length === 0 ? [...log] : settle([...log, ...ran]);
}

export function logReadAll(log: readonly ChimeEntry[]): ChimeEntry[] {
  return log.map((e) => (e.read ? e : { ...e, read: true }));
}

export function logUnread(log: readonly ChimeEntry[]): number {
  return log.reduce((n, e) => n + (e.read ? 0 : 1), 0);
}

// The device's meta holds text.
export function formatLog(log: readonly ChimeEntry[]): string {
  return JSON.stringify(log);
}
export function parseLog(value: string | null | undefined): ChimeEntry[] {
  if (!value) return [];
  try {
    const raw: unknown = JSON.parse(value);
    return Array.isArray(raw) ? settle(raw.filter(isEntry)) : [];
  } catch {
    return [];
  }
}

export const chimeRan = (at: Date): ChimeEntry => ({ at: at.getTime(), kind: 'chime', title: chimeTitle(at.getMinutes()), body: '', read: false });
export function listRan(at: Date, lines: readonly string[]): ChimeEntry | null {
  const note = agendaNote(at.getHours(), lines);
  return note ? { at: at.getTime(), kind: 'list', title: note.title, body: note.body, read: false } : null;
}

// ---- a phone's schedule, read back -----------------------------------------------------------
// A phone's chimes are rung by the operating system with the app closed, so nothing can
// write the list when one rings. The app keeps what it last scheduled instead, and when it
// next runs it works out which of those have come due since. So a phone's list is what was
// scheduled to ring: a chime the phone kept quiet (a Focus, notifications turned off in its
// settings) is listed all the same.
export type ChimeSchedule = {
  // When it was made, and the moment up to which its chimes are already in the list.
  madeAt: number;
  loggedUntil: number;
  // Every hour at these minutes (an iPhone with no sleeping time and no hour filled).
  hourly: number[];
  daily: { hour: number; minute: number }[];
  once: number[];
  lists: { at: number; title: string; body: string }[];
};

// No further back than this: a phone left alone for a week does not fill the list with it.
export const RAN_BACK_MS = 48 * 3_600_000;

// The chimes of `schedule` that came due after `loggedUntil`, up to `now`.
export function ranSince(schedule: ChimeSchedule, now: number, sleep?: ChimeSleep | null): ChimeEntry[] {
  const from = Math.max(schedule.loggedUntil, schedule.madeAt, now - RAN_BACK_MS);
  if (!(now > from)) return [];
  const due = (at: number) => at > from && at <= now;
  const out: ChimeEntry[] = [];
  const first = new Date(from);
  first.setMinutes(0, 0, 0);
  for (let t = first.getTime(); t <= now; t += 3_600_000) {
    const hour = new Date(t);
    for (const minute of schedule.hourly) {
      const at = new Date(t);
      at.setMinutes(minute);
      if (due(at.getTime()) && !asleep(hour.getHours(), sleep)) out.push(chimeRan(at));
    }
    for (const time of schedule.daily) {
      if (time.hour !== hour.getHours()) continue;
      const at = new Date(t);
      at.setMinutes(time.minute);
      if (due(at.getTime())) out.push(chimeRan(at));
    }
  }
  for (const at of schedule.once) if (due(at)) out.push(chimeRan(new Date(at)));
  for (const l of schedule.lists) if (due(l.at)) out.push({ at: l.at, kind: 'list', title: l.title, body: l.body, read: false });
  return out.sort((a, b) => a.at - b.at);
}

const clockTime = (t: unknown): t is { hour: number; minute: number } => {
  const x = t as { hour?: unknown; minute?: unknown } | null;
  return !!x && Number.isInteger(x.hour) && Number.isInteger(x.minute);
};

export function formatSchedule(schedule: ChimeSchedule): string {
  return JSON.stringify(schedule);
}
export function parseSchedule(value: string | null | undefined): ChimeSchedule | null {
  if (!value) return null;
  try {
    const s = JSON.parse(value) as Partial<ChimeSchedule> | null;
    if (!s || typeof s.madeAt !== 'number' || typeof s.loggedUntil !== 'number') return null;
    return {
      madeAt: s.madeAt,
      loggedUntil: s.loggedUntil,
      hourly: Array.isArray(s.hourly) ? s.hourly.filter((m) => Number.isInteger(m)) : [],
      daily: Array.isArray(s.daily) ? s.daily.filter(clockTime) : [],
      once: Array.isArray(s.once) ? s.once.filter((n) => typeof n === 'number') : [],
      lists: Array.isArray(s.lists) ? s.lists.filter((l) => !!l && typeof l.at === 'number' && typeof l.title === 'string' && typeof l.body === 'string') : [],
    };
  } catch {
    return null;
  }
}

// ---- in words ------------------------------------------------------------------------------
// "3:30pm", and the day beside it: Today, Yesterday, or the date.
export function clockLabel(at: Date): string {
  const h = at.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(at.getMinutes()).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function ranDayLabel(at: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const back = Math.round((day(now) - day(at)) / 86_400_000);
  if (back === 0) return 'Today';
  if (back === 1) return 'Yesterday';
  return `${DAYS[at.getDay()]} ${MONTHS[at.getMonth()]} ${at.getDate()}`;
}
