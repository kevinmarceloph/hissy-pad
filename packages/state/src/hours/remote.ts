// The Remote interface over PostgREST and Realtime. The snake_case row shapes of the hours
// tables (supabase/migrations) live here and nowhere else.
import type { SupabaseClient } from '@supabase/supabase-js';

import { cleanLinks, cleanStyles, type DiaryLink, type DiaryRow, type DocStyles } from '@hissypad/core';
import { type Setting } from '@hissypad/core/hours';
import { withState, type Entry } from '@hissypad/core/hours';
import { cleanFlagIds, cleanOptions, type Flag, type FlagOption } from '@hissypad/core/hours';

import type { Pulled, Remote } from './engine';

type WireEntry = {
  day: string;
  hour: number;
  note: string;
  // Absent on a row read from a server that has not run the plan-and-flags migration.
  flags?: string[] | null;
  // Absent on a row read from a server that has not run the hour-state migration.
  state?: string | null;
  // Absent on a row read from a server that has not run the lost-hours migration.
  lost?: boolean | null;
  updated_at: number;
  synced_at?: string;
};

type WireFlag = {
  id: string;
  label: string;
  // Absent on a row read from a server that has not run the flag-icons migration.
  icon?: string | null;
  // Absent on a row read from a server that has not run the flag-options migration.
  options?: FlagOption[] | null;
  position: number;
  archived: boolean;
  updated_at: number;
  synced_at?: string;
};

type WireSetting = {
  key: string;
  value: string;
  updated_at: number;
  synced_at?: string;
};

type WireDiary = {
  id: string;
  kind: string;
  at: number;
  text: string;
  about: string | null;
  title: string | null;
  links: DiaryLink[] | null;
  styles?: DocStyles | null;
  deleted_at: number | null;
  updated_at: number;
  synced_at?: string;
};

export const diaryToWire = (r: DiaryRow): WireDiary => ({
  id: r.id,
  kind: r.kind,
  at: r.at,
  text: r.text,
  about: r.about,
  title: r.title,
  links: r.links,
  styles: r.styles,
  deleted_at: r.deletedAt,
  updated_at: r.updatedAt,
});

export const diaryFromWire = (w: WireDiary): Pulled<DiaryRow> => ({
  row: {
    id: w.id,
    kind: w.kind === 'note' ? 'note' : 'para',
    at: Number(w.at),
    text: w.text,
    styles: w.kind === 'note' ? {} : cleanStyles(w.styles, w.text.length),
    about: w.about ?? null,
    title: w.kind === 'note' ? null : w.title ?? null,
    links: w.kind === 'note' ? [] : cleanLinks(w.links, w.text.length),
    deletedAt: w.deleted_at === null || w.deleted_at === undefined ? null : Number(w.deleted_at),
    updatedAt: Number(w.updated_at),
  },
  syncedAt: new Date(w.synced_at ?? 0).toISOString(),
});

export const settingToWire = (r: Setting): WireSetting => ({ key: r.key, value: r.value, updated_at: r.updatedAt });

export const settingFromWire = (w: WireSetting): Pulled<Setting> => ({
  row: { key: w.key, value: w.value, updatedAt: Number(w.updated_at) },
  syncedAt: new Date(w.synced_at ?? 0).toISOString(),
});

export const entryToWire = (e: Entry): WireEntry => ({
  day: e.day,
  hour: e.hour,
  note: e.note,
  flags: e.flags,
  state: e.state,
  lost: e.lost,
  updated_at: e.updatedAt,
});

export const entryFromWire = (w: WireEntry): Pulled<Entry> => ({
  row: withState({
    day: w.day,
    hour: w.hour,
    note: w.note,
    flags: cleanFlagIds(Array.isArray(w.flags) ? w.flags : []),
    state: w.state,
    lost: w.lost,
    updatedAt: Number(w.updated_at),
  }),
  syncedAt: new Date(w.synced_at ?? 0).toISOString(),
});

export const flagToWire = (f: Flag): WireFlag => ({
  id: f.id,
  label: f.label,
  icon: f.icon,
  options: f.options,
  position: f.position,
  archived: f.archived,
  updated_at: f.updatedAt,
});

export const flagFromWire = (w: WireFlag): Pulled<Flag> => ({
  row: {
    id: w.id,
    label: w.label,
    icon: w.icon ?? '',
    options: cleanOptions(w.options),
    position: w.position,
    archived: w.archived,
    updatedAt: Number(w.updated_at),
  },
  syncedAt: new Date(w.synced_at ?? 0).toISOString(),
});

export function createSupabaseRemote(client: SupabaseClient, userId: string): Remote {
  async function pull<Wire>(table: string, since: string | null, limit: number): Promise<Wire[]> {
    let query = client.from(table).select('*').order('synced_at', { ascending: true }).limit(limit);
    if (since !== null) query = query.gt('synced_at', since);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data as Wire[];
  }

  return {
    settings: {
      async push(rows) {
        const { error } = await client.from('hour_settings').upsert(rows.map(settingToWire), { onConflict: 'user_id,key' });
        if (error) throw new Error(error.message);
      },
      pull: async (since, limit) => (await pull<WireSetting>('hour_settings', since, limit)).map(settingFromWire),
    },
    entries: {
      async push(rows) {
        // user_id is filled in by the table's default (auth.uid()).
        const { error } = await client.from('hour_entries').upsert(rows.map(entryToWire), { onConflict: 'user_id,day,hour' });
        if (error) throw new Error(error.message);
      },
      pull: async (since, limit) => (await pull<WireEntry>('hour_entries', since, limit)).map(entryFromWire),
    },
    flags: {
      async push(rows) {
        const { error } = await client.from('hour_flags').upsert(rows.map(flagToWire), { onConflict: 'user_id,id' });
        if (error) throw new Error(error.message);
      },
      pull: async (since, limit) => (await pull<WireFlag>('hour_flags', since, limit)).map(flagFromWire),
    },
    diary: {
      async push(rows) {
        const { error } = await client.from('diary_entries').upsert(rows.map(diaryToWire), { onConflict: 'user_id,id' });
        if (error) throw new Error(error.message);
      },
      pull: async (since, limit) => (await pull<WireDiary>('diary_entries', since, limit)).map(diaryFromWire),
    },
    subscribe(nudge) {
      const mine = { event: '*', schema: 'public', filter: `user_id=eq.${userId}` } as const;
      const channel = client
        .channel(`hours:${userId}`)
        .on('postgres_changes', { ...mine, table: 'hour_entries' }, () => nudge())
        .on('postgres_changes', { ...mine, table: 'hour_flags' }, () => nudge())
        .on('postgres_changes', { ...mine, table: 'hour_settings' }, () => nudge())
        .on('postgres_changes', { ...mine, table: 'diary_entries' }, () => nudge())
        .subscribe();
      return () => {
        void client.removeChannel(channel);
      };
    },
  };
}
