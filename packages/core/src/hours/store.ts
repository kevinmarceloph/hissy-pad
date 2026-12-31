import { cleanDiaryRow, type DiaryRow } from '../diary';
import type { DayKey } from './day';
import { withState, type Entry } from './entry';
import type { Flag } from './flags';

// The one seam between the app and where rows live. HoursStore below is the only one: it
// keeps every row in memory and writes through to a backend (IndexedDB on web, SQLite on
// the phone, nothing in tests).
export interface EntryStore {
  listDay(day: DayKey): Promise<Entry[]>;
  // A local edit: the row is dirty until sync has pushed it.
  put(entry: Entry): Promise<void>;
}

export interface FlagStore {
  // Every flag, archived ones included, in no particular order.
  listFlags(): Promise<Flag[]>;
  putFlag(flag: Flag): Promise<void>;
}

// What sync needs from one local table. `updatedAt` decides everything: a pushed row is
// only clean if it has not been edited since, and a remote row only lands if it is newer.
export interface SyncTable<Row> {
  dirty(): Promise<Row[]>;
  // Clears the flag on the rows whose updatedAt is still the one that was pushed.
  markClean(pushed: readonly Row[]): Promise<void>;
  // Writes the remote rows that are newer than the local copy (or unknown here) as clean
  // rows, and those with the same updatedAt that differ from a local row with no edit
  // waiting. Returns how many landed.
  applyRemote(rows: readonly Row[]): Promise<number>;
  markAllDirty(): Promise<void>;
}

// A setting of the Hours mode that follows the account (the day start, the chime minutes),
// one row per key, so a change to one never overwrites another made elsewhere.
export type Setting = { key: string; value: string; updatedAt: number };

export interface SyncLocal {
  settings: SyncTable<Setting>;
  entries: SyncTable<Entry>;
  flags: SyncTable<Flag>;
  // The Diary's paragraphs and comments (core's diary.ts).
  diary: SyncTable<DiaryRow>;
  getMeta(key: string): Promise<string | null>;
  // null removes the key.
  setMeta(key: string, value: string | null): Promise<void>;
}

type Tracked<Row> = { row: Row; dirty: boolean };

// (A device may still hold rows of a table named 'recurring', the recurring plans removed on
// 2026-11-30, or 'categories', Hours' own list until a pad became the category on
// 2026-12-09: open() leaves a row of a table it does not know alone.)
export type HoursTable = 'entries' | 'flags' | 'settings' | 'diary';

// One stored row as the backend keeps it: which table, its key there, the row as JSON-able
// data and whether sync still has to push it.
export interface StoredRow {
  table: HoursTable;
  key: string;
  row: unknown;
  dirty: boolean;
}

// Where the rows are kept between runs. Two calls, so a platform's adapter stays a few lines.
export interface HoursBackend {
  load(): Promise<StoredRow[]>;
  save(rows: readonly StoredRow[]): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  // null removes the key.
  setMeta(key: string, value: string | null): Promise<void>;
}

export function createMemoryBackend(): HoursBackend {
  const rows = new Map<string, StoredRow>();
  const meta = new Map<string, string>();
  return {
    load: async () => [...rows.values()],
    save: async (list) => {
      for (const r of list) rows.set(`${r.table}:${r.key}`, r);
    },
    getMeta: async (name) => meta.get(name) ?? null,
    setMeta: async (name, value) => {
      if (value === null) meta.delete(name);
      else meta.set(name, value);
    },
  };
}

function syncTable<Row extends { updatedAt: number }>(
  rows: Map<string, Tracked<Row>>,
  keyOf: (row: Row) => string,
  save: (keys: readonly string[]) => Promise<void>,
): SyncTable<Row> {
  return {
    async dirty() {
      return [...rows.values()].filter((t) => t.dirty).map((t) => t.row);
    },
    async markClean(pushed) {
      const keys: string[] = [];
      for (const row of pushed) {
        const local = rows.get(keyOf(row));
        if (local && local.dirty && local.row.updatedAt === row.updatedAt) {
          local.dirty = false;
          keys.push(keyOf(row));
        }
      }
      await save(keys);
    },
    async applyRemote(remote) {
      const keys: string[] = [];
      for (const row of remote) {
        const local = rows.get(keyOf(row));
        // Newer wins. A clean local row with the same updatedAt that differs gives way too:
        // it claims to be the server's row, and the server's is what the other devices have.
        const same = local && row.updatedAt === local.row.updatedAt;
        if (local && (row.updatedAt < local.row.updatedAt || (same && (local.dirty || JSON.stringify(row) === JSON.stringify(local.row))))) continue;
        rows.set(keyOf(row), { row, dirty: false });
        keys.push(keyOf(row));
      }
      await save(keys);
      return keys.length;
    },
    async markAllDirty() {
      for (const tracked of rows.values()) tracked.dirty = true;
      await save([...rows.keys()]);
    },
  };
}

const slotKey = (day: DayKey, hour: number) => `${day}T${hour}`;

export class HoursStore implements EntryStore, FlagStore {
  private rows = new Map<string, Tracked<Entry>>();
  private flags = new Map<string, Tracked<Flag>>();
  private settings = new Map<string, Tracked<Setting>>();
  private diary = new Map<string, Tracked<DiaryRow>>();
  private backend: HoursBackend;
  private onLocalChange: () => void;

  readonly sync: SyncLocal;

  // `onLocalChange` runs after every local write: sync hangs its "push soon" on it.
  constructor(backend: HoursBackend = createMemoryBackend(), onLocalChange: () => void = () => {}) {
    this.backend = backend;
    this.onLocalChange = onLocalChange;
    this.sync = {
      settings: syncTable(this.settings, (r) => r.key, (keys) => this.save('settings', this.settings, keys)),
      entries: syncTable(this.rows, (e) => slotKey(e.day, e.hour), (keys) => this.save('entries', this.rows, keys)),
      flags: syncTable(this.flags, (f) => f.id, (keys) => this.save('flags', this.flags, keys)),
      diary: syncTable(this.diary, (r) => r.id, (keys) => this.save('diary', this.diary, keys)),
      getMeta: (name) => backend.getMeta(name),
      setMeta: (name, value) => backend.setMeta(name, value),
    };
  }

  // Reads everything the backend holds. Call once, before the first read.
  async open(): Promise<void> {
    const maps: Record<HoursTable, Map<string, Tracked<never>>> = {
      entries: this.rows as Map<string, Tracked<never>>,
      flags: this.flags as Map<string, Tracked<never>>,
      settings: this.settings as Map<string, Tracked<never>>,
      diary: this.diary as Map<string, Tracked<never>>,
    };
    for (const stored of await this.backend.load()) {
      // An hour saved before hours had a state has none.
      const row = stored.table === 'entries' ? withState(stored.row as Entry) : stored.table === 'diary' ? cleanDiaryRow(stored.row) : stored.row;
      if (row === null) continue;
      maps[stored.table]?.set(stored.key, { row: row as never, dirty: stored.dirty });
    }
  }

  // Rows another window of this device wrote to the same backend (state's peers.ts): taken
  // into memory as they are kept there, waiting to be pushed or not, and not written again.
  // One that is older than the row held here is left. Answers whether anything changed, and
  // whether a row that landed still waits to be pushed.
  adopt(stored: readonly StoredRow[]): { changed: boolean; dirty: boolean } {
    const maps: Partial<Record<string, Map<string, Tracked<{ updatedAt: number }>>>> = {
      entries: this.rows as Map<string, Tracked<{ updatedAt: number }>>,
      flags: this.flags as Map<string, Tracked<{ updatedAt: number }>>,
      settings: this.settings as Map<string, Tracked<{ updatedAt: number }>>,
      diary: this.diary as Map<string, Tracked<{ updatedAt: number }>>,
    };
    const out = { changed: false, dirty: false };
    for (const s of stored) {
      const map = maps[s.table];
      const given = s.row as { updatedAt?: unknown } | null;
      if (!map || typeof s.key !== 'string' || !given || typeof given.updatedAt !== 'number') continue;
      const row = (s.table === 'entries' ? withState(s.row as Entry) : s.table === 'diary' ? cleanDiaryRow(s.row) : s.row) as { updatedAt: number } | null;
      if (row === null) continue;
      const local = map.get(s.key);
      if (local && row.updatedAt < local.row.updatedAt) continue;
      const dirty = s.dirty === true;
      if (local && local.dirty === dirty && JSON.stringify(local.row) === JSON.stringify(row)) continue;
      map.set(s.key, { row, dirty });
      out.changed = true;
      if (dirty) out.dirty = true;
    }
    return out;
  }

  private async save<Row>(table: HoursTable, map: Map<string, Tracked<Row>>, keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const list: StoredRow[] = [];
    for (const key of keys) {
      const tracked = map.get(key);
      if (tracked) list.push({ table, key, row: tracked.row, dirty: tracked.dirty });
    }
    await this.backend.save(list);
  }

  private async write<Row>(table: HoursTable, map: Map<string, Tracked<Row>>, key: string, row: Row): Promise<void> {
    map.set(key, { row, dirty: true });
    await this.save(table, map, [key]);
    this.onLocalChange();
  }

  async listDay(day: DayKey): Promise<Entry[]> {
    return [...this.rows.values()]
      .map((t) => t.row)
      .filter((e) => e.day === day)
      .sort((a, b) => a.hour - b.hour);
  }

  put(entry: Entry): Promise<void> {
    return this.write('entries', this.rows, slotKey(entry.day, entry.hour), entry);
  }

  async listFlags(): Promise<Flag[]> {
    return [...this.flags.values()].map((t) => t.row);
  }

  putFlag(flag: Flag): Promise<void> {
    return this.write('flags', this.flags, flag.id, flag);
  }

  // A setting's value, or null where it was never set on any device this one has heard from.
  getSetting(key: string): string | null {
    return this.settings.get(key)?.row.value ?? null;
  }

  // Every setting whose key starts with `prefix`: the hours given to a pad are a row each
  // (core's timeblock.ts), so they are read as a set.
  settingsUnder(prefix: string): Setting[] {
    const out: Setting[] = [];
    for (const [key, tracked] of this.settings) if (key.startsWith(prefix)) out.push(tracked.row);
    return out;
  }

  putSetting(key: string, value: string, updatedAt: number): Promise<void> {
    return this.write('settings', this.settings, key, { key, value, updatedAt });
  }

  // Every row of the Diary, deleted ones too: the diary store reads them as a set.
  listDiary(): DiaryRow[] {
    return [...this.diary.values()].map((t) => t.row);
  }

  putDiary(row: DiaryRow): Promise<void> {
    return this.write('diary', this.diary, row.id, row);
  }

  // Every row of every table, as kept: what an export writes out (core/export.ts).
  snapshot(): { entries: Entry[]; flags: Flag[]; settings: Setting[]; diary: DiaryRow[] } {
    const rows = <Row>(map: Map<string, Tracked<Row>>) => [...map.values()].map((t) => t.row);
    return { entries: rows(this.rows), flags: rows(this.flags), settings: rows(this.settings), diary: rows(this.diary) };
  }
}

// For tests: a store that starts with these rows, all of them waiting to be pushed.
export class MemoryStore extends HoursStore {
  constructor(seed: Entry[] = [], flags: Flag[] = []) {
    super();
    for (const entry of seed) void this.put(entry);
    for (const flag of flags) void this.putFlag(flag);
  }
}
