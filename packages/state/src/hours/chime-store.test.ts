import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest';
import { SAMPLE_FLAGS } from '@hissypad/core/hours';
import type { ChimeOutcome } from '@hissypad/core/hours';

import { createChimeStore } from './chime-store';

function setup(answer: (minutes: number[]) => ChimeOutcome = (m) => (m.length ? 'on' : 'off')) {
  const applied: number[][] = [];
  const saved: number[][] = [];
  const chimes = createChimeStore({
    apply: async (minutes) => {
      applied.push(minutes);
      return answer(minutes);
    },
    resume: (minutes) => (minutes.length ? 'on' : 'off'),
    save: async (minutes) => {
      saved.push(minutes);
    },
  });
  return { chimes, applied, saved };
}

describe('chime store', () => {
  it('adopts the saved minutes without applying or saving', () => {
    const { chimes, applied, saved } = setup();
    chimes.getState().adopt([55, 30]);
    expect(chimes.getState()).toMatchObject({ minutes: [30, 55], outcome: 'on' });
    expect(applied).toEqual([]);
    expect(saved).toEqual([]);
  });

  it('applies a change, then saves it', async () => {
    const { chimes, applied, saved } = setup();
    await chimes.getState().set([55, 30, 30]);
    expect(chimes.getState()).toMatchObject({ minutes: [30, 55], outcome: 'on' });
    expect(applied).toEqual([[30, 55]]);
    expect(saved).toEqual([[30, 55]]);

    await chimes.getState().set([]);
    expect(chimes.getState()).toMatchObject({ minutes: [], outcome: 'off' });
    expect(saved).toEqual([[30, 55], []]);
  });

  it('takes the change back when the device says no', async () => {
    const { chimes, saved } = setup(() => 'denied');
    await chimes.getState().set([30]);
    expect(chimes.getState()).toMatchObject({ minutes: [], outcome: 'denied' });
    expect(saved).toEqual([]);
  });

  it('applies quick changes one after another, and the last one stands', async () => {
    const { chimes, applied, saved } = setup();
    const first = chimes.getState().set([30]);
    const second = chimes.getState().set([30, 55]);
    expect(chimes.getState().minutes).toEqual([30, 55]);
    await Promise.all([first, second]);
    expect(applied).toEqual([[30], [30, 55]]);
    expect(saved.at(-1)).toEqual([30, 55]);
    expect(chimes.getState().minutes).toEqual([30, 55]);
  });
});

describe('sleeping time', () => {
  const night = { on: true, from: 23, to: 7 };
  function sleepy(answer: ChimeOutcome = 'on') {
    const applied: unknown[] = [];
    const saved: unknown[] = [];
    const chimes = createChimeStore({
      apply: async (minutes, sleep) => {
        applied.push([minutes, sleep]);
        return answer;
      },
      resume: () => 'on',
      save: async () => {},
      saveSleep: async (sleep) => void saved.push(sleep),
    });
    return { chimes, applied, saved };
  }

  it('starts off, and is adopted with the minutes', () => {
    const { chimes, applied } = sleepy();
    expect(chimes.getState().sleep).toEqual({ on: false, from: 23, to: 7 });
    chimes.getState().adopt([30], night);
    expect(chimes.getState().sleep).toEqual(night);
    chimes.getState().adopt([55]);
    expect(chimes.getState().sleep).toEqual(night);
    expect(applied).toEqual([]);
  });

  it('schedules the chimes again around a change, then saves it', async () => {
    const { chimes, applied, saved } = sleepy();
    chimes.getState().adopt([30]);
    await chimes.getState().setSleep(night);
    expect(applied).toEqual([[[30], night]]);
    expect(saved).toEqual([night]);
    await chimes.getState().set([30, 55]);
    expect(applied.at(-1)).toEqual([[30, 55], night]);
  });

  it('is saved without asking the device when there are no chimes', async () => {
    const { chimes, applied, saved } = sleepy('denied');
    await chimes.getState().setSleep(night);
    expect(chimes.getState().sleep).toEqual(night);
    expect(applied).toEqual([]);
    expect(saved).toEqual([night]);
  });

  it('is taken back when the device says no', async () => {
    const { chimes, saved } = sleepy('denied');
    chimes.getState().adopt([30]);
    await chimes.getState().setSleep(night);
    expect(chimes.getState().sleep.on).toBe(false);
    expect(saved).toEqual([]);
  });
});

// "No chimes when assigned" is a toggle (Kevin, 2026-12-26).
describe('whether an hour with contents is left out', () => {
  function made() {
    const resumed: boolean[] = [];
    const applied: unknown[] = [];
    const saved: boolean[] = [];
    const chimes = createChimeStore({
      apply: async (minutes) => {
        applied.push(minutes);
        return 'on';
      },
      // What the platform would be told of the hours reads the store as it is then.
      resume: () => {
        resumed.push(chimes.getState().filledQuiet);
        return 'on';
      },
      save: async () => {},
      saveFilledQuiet: async (quiet) => void saved.push(quiet),
    });
    return { chimes, resumed, applied, saved };
  }

  it('starts on, and is adopted with the minutes', () => {
    const { chimes, resumed } = made();
    expect(chimes.getState().filledQuiet).toBe(true);
    chimes.getState().adopt([30], undefined, false);
    expect(chimes.getState().filledQuiet).toBe(false);
    expect(resumed).toEqual([false]);
    chimes.getState().adopt([30]);
    expect(chimes.getState().filledQuiet).toBe(false);
  });

  it('takes the chimes up again with the change, asking the device for nothing, then saves it', async () => {
    const { chimes, resumed, applied, saved } = made();
    chimes.getState().adopt([30]);
    await chimes.getState().setFilledQuiet(false);
    expect(resumed).toEqual([true, false]);
    expect(applied).toEqual([]);
    expect(saved).toEqual([false]);
    await chimes.getState().setFilledQuiet(false);
    expect(saved).toEqual([false]);
  });

  it('is saved with the chimes off, with nothing to take up', async () => {
    const { chimes, resumed, saved } = made();
    await chimes.getState().setFilledQuiet(false);
    expect(resumed).toEqual([]);
    expect(saved).toEqual([false]);
  });
});
