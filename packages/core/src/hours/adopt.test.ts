import { describe, expect, it } from 'vitest';
import { createMemoryBackend, HoursStore, type StoredRow } from './store';

// Rows another window of the device wrote to the same backend (state's peers.ts).
describe('rows adopted from another window', () => {
  const setting = (value: string, updatedAt: number, dirty: boolean): StoredRow => ({ table: 'settings', key: 'day.start', row: { key: 'day.start', value, updatedAt }, dirty });

  it('are taken into memory as kept, and written nowhere', async () => {
    const backend = createMemoryBackend();
    const store = new HoursStore(backend);
    expect(store.adopt([setting('6', 10, true)])).toEqual({ changed: true, dirty: true });
    expect(store.getSetting('day.start')).toBe('6');
    expect(await store.sync.settings.dirty()).toHaveLength(1);
    expect(await backend.load()).toEqual([]);
  });

  it('an older row is left, the same row changes nothing, and a push elsewhere cleans it here', async () => {
    const store = new HoursStore();
    await store.putSetting('day.start', '7', 20);
    expect(store.adopt([setting('6', 10, true)])).toEqual({ changed: false, dirty: false });
    expect(store.getSetting('day.start')).toBe('7');
    expect(store.adopt([setting('7', 20, true)])).toEqual({ changed: false, dirty: false });
    expect(store.adopt([setting('7', 20, false)])).toEqual({ changed: true, dirty: false });
    expect(await store.sync.settings.dirty()).toEqual([]);
  });

  it('what it cannot read is dropped', () => {
    const store = new HoursStore();
    const junk = [{ table: 'recurring', key: 'x', row: { updatedAt: 1 }, dirty: true }, { table: 'settings', key: 'a', row: null, dirty: true }, { table: 'settings', key: 'b', row: { value: 'no stamp' }, dirty: true }] as unknown as StoredRow[];
    expect(store.adopt(junk)).toEqual({ changed: false, dirty: false });
  });

  it('a paragraph of the Diary is taken too', () => {
    const store = new HoursStore();
    const para = { id: 'p1', kind: 'para', at: 5, text: 'a thought', about: null, title: null, links: [], deletedAt: null, updatedAt: 30 };
    expect(store.adopt([{ table: 'diary', key: 'p1', row: para, dirty: true }])).toEqual({ changed: true, dirty: true });
    expect(store.listDiary().map((r) => r.text)).toEqual(['a thought']);
  });
});
