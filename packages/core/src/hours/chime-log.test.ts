import { describe, expect, it } from 'vitest';
import {
  chimeRan, clockLabel, formatLog, formatSchedule, listRan, logAdd, logReadAll, logUnread, LOG_MAX, parseLog, parseSchedule, ranDayLabel, ranSince,
  type ChimeSchedule,
} from './chime-log';

const at = (hour: number, minute: number, day = 20) => new Date(2026, 10, day, hour, minute);

describe('the list of the chimes that rang', () => {
  it('keeps them in order of time, unread', () => {
    const log = logAdd([], [chimeRan(at(14, 55)), chimeRan(at(14, 30))]);
    expect(log.map((e) => new Date(e.at).getMinutes())).toEqual([30, 55]);
    expect(logUnread(log)).toBe(2);
    expect(log[0]!.title).toBe('Where is this hour going?');
  });

  it('reads the earlier hours by itself once a later hour has chimed', () => {
    let log = logAdd([], [chimeRan(at(14, 30)), chimeRan(at(14, 55))]);
    log = logAdd(log, [chimeRan(at(15, 30))]);
    expect(log.map((e) => e.read)).toEqual([true, true, false]);
    // A list on the hour is a chime of its hour like any other.
    log = logAdd(log, [listRan(at(16, 0), ['Write the proposal'])!]);
    expect(log.map((e) => e.read)).toEqual([true, true, true, false]);
    expect(log[3]).toMatchObject({ kind: 'list', title: '4pm: 1 item', body: '• Write the proposal' });
  });

  it('is all read once it is looked at, and a chime is listed once', () => {
    const one = logAdd([], [chimeRan(at(14, 30))]);
    const read = logReadAll(one);
    expect(logUnread(read)).toBe(0);
    const again = logAdd(read, [chimeRan(at(14, 30))]);
    expect(again).toHaveLength(1);
    expect(again[0]!.read).toBe(true);
  });

  it('drops the oldest past what it keeps', () => {
    const many = Array.from({ length: LOG_MAX + 10 }, (_, i) => chimeRan(new Date(2026, 10, 1, i, 30)));
    const log = logAdd([], many);
    expect(log).toHaveLength(LOG_MAX);
    expect(log[0]!.at).toBe(new Date(2026, 10, 1, 10, 30).getTime());
  });

  it('round-trips through the text the device holds, and takes anything else as empty', () => {
    const log = logAdd([], [chimeRan(at(14, 30)), listRan(at(15, 0), ['a', 'b'])!]);
    expect(parseLog(formatLog(log))).toEqual(log);
    expect(parseLog('not json')).toEqual([]);
    expect(parseLog('{"a":1}')).toEqual([]);
    expect(parseLog(null)).toEqual([]);
    expect(parseLog('[{"at":"x"},{"at":5,"kind":"chime","title":"t","body":""}]')).toHaveLength(1);
  });

  it('nothing to list for an hour with no line left', () => {
    expect(listRan(at(15, 0), [])).toBeNull();
  });
});

describe('a phone\'s schedule, read back', () => {
  const made = at(14, 25).getTime();
  const schedule = (part: Partial<ChimeSchedule>): ChimeSchedule => ({ madeAt: made, loggedUntil: made, hourly: [], daily: [], once: [], lists: [], ...part });
  const times = (s: ChimeSchedule, now: Date, sleep?: { on: boolean; from: number; to: number }) =>
    ranSince(s, now.getTime(), sleep).map((e) => `${new Date(e.at).getDate()} ${clockLabel(new Date(e.at))} ${e.kind}`);

  it('every hour at its minutes, after the moment it was made', () => {
    expect(times(schedule({ hourly: [0, 30] }), at(16, 10))).toEqual(['20 2:30pm chime', '20 3:00pm chime', '20 3:30pm chime', '20 4:00pm chime']);
  });

  it('leaves the sleeping time out of the hourly ones', () => {
    expect(times(schedule({ hourly: [30] }), at(17, 0), { on: true, from: 15, to: 16 })).toEqual(['20 2:30pm chime', '20 4:30pm chime']);
  });

  it('the daily ones on each day, the dated ones and the lists once', () => {
    const s = schedule({
      daily: [{ hour: 15, minute: 30 }, { hour: 9, minute: 30 }],
      once: [at(16, 30, 21).getTime()],
      lists: [{ at: at(16, 0).getTime(), title: '4pm: 1 item', body: '• Write' }],
    });
    expect(times(s, at(17, 0, 21))).toEqual(['20 3:30pm chime', '20 4:00pm list', '21 9:30am chime', '21 3:30pm chime', '21 4:30pm chime']);
  });

  it('nothing twice: only what came due after what is already listed', () => {
    const s = schedule({ hourly: [30], loggedUntil: at(15, 40).getTime() });
    expect(times(s, at(16, 40))).toEqual(['20 4:30pm chime']);
    expect(times(s, at(15, 40))).toEqual([]);
  });

  it('no further back than two days', () => {
    const ran = ranSince(schedule({ hourly: [30] }), at(14, 25, 27).getTime());
    expect(ran).toHaveLength(48);
  });

  it('round-trips through the text the device holds', () => {
    const s = schedule({ hourly: [30], daily: [{ hour: 9, minute: 0 }], once: [5], lists: [{ at: 6, title: 't', body: 'b' }] });
    expect(parseSchedule(formatSchedule(s))).toEqual(s);
    expect(parseSchedule('nope')).toBeNull();
    expect(parseSchedule(null)).toBeNull();
  });
});

describe('a chime\'s time in words', () => {
  it('says the clock and the day', () => {
    expect(clockLabel(at(0, 5))).toBe('12:05am');
    expect(clockLabel(at(12, 0))).toBe('12:00pm');
    expect(clockLabel(at(15, 30))).toBe('3:30pm');
    expect(ranDayLabel(at(15, 30), at(18, 0))).toBe('Today');
    expect(ranDayLabel(at(23, 30, 19), at(0, 10))).toBe('Yesterday');
    expect(ranDayLabel(at(9, 0, 17), at(9, 0))).toBe('Tue Nov 17');
  });
});
