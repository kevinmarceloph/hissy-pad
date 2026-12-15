import { afterEach, describe, expect, it } from 'vitest';
import { chimeRan, listRan } from '@hissypad/core/hours';

import { chimeLog, chimeLogged, chimeScheduled, openChimeLog, readChimeLog, resetChimeLog, settleChimeLog } from './chime-log';

const device = () => {
  const held = new Map<string, string>();
  return {
    held,
    getMeta: async (key: string) => held.get(key) ?? null,
    setMeta: async (key: string, value: string | null) => void (value === null ? held.delete(key) : held.set(key, value)),
  };
};
const at = (hour: number, minute: number) => new Date(2026, 10, 20, hour, minute);
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => resetChimeLog());

describe('the list of the chimes that rang, on a device', () => {
  it('a browser writes each chime as it rings, and the device keeps the list', async () => {
    const d = device();
    await openChimeLog(d);
    chimeLogged(chimeRan(at(14, 30)));
    chimeLogged(listRan(at(15, 0), ['Write the proposal']));
    chimeLogged(null);
    expect(chimeLog.getState().entries.map((e) => e.kind)).toEqual(['chime', 'list']);
    // The earlier hour's is read by itself: a later hour has rung.
    expect(chimeLog.getState().unread).toBe(1);
    await tick();

    resetChimeLog();
    expect(chimeLog.getState().entries).toEqual([]);
    await openChimeLog(d);
    expect(chimeLog.getState().entries).toHaveLength(2);
    expect(chimeLog.getState().unread).toBe(1);
    readChimeLog();
    expect(chimeLog.getState().unread).toBe(0);
  });

  it('a chime that rang before the device was read is kept with what it holds', async () => {
    const d = device();
    await openChimeLog(d);
    chimeLogged(chimeRan(at(14, 30)));
    await tick();
    resetChimeLog();
    chimeLogged(chimeRan(at(15, 30)));
    await openChimeLog(d);
    expect(chimeLog.getState().entries).toHaveLength(2);
  });

  it('a phone hands over its schedule, and what came due is listed when the app next runs', async () => {
    const d = device();
    await openChimeLog(d);
    const made = at(14, 25).getTime();
    chimeScheduled({ hourly: [30], daily: [], once: [], lists: [{ at: at(16, 0).getTime(), title: '4pm: 1 item', body: '• Write' }] }, made);
    expect(chimeLog.getState().entries).toEqual([]);
    settleChimeLog(at(15, 40).getTime());
    expect(chimeLog.getState().entries.map((e) => new Date(e.at).getHours())).toEqual([14, 15]);
    // Nothing twice, and the app closed in between: the schedule is the device's too.
    await tick();
    resetChimeLog();
    await openChimeLog(d, undefined, at(16, 40).getTime());
    expect(chimeLog.getState().entries.map((e) => `${new Date(e.at).getHours()} ${e.kind}`)).toEqual(['14 chime', '15 chime', '16 list', '16 chime']);
    // A new schedule reads the one before back first; with the chimes off there is none.
    chimeScheduled(null, at(17, 40).getTime());
    expect(chimeLog.getState().entries).toHaveLength(5);
    settleChimeLog(at(19, 40).getTime());
    expect(chimeLog.getState().entries).toHaveLength(5);
  });
});
