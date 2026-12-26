import { describe, expect, it, vi } from 'vitest';
import { chimeHourKey, createMemoryBackend, dayKey, type FilledHours, type HourSource } from '@hissypad/core/hours';

// The apps import @hissypad/state first and configure Hours after (main.tsx, setup.ts). From
// 2026-11-29 to 2026-12-01 an import opened Hours at once, on an in-memory backend and with
// no chimes: the phone's settings had no chimes, and Hours' rows were never written to the
// device, so with no network the categories and the day start were gone.
const tick = () => new Promise((r) => setTimeout(r, 0));

async function fresh() {
  vi.resetModules();
  await import('../index');
  return import('./index');
}

describe('the order Hours opens in', () => {
  it('importing the state package does not open Hours', async () => {
    const hours = await fresh();
    await tick();
    expect(hours.hoursIfOpen()).toBeNull();
  });

  it('opens with the chimes configured after the import', async () => {
    const hours = await fresh();
    hours.configureChimes({ apply: async () => 'on', resume: () => 'off', needsPageOpen: false, sound: null });
    hours.configureHoursBackend(createMemoryBackend());
    const stores = await hours.openHours();
    expect(stores.chimes.getState().supported).toBe(true);
    hours.resetHours();
  });

  it('asked to open before the app named a backend, waits for it and opens on that one', async () => {
    const hours = await fresh();
    const opening = hours.openHours();
    await tick();
    expect(hours.hoursIfOpen()).toBeNull();
    const backend = createMemoryBackend();
    hours.configureHoursBackend(backend);
    const stores = await opening;
    await stores.day.getState().setStart(6);
    expect((await backend.load()).map((r) => `${r.table}:${r.key}`)).toContain('settings:day.start');
    hours.resetHours();
  });
});

describe('Hours with no network', () => {
  it('a restart shows the day start the device holds', async () => {
    const backend = createMemoryBackend();
    let hours = await fresh();
    hours.configureHoursBackend(backend);
    let stores = await hours.openHours();
    await stores.day.getState().setStart(6);

    // The app closes and starts again, signed out or offline: no engine, nothing pulled.
    hours = await fresh();
    hours.configureHoursBackend(backend);
    stores = await hours.openHours();
    expect(stores.day.getState().start).toBe(6);
    hours.resetHours();
  });

  it('a read that fails is tried again by the next caller', async () => {
    const hours = await fresh();
    const backend = createMemoryBackend();
    let broken = true;
    hours.configureHoursBackend({
      ...backend,
      load: async () => {
        if (broken) throw new Error('no disk');
        return backend.load();
      },
    });
    await expect(hours.openHours()).rejects.toThrow('no disk');
    broken = false;
    await expect(hours.openHours()).resolves.toBeTruthy();
    hours.resetHours();
  });
});

// No chime in an hour that already has contents (Kevin, 2026-12-11).
describe('chimes and the hours that have contents', () => {
  it('hands the platform the hours with a line, and schedules a phone again when they change', async () => {
    vi.useFakeTimers();
    try {
      const hours = await fresh();
      const resumed: FilledHours[] = [];
      let asked: HourSource | null = null;
      hours.configureChimes({
        apply: async () => 'on',
        resume: (_minutes, _sleep, source) => {
          asked = source;
          resumed.push(source.filled());
          return 'on';
        },
        schedulesAhead: true,
        needsPageOpen: false,
        sound: null,
      });
      hours.configureHoursBackend(createMemoryBackend());
      const stores = await hours.openHours();
      await stores.chimes.getState().set([30]);
      const before = resumed.length;

      const soon = new Date(Date.now() + 3_600_000);
      hours.cmdSlotAdd(dayKey(soon), soon.getHours(), 'call the bank');
      // Asked at any moment, the hours are the ones as they are now.
      expect(asked!.filled().has(chimeHourKey(soon))).toBe(true);
      expect(asked!.open().has(chimeHourKey(soon))).toBe(true);
      expect(asked!.lines(chimeHourKey(soon))).toEqual(['call the bank']);
      expect(resumed.length).toBe(before);
      await vi.advanceTimersByTimeAsync(2500);
      expect(resumed.length).toBe(before + 1);
      expect(resumed.at(-1)!.has(chimeHourKey(soon))).toBe(true);

      // Another line in the same hour: no new hour is filled, but its list has new words
      // (Kevin, 2026-12-13: the hour's items are listed on the hour).
      hours.cmdSlotAdd(dayKey(soon), soon.getHours(), 'send the invoice');
      await vi.advanceTimersByTimeAsync(2500);
      expect(resumed.length).toBe(before + 2);
      expect(asked!.lines(chimeHourKey(soon)).sort()).toEqual(['call the bank', 'send the invoice']);

      // A line with no hour changes no schedule.
      const { usePad } = await import('../store');
      usePad.setState({ all: { ...usePad.getState().all } });
      await vi.advanceTimersByTimeAsync(2500);
      expect(resumed.length).toBe(before + 2);

      // With the setting off (Kevin, 2026-12-26) no hour is said to have contents, so every
      // hour chimes and none gets a list; the phone's schedule is made again at once.
      await stores.chimes.getState().setFilledQuiet(false);
      expect(resumed.length).toBe(before + 3);
      expect(resumed.at(-1)!.size).toBe(0);
      expect(asked!.open().size).toBe(0);
      expect(asked!.lines(chimeHourKey(soon))).toEqual([]);
      expect(stores.store.getSetting('chime.filled')).toBe('ring');
      await stores.chimes.getState().setFilledQuiet(true);
      expect(resumed.at(-1)!.has(chimeHourKey(soon))).toBe(true);
      hours.resetHours();
    } finally {
      vi.useRealTimers();
    }
  });
});
