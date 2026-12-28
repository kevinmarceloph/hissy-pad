import { describe, expect, it } from 'vitest';
import { createMemoryBackend, HoursStore } from '@hissypad/core/hours';

import { createBlockStore } from './blocks';

const DAY = '2026-12-28';

describe('the hours given to a pad', () => {
  it('are a setting each, read back as a map, and given back with an empty value', async () => {
    const store = new HoursStore(createMemoryBackend());
    await store.open();
    const blocks = createBlockStore(store, () => 5);
    await blocks.getState().give([{ day: DAY, hour: 9 }, { day: DAY, hour: 10 }], 'p1');
    expect(blocks.getState().byHour).toEqual({ '2026-12-28T09': 'p1', '2026-12-28T10': 'p1' });
    expect(store.getSetting('block.2026-12-28T09')).toBe('p1');
    await blocks.getState().give([{ day: DAY, hour: 10 }], null);
    expect(blocks.getState().byHour).toEqual({ '2026-12-28T09': 'p1' });
    expect(store.getSetting('block.2026-12-28T10')).toBe('');
    // They are rows to push, like any setting.
    expect((await store.sync.settings.dirty()).map((r) => r.key).sort()).toEqual(['block.2026-12-28T09', 'block.2026-12-28T10']);
  });

  it('take up what a pull brought', async () => {
    const store = new HoursStore(createMemoryBackend());
    await store.open();
    const blocks = createBlockStore(store);
    await store.putSetting('block.2026-12-28T14', 'inbox', 1);
    await store.putSetting('day.start', '6', 1);
    expect(blocks.getState().byHour).toEqual({});
    blocks.getState().adopt();
    expect(blocks.getState().byHour).toEqual({ '2026-12-28T14': 'inbox' });
  });
});
