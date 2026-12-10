// Chimes: the minutes past every hour when Oras-oras asks where the hour is going. The list
// is a setting of the device (a phone schedules notifications, a browser rings while the page
// is open), so it lives in the meta table and never syncs. An empty list is "off".
import { dayKey, hourLabel, type DayKey } from './day';

// The minutes the screen offers. The setting itself takes any minute from 0 to 59.
export const CHIME_CHOICES: readonly number[] = Array.from({ length: 12 }, (_, i) => i * 5);

// What turning chimes on came to. 'denied': the device will not show notifications, so
// nothing was scheduled. 'sound': a browser that rings but cannot show a notification.
export type ChimeOutcome = 'on' | 'off' | 'denied' | 'sound';

// Whole minutes from 0 to 59, each once, in order. Anything else is dropped.
export function cleanChimes(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const minutes = raw.filter((m): m is number => Number.isInteger(m) && m >= 0 && m <= 59);
  return [...new Set(minutes)].sort((a, b) => a - b);
}

// The meta table holds text: "30,55", or "" for off.
export function formatChimes(minutes: readonly number[]): string {
  return cleanChimes([...minutes]).join(',');
}

export function parseChimes(value: string | null | undefined): number[] {
  if (!value) return [];
  return cleanChimes(
    value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => /^\d{1,2}$/.test(part))
      .map(Number),
  );
}

export function toggleChime(minutes: readonly number[], minute: number): number[] {
  return minutes.includes(minute) ? minutes.filter((m) => m !== minute) : cleanChimes([...minutes, minute]);
}

export function minuteLabel(minute: number): string {
  return `:${String(minute).padStart(2, '0')}`;
}

// The setting in a sentence: the heading over the chooser.
export function chimesSpoken(minutes: readonly number[]): string {
  if (minutes.length === 0) return 'Chimes are off';
  const labels = minutes.map(minuteLabel);
  const last = labels.pop();
  return `Chimes at ${labels.length ? `${labels.join(', ')} and ${last}` : last}`;
}

// Sleeping time (Kevin, 2026-12-10): hours of the clock in which nothing chimes, from the
// start of `from` to the start of `to`, most often across midnight (11pm to 7am). Whole
// hours, like the day start. Off keeps its hours, so turning it back on finds them.
export type ChimeSleep = { on: boolean; from: number; to: number };
export const SLEEP_DEFAULT: ChimeSleep = { on: false, from: 23, to: 7 };

const clockHour = (h: unknown): h is number => Number.isInteger(h) && (h as number) >= 0 && (h as number) <= 23;

// Anything that is not two different hours of the clock is the default, off.
export function cleanSleep(raw: unknown): ChimeSleep {
  const s = raw as Partial<ChimeSleep> | null | undefined;
  if (!s || !clockHour(s.from) || !clockHour(s.to) || s.from === s.to) return { ...SLEEP_DEFAULT };
  return { on: s.on === true, from: s.from, to: s.to };
}

// The settings row holds text: "23-7" while it is on, "23-7 off" while it is not.
export function formatSleep(sleep: ChimeSleep): string {
  const s = cleanSleep(sleep);
  return `${s.from}-${s.to}${s.on ? '' : ' off'}`;
}

export function parseSleep(value: string | null | undefined): ChimeSleep {
  const m = /^(\d{1,2})-(\d{1,2})( off)?$/.exec((value ?? '').trim());
  if (!m) return { ...SLEEP_DEFAULT };
  return cleanSleep({ on: !m[3], from: Number(m[1]), to: Number(m[2]) });
}

// Whether a chime in this hour of the clock is kept quiet.
export function asleep(hour: number, sleep: ChimeSleep | null | undefined): boolean {
  if (!sleep?.on || sleep.from === sleep.to) return false;
  return sleep.from < sleep.to ? hour >= sleep.from && hour < sleep.to : hour >= sleep.from || hour < sleep.to;
}

// The hour after or before, around the clock, never landing on `other`: the two ends of a
// sleeping time are never the same hour.
export function stepSleepHour(hour: number, by: 1 | -1, other: number): number {
  const next = (hour + by + 24) % 24;
  return next === other ? (next + by + 24) % 24 : next;
}

// The setting in a sentence: the heading over its controls.
export function sleepSpoken(sleep: ChimeSleep): string {
  return sleep.on ? `Sleeping time is ${hourLabel(sleep.from)} to ${hourLabel(sleep.to)}` : 'Sleeping time is off';
}

// Every chime of a day by the clock, from the hour the sleeping time ends: what a phone
// has to schedule one by one when some hours are quiet.
export function chimeTimes(minutes: readonly number[], sleep: ChimeSleep | null | undefined): { hour: number; minute: number }[] {
  const chosen = cleanChimes([...minutes]);
  const first = sleep?.on ? sleep.to : 0;
  const times: { hour: number; minute: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const hour = (first + i) % 24;
    if (asleep(hour, sleep)) continue;
    for (const minute of chosen) times.push({ hour, minute });
  }
  return times;
}

// The first chime strictly after `now` that is not in the sleeping time, or null when
// chimes are off.
export function nextChime(now: Date, minutes: readonly number[], sleep?: ChimeSleep | null): Date | null {
  const chosen = cleanChimes([...minutes]);
  for (let ahead = 0; ahead <= 24; ahead++) {
    for (const minute of chosen) {
      const at = new Date(now);
      at.setHours(now.getHours() + ahead, minute, 0, 0);
      if (at.getTime() > now.getTime() && !asleep(at.getHours(), sleep)) return at;
    }
  }
  return null;
}

// Three parts of an hour, each with its own words (Kevin, 2026-11-27): the start (:00 to :10)
// looks ahead at the hour just begun, the middle (:15 to :40) asks about the one going
// on, the end (:45 to :55) asks how it went before it is over. A minute between (:12, :43)
// goes with the part before it.
export type ChimePart = 'start' | 'middle' | 'end';
export function chimePart(minute: number): ChimePart {
  return minute < 15 ? 'start' : minute < 45 ? 'middle' : 'end';
}

const CHIME_TITLES: Record<ChimePart, string> = {
  start: 'Where do you want this hour to go?',
  middle: 'Where is this hour going?',
  end: 'This hour is nearly up. How did it go?',
};
export function chimeTitle(minute: number): string {
  return CHIME_TITLES[chimePart(minute)];
}

// The slot a reply to a chime belongs to: every chime is about the hour it rings in (until
// 2026-11-27 one on the hour was about the hour before). `minute` is the chime's own minute,
// kept so a reply can still be told apart by it.
export function chimeSlot(fired: Date, _minute: number): { day: DayKey; hour: number } {
  return { day: dayKey(fired), hour: fired.getHours() };
}

// The chimes to take off the screen so that only the latest is left (Kevin, 2026-12-09:
// they piled up). `shown` is every chime the phone is still showing, in any order; `date`
// is in whatever unit the platform gives, the same for all.
export function staleChimes(shown: readonly { id: string; date: number }[]): string[] {
  if (shown.length < 2) return [];
  const latest = shown.reduce((a, b) => (b.date > a.date ? b : a));
  return shown.filter((n) => n !== latest).map((n) => n.id);
}

type ChimerDeps = {
  now(): Date;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
  fire(at: Date): void;
};

// How late a chime may still ring. A page in the background gets its timers about once a
// minute, and a laptop that slept through a chime should not ring for it on waking.
const LATE_MS = 90_000;
// Never sleep longer than this in one go, so a changed clock or a wake is noticed.
const CHECK_MS = 30_000;

// Rings at the chosen minutes for as long as something keeps it alive: the browser's stand-in
// for a schedule the operating system would hold. Pure: the clock and the timer are handed in.
export function createChimer(deps: ChimerDeps) {
  let minutes: number[] = [];
  let sleep: ChimeSleep | null = null;
  let target: Date | null = null;
  let timer: unknown = null;

  const wait = () => {
    if (!target) return;
    const ms = Math.max(0, Math.min(target.getTime() - deps.now().getTime(), CHECK_MS));
    timer = deps.setTimer(check, ms);
  };
  const check = () => {
    timer = null;
    if (!target) return;
    const now = deps.now();
    if (now.getTime() < target.getTime()) return wait();
    if (now.getTime() - target.getTime() <= LATE_MS) deps.fire(target);
    arm();
  };
  const arm = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    target = nextChime(deps.now(), minutes, sleep);
    wait();
  };

  return {
    set(next: readonly number[], quiet?: ChimeSleep | null) {
      minutes = cleanChimes([...next]);
      sleep = quiet ? cleanSleep(quiet) : null;
      arm();
    },
    stop() {
      minutes = [];
      arm();
    },
  };
}
