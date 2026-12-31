import { describe, expect, it } from 'vitest';
import {
  chimePart,
  chimeSlot,
  staleChimes,
  chimesSpoken,
  chimeTitle,
  cleanChimes,
  createChimer,
  chimeHourKey,
  chimePlan,
  filledAhead,
  agendaNote,
  hoursAhead,
  AGENDA_WIDTH,
  NO_HOURS,
  formatChimes,
  nextChime,
  parseChimes,
  toggleChime,
  asleep,
  chimeTimes,
  cleanSleep,
  formatSleep,
  parseSleep,
  sleepSpoken,
  filledSpoken,
  formatFilledQuiet,
  parseFilledQuiet,
  stepSleepHour,
} from './chime';

const at = (hour: number, minute: number, second = 0) => new Date(2026, 10, 20, hour, minute, second);

describe('chime minutes', () => {
  it('keeps whole minutes from 0 to 59, each once, in order', () => {
    expect(cleanChimes([55, 30, 30, 60, -1, 2.5, '7', 0])).toEqual([0, 30, 55]);
    expect(cleanChimes('30,55')).toEqual([]);
  });

  it('round-trips through the text the meta table holds', () => {
    expect(formatChimes([55, 30])).toBe('30,55');
    expect(parseChimes('30,55')).toEqual([30, 55]);
    expect(parseChimes(' 5, x, 99, 05 ')).toEqual([5]);
    expect(parseChimes('')).toEqual([]);
    expect(parseChimes(null)).toEqual([]);
  });

  it('toggles a minute on and off', () => {
    expect(toggleChime([30], 55)).toEqual([30, 55]);
    expect(toggleChime([30, 55], 30)).toEqual([55]);
  });

  it('says the setting in a sentence', () => {
    expect(chimesSpoken([])).toBe('Chimes are off');
    expect(chimesSpoken([0])).toBe('Chimes at :00');
    expect(chimesSpoken([0, 30, 55])).toBe('Chimes at :00, :30 and :55');
  });
});

describe('the next chime', () => {
  it('is the first chosen minute strictly after now', () => {
    expect(nextChime(at(14, 25), [30, 55])).toEqual(at(14, 30));
    expect(nextChime(at(14, 30), [30, 55])).toEqual(at(14, 55));
    expect(nextChime(at(14, 55, 1), [30, 55])).toEqual(at(15, 30));
    expect(nextChime(at(14, 0), [0])).toEqual(at(15, 0));
  });

  it('crosses midnight and is null when chimes are off', () => {
    expect(nextChime(at(23, 58), [30])).toEqual(new Date(2026, 10, 21, 0, 30));
    expect(nextChime(at(14, 25), [])).toBeNull();
  });
});

describe('what a chime asks about', () => {
  it(':00 to :10: the hour just begun, looking ahead', () => {
    for (const m of [0, 5, 10]) expect(chimeTitle(m)).toBe('Where do you want this hour to go?');
    expect(chimeSlot(at(15, 0, 4), 0)).toEqual({ day: '2026-11-20', hour: 15 });
    expect(chimeSlot(at(0, 10, 4), 10)).toEqual({ day: '2026-11-20', hour: 0 });
  });

  it(':15 to :40: the hour going on', () => {
    for (const m of [15, 30, 40]) expect(chimeTitle(m)).toBe('Where is this hour going?');
    expect(chimeSlot(at(14, 30, 4), 30)).toEqual({ day: '2026-11-20', hour: 14 });
  });

  it(':45 to :55: the hour about to end', () => {
    for (const m of [45, 50, 55]) expect(chimeTitle(m)).toBe('This hour is nearly up. How did it go?');
    expect(chimeSlot(at(14, 55, 4), 55)).toEqual({ day: '2026-11-20', hour: 14 });
  });

  it('a minute between the parts goes with the one before it', () => {
    expect(chimePart(12)).toBe('start');
    expect(chimePart(43)).toBe('middle');
    expect(chimePart(59)).toBe('end');
  });
});

// A clock and a timer the test moves by hand.
function bench(start: Date, filled: Set<string> = new Set(), lines: Record<string, string[]> = {}) {
  let now = start.getTime();
  let timer: { run: () => void; due: number } | null = null;
  const fired: string[] = [];
  const chimer = createChimer({
    now: () => new Date(now),
    setTimer: (run, ms) => (timer = { run, due: now + ms }),
    clearTimer: () => (timer = null),
    hours: { filled: () => filled, open: () => new Set(Object.keys(lines)), lines: (key) => lines[key] ?? [] },
    agenda: (target, items) => fired.push(`${target.getHours()}:00 ${items.join('|')}`),
    fire: (target) => fired.push(`${target.getHours()}:${String(target.getMinutes()).padStart(2, '0')}`),
  });
  // Runs every timer that comes due on the way to `to`, as a foreground page would.
  const runUntil = (to: Date) => {
    while (timer && timer.due <= to.getTime()) {
      const { run, due } = timer;
      timer = null;
      now = due;
      run();
    }
    now = to.getTime();
  };
  // Jumps the clock with no timers in between (a sleeping laptop), then runs the late one.
  const sleepUntil = (to: Date) => {
    now = to.getTime();
    const late = timer;
    timer = null;
    late?.run();
  };
  return { chimer, fired, runUntil, sleepUntil, armed: () => timer !== null };
}

describe('the chimer', () => {
  it('does not ring in an hour that has contents, asked when the chime is due', () => {
    const filled = new Set<string>([chimeHourKey(at(15, 0))]);
    const { chimer, fired, runUntil } = bench(at(14, 25), filled);
    chimer.set([30, 55]);
    runUntil(at(16, 40));
    expect(fired).toEqual(['14:30', '14:55', '16:30']);
    // A line put in the hour after its first chime quiets the rest of it.
    filled.add(chimeHourKey(at(16, 0)));
    runUntil(at(17, 40));
    expect(fired).toEqual(['14:30', '14:55', '16:30', '17:30']);
  });

  it('rings at each chosen minute, hour after hour', () => {
    const { chimer, fired, runUntil } = bench(at(14, 25));
    chimer.set([30, 55]);
    runUntil(at(16, 0));
    expect(fired).toEqual(['14:30', '14:55', '15:30', '15:55']);
  });

  it('follows a change and stops when the list is empty', () => {
    const { chimer, fired, runUntil, armed } = bench(at(14, 25));
    chimer.set([30]);
    chimer.set([45]);
    runUntil(at(14, 50));
    expect(fired).toEqual(['14:45']);
    chimer.set([]);
    expect(armed()).toBe(false);
    runUntil(at(16, 0));
    expect(fired).toEqual(['14:45']);
  });

  it('rings a little late, but not for a chime it slept through', () => {
    const late = bench(at(14, 29, 50));
    late.chimer.set([30]);
    late.sleepUntil(at(14, 31));
    expect(late.fired).toEqual(['14:30']);

    const asleep = bench(at(14, 29, 50));
    asleep.chimer.set([30]);
    asleep.sleepUntil(at(14, 40));
    expect(asleep.fired).toEqual([]);
    // It is armed again for the next one.
    asleep.runUntil(at(15, 31));
    expect(asleep.fired).toEqual(['15:30']);
  });
});

describe('staleChimes', () => {
  it('names every chime shown but the latest', () => {
    expect(staleChimes([])).toEqual([]);
    expect(staleChimes([{ id: 'a', date: 5 }])).toEqual([]);
    expect(staleChimes([{ id: 'a', date: 5 }, { id: 'c', date: 9 }, { id: 'b', date: 7 }])).toEqual(['a', 'b']);
  });
});

describe('sleeping time', () => {
  const night = { on: true, from: 23, to: 7 };

  it('is read from and written to text, and off keeps its hours', () => {
    expect(parseSleep('23-7')).toEqual(night);
    expect(parseSleep('22-6 off')).toEqual({ on: false, from: 22, to: 6 });
    expect(formatSleep(night)).toBe('23-7');
    expect(formatSleep({ on: false, from: 22, to: 6 })).toBe('22-6 off');
    for (const bad of [null, '', '7-7', '24-3', 'x']) expect(parseSleep(bad)).toEqual({ on: false, from: 23, to: 7 });
    expect(cleanSleep({ on: true, from: 5, to: 5 })).toEqual({ on: false, from: 23, to: 7 });
  });

  it('covers the hours from its start to its end, across midnight or not', () => {
    expect([22, 23, 0, 6, 7].map((h) => asleep(h, night))).toEqual([false, true, true, true, false]);
    expect([12, 13, 14, 15].map((h) => asleep(h, { on: true, from: 13, to: 15 }))).toEqual([false, true, true, false]);
    expect(asleep(2, { ...night, on: false })).toBe(false);
    expect(asleep(2, null)).toBe(false);
  });

  it('says itself and steps an end around the clock, never onto the other end', () => {
    expect(sleepSpoken(night)).toBe('Sleeping time is 11pm to 7am');
    expect(sleepSpoken({ ...night, on: false })).toBe('Sleeping time is off');
    expect(stepSleepHour(23, 1, 7)).toBe(0);
    expect(stepSleepHour(0, -1, 7)).toBe(23);
    expect(stepSleepHour(6, 1, 7)).toBe(8);
    expect(stepSleepHour(8, -1, 7)).toBe(6);
  });

  it('the next chime skips the sleeping hours', () => {
    expect(nextChime(at(22, 40), [30], night)).toEqual(new Date(2026, 10, 21, 7, 30));
    expect(nextChime(at(22, 10), [30], night)).toEqual(at(22, 30));
    expect(nextChime(at(6, 59), [0, 30], night)).toEqual(at(7, 0));
    expect(nextChime(at(22, 40), [30], { ...night, on: false })).toEqual(at(23, 30));
    // All but one hour asleep: the one chime of the day is found from anywhere in it.
    expect(nextChime(at(7, 31), [30], { on: true, from: 8, to: 7 })).toEqual(new Date(2026, 10, 21, 7, 30));
  });

  it("lists a day's chimes from the hour the sleeping time ends", () => {
    const times = chimeTimes([30, 0], night);
    expect(times).toHaveLength(32);
    expect(times[0]).toEqual({ hour: 7, minute: 0 });
    expect(times.at(-1)).toEqual({ hour: 22, minute: 30 });
    expect(chimeTimes([15], null)).toHaveLength(24);
  });

  it('the chimer stays quiet through the night', () => {
    let now = at(22, 20).getTime();
    let timer: { run: () => void; due: number } | null = null;
    const fired: number[] = [];
    const chimer = createChimer({
      now: () => new Date(now),
      setTimer: (run, ms) => (timer = { run, due: now + ms }),
      clearTimer: () => (timer = null),
      fire: (target) => fired.push(target.getHours()),
    });
    chimer.set([30], night);
    const end = new Date(2026, 10, 21, 8, 45).getTime();
    while (timer && (timer as { due: number }).due <= end) {
      const { run, due } = timer as { run: () => void; due: number };
      timer = null;
      now = due;
      run();
    }
    expect(fired).toEqual([22, 7, 8]);
  });
});

describe('the list of an hour\'s items', () => {
  it('rings on the hour in a filled hour, in place of its chimes, with the lines left to do', () => {
    const three = chimeHourKey(at(15, 0));
    const four = chimeHourKey(at(16, 0));
    const lines: Record<string, string[]> = { [three]: ['Write the proposal', 'Call the bank'] };
    // 4pm has a line, but it is done: nothing to list, and still no chime.
    const { chimer, fired, runUntil } = bench(at(14, 25), new Set([three, four]), lines);
    chimer.set([30]);
    runUntil(at(17, 40));
    expect(fired).toEqual(['14:30', '15:00 Write the proposal|Call the bank', '17:30']);
  });

  it('does not ring with the chimes off, nor in the sleeping time', () => {
    const three = chimeHourKey(at(15, 0));
    const off = bench(at(14, 25), new Set([three]), { [three]: ['Write the proposal'] });
    off.chimer.set([]);
    off.runUntil(at(16, 0));
    expect(off.fired).toEqual([]);
    const asleepThen = bench(at(14, 25), new Set([three]), { [three]: ['Write the proposal'] });
    asleepThen.chimer.set([30], { on: true, from: 15, to: 16 });
    asleepThen.runUntil(at(16, 10));
    expect(asleepThen.fired).toEqual(['14:30']);
  });

  it('a chime on the hour still rings in an empty hour, once', () => {
    const { chimer, fired, runUntil } = bench(at(14, 25));
    chimer.set([0]);
    runUntil(at(16, 10));
    expect(fired).toEqual(['15:00', '16:00']);
  });

  it('says the hour, the count and the first few items', () => {
    expect(agendaNote(15, [])).toBeNull();
    expect(agendaNote(15, ['Write the proposal'])).toEqual({ title: '3pm: 1 item', body: '\u2022 Write the proposal' });
    const many = agendaNote(9, ['one', 'two', 'three', 'four', 'five', 'six', 'seven'])!;
    expect(many.title).toBe('9am: 7 items');
    expect(many.body.split('\n')).toEqual(['\u2022 one', '\u2022 two', '\u2022 three', '\u2022 four', '\u2022 five', 'and 2 more']);
    const long = agendaNote(9, ['x'.repeat(200)])!;
    expect(long.body.length).toBe(AGENDA_WIDTH + 2);
    expect(long.body.endsWith('\u2026')).toBe(true);
  });

  it('is in a phone\'s plan for each hour ahead with a line left to do', () => {
    const d = (n: number, h: number) => new Date(2026, 10, 20 + n, h, 0);
    const keys = [d(0, 9), d(0, 16), d(1, 8), d(1, 23), d(30, 8)].map(chimeHourKey);
    const filled = new Set(keys);
    const plan = chimePlan(at(14, 25), [30], { on: true, from: 23, to: 7 }, filled, null, filled);
    expect(plan.agenda).toEqual([d(0, 16), d(1, 8)]);
    // None with the chimes off.
    expect(chimePlan(at(14, 25), [], null, filled, null, filled).agenda).toEqual([]);
    // Within what the device holds, the dated ones soonest first, lists and chimes alike.
    const tight = chimePlan(at(14, 25), [30], null, filled, 22 + 3, filled);
    expect(tight.daily).toHaveLength(22);
    expect(tight.agenda).toEqual([d(0, 16), d(1, 8)]);
    expect(tight.once).toEqual([new Date(2026, 10, 21, 16, 30)]);
  });

  it('says what a phone\'s schedule rests on: the filled hours ahead and the lists\' words', () => {
    const three = chimeHourKey(at(15, 0));
    const src = (words: string[]) => ({ filled: () => new Set([three]), open: () => new Set([three]), lines: () => words });
    expect(hoursAhead(at(14, 25), src(['a']))).not.toBe(hoursAhead(at(14, 25), src(['b'])));
    expect(hoursAhead(at(14, 25), src(['a']))).toBe(hoursAhead(at(14, 25), src(['a'])));
    expect(hoursAhead(at(14, 25), NO_HOURS)).toBe('');
  });
});

describe('a phone\'s schedule around the filled hours', () => {
  const key = (d: Date) => chimeHourKey(d);
  const day = (n: number, h: number, m = 0) => new Date(2026, 10, 20 + n, h, m);

  it('is every time of the day, each daily, when no hour is filled', () => {
    const plan = chimePlan(at(14, 25), [30], null, new Set());
    expect(plan.once).toEqual([]);
    expect(plan.daily).toHaveLength(24);
    expect(plan.daily[0]).toEqual({ hour: 14, minute: 30 });
  });

  it('leaves a filled hour out of the daily ones and dates its rings on the days after', () => {
    const plan = chimePlan(at(14, 25), [30], null, new Set([key(day(0, 16))]));
    expect(plan.daily).toHaveLength(23);
    expect(plan.daily.some((t) => t.hour === 16)).toBe(false);
    expect(plan.once).toEqual([day(1, 16, 30), day(2, 16, 30), day(3, 16, 30)]);
  });

  it('reads the hour of the next ring: an hour already past today is tomorrow\'s', () => {
    // 9am today has a line, but its chime has rung: tomorrow's 9am is the one that counts.
    expect(chimePlan(at(14, 25), [30], null, new Set([key(day(0, 9))])).daily).toHaveLength(24);
    const plan = chimePlan(at(14, 25), [30], null, new Set([key(day(1, 9))]));
    expect(plan.daily.some((t) => t.hour === 9)).toBe(false);
    expect(plan.once).toEqual([day(2, 9, 30), day(3, 9, 30), day(4, 9, 30)]);
  });

  it('leaves out a dated ring in an hour filled by then, and the sleeping time', () => {
    const sleep = { on: true, from: 23, to: 7 };
    const plan = chimePlan(at(14, 25), [0], sleep, new Set([key(day(0, 16)), key(day(2, 16))]));
    expect(plan.daily).toHaveLength(15);
    expect(plan.daily[0]).toEqual({ hour: 7, minute: 0 });
    expect(plan.once).toEqual([day(1, 16), day(3, 16)]);
  });

  it('keeps to what the device holds, daily ones first', () => {
    const filled = new Set([key(day(0, 16)), key(day(0, 17))]);
    const plan = chimePlan(at(14, 25), [0, 20, 40], null, filled, 64);
    expect(plan.daily).toHaveLength(64);
    expect(plan.once).toEqual([]);
    const two = chimePlan(at(14, 25), [0, 30], null, filled, 64);
    expect(two.daily).toHaveLength(44);
    expect(two.once).toHaveLength(12);
  });

  it('says the filled hours ahead as one text, and nothing of the ones behind', () => {
    const filled = new Set([key(day(0, 9)), key(day(0, 16)), key(day(1, 8)), key(day(30, 8))]);
    expect(filledAhead(at(14, 25), filled)).toBe(`${key(day(0, 16))},${key(day(1, 8))}`);
    expect(filledAhead(at(14, 25), new Set())).toBe('');
  });
});

// "No chimes when assigned" is a toggle (Kevin, 2026-12-26).
describe('whether an hour with contents is left out', () => {
  it('is on unless the row says ring', () => {
    expect(parseFilledQuiet(null)).toBe(true);
    expect(parseFilledQuiet('')).toBe(true);
    expect(parseFilledQuiet('something else')).toBe(true);
    expect(parseFilledQuiet(formatFilledQuiet(true))).toBe(true);
    expect(parseFilledQuiet(formatFilledQuiet(false))).toBe(false);
  });

  it('is said in a sentence', () => {
    expect(filledSpoken(true)).toBe('Hours with items do not chime');
    expect(filledSpoken(false)).toBe('Hours with items chime too');
  });
});
