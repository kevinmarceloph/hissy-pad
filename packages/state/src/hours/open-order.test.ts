import { describe, expect, it, vi } from 'vitest';
import { createMemoryBackend } from '@hissypad/core/hours';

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
  it('a restart shows the categories and the day start the device holds', async () => {
    const backend = createMemoryBackend();
    let hours = await fresh();
    hours.configureHoursBackend(backend);
    let stores = await hours.openHours();
    await stores.day.getState().setStart(6);
    await stores.categories.getState().add('Work', '', 'blue' as never);

    // The app closes and starts again, signed out or offline: no engine, nothing pulled.
    hours = await fresh();
    hours.configureHoursBackend(backend);
    stores = await hours.openHours();
    expect(stores.day.getState().start).toBe(6);
    expect(stores.categories.getState().list.map((c) => c.label)).toEqual(['Work']);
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
