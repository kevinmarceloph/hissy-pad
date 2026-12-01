import { describe, expect, it, vi } from 'vitest';

// The apps import @hissypad/state first and configure Hours after (main.tsx, setup.ts). From
// 2026-11-29 to 2026-12-01 an import opened Hours at once, on the in-memory backend and with
// no chimes, so the phone's settings had no chimes and Hours' rows stayed in memory.
describe('the order Hours opens in', () => {
  it('importing the state package does not open Hours', async () => {
    vi.resetModules();
    await import('../index');
    const hours = await import('./index');
    await new Promise((r) => setTimeout(r, 0));
    expect(hours.hoursIfOpen()).toBeNull();
  });

  it('opens with the chimes configured after the import', async () => {
    vi.resetModules();
    await import('../index');
    const hours = await import('./index');
    hours.configureChimes({ apply: async () => 'on', resume: () => 'off', needsPageOpen: false, sound: null });
    const stores = await hours.openHours();
    expect(stores.chimes.getState().supported).toBe(true);
    hours.resetHours();
  });
});
