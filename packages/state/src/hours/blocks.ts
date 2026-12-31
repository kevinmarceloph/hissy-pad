// Timeblock's hours (core's timeblock.ts): which pad each hour is given to, kept as a row
// of Hours' settings per hour, so they follow the account and sync with the rest.
import { createStore, type StoreApi } from 'zustand/vanilla';
import { BLOCK_KEY, blockKey, blockMap, type BlockMap, type BlockSlot } from '@hissypad/core';
import type { Setting } from '@hissypad/core/hours';

export type BlockState = {
  // Every hour that is given to a place, by its slot ('YYYY-MM-DDTHH').
  byHour: BlockMap;
  // Gives the hours to a place (a pad's row id, or 'inbox'), or back with null.
  give(slots: readonly BlockSlot[], place: string | null): Promise<void>;
  // Reads the rows again: after a pull brought some from another device.
  adopt(): void;
};
export type BlockStore = StoreApi<BlockState>;

// The part of the hours' local store this needs.
export type BlockRows = {
  settingsUnder(prefix: string): Setting[];
  putSetting(key: string, value: string, updatedAt: number): Promise<void>;
};

export function createBlockStore(rows: BlockRows, clock: () => number = Date.now): BlockStore {
  const read = () => blockMap(rows.settingsUnder(BLOCK_KEY));
  return createStore<BlockState>((set) => ({
    byHour: read(),
    async give(slots, place) {
      const at = clock();
      // The local store holds a row as soon as it is put, so the map is right before the
      // device has written it down.
      const written = slots.map((s) => rows.putSetting(blockKey(s.day, s.hour), place ?? '', at));
      set({ byHour: read() });
      await Promise.all(written);
    },
    adopt() {
      set({ byHour: read() });
    },
  }));
}

// A store that lasts until the app closes: for a screen under test, or one drawn with no
// hours' rows behind it.
export function createStaticBlockStore(): BlockStore {
  const kept = new Map<string, Setting>();
  return createBlockStore({
    settingsUnder: (prefix) => [...kept.values()].filter((s) => s.key.startsWith(prefix)),
    putSetting: async (key, value, updatedAt) => void kept.set(key, { key, value, updatedAt }),
  });
}
