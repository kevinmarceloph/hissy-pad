import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest';
import { SAMPLE_FLAGS } from '@hissypad/core/hours';
import { DEFAULT_OPTIONS } from '@hissypad/core/hours';

import {
  entryFromWire,
  entryToWire,
  flagFromWire,
  flagToWire,
} from './remote';

describe('wire rows', () => {
  it('maps an entry to the table and back', () => {
    const entry = { day: '2026-11-19', hour: 9, note: 'proposals', flags: [], state: 'open', lost: true, updatedAt: 1795000000000 };
    expect(entryToWire(entry)).toEqual({
      day: '2026-11-19',
      hour: 9,
      note: 'proposals',
     
      flags: [],
      state: 'open',
      lost: true,
      updated_at: 1795000000000,
    });
    expect(entryFromWire({ ...entryToWire(entry), synced_at: '2026-11-19T13:00:00.123456+00:00' })).toEqual({
      row: entry,
      syncedAt: '2026-11-19T13:00:00.123Z',
    });
  });

  it('carries the flags, sends no plan columns, and reads a row from before flags existed', () => {
    const entry = { day: '2026-11-20', hour: 9, note: 'scrolled', flags: ['distracted', 'halts'], state: 'open', lost: false, updatedAt: 5 };
    expect(entryToWire(entry)).toMatchObject({ flags: ['distracted', 'halts'] });
    // The server dropped `planned` and `planned_note` on 2026-11-27: sending either would
    // be refused. A row that still carries them (a cached pull) reads without them.
    expect(entryToWire(entry)).not.toHaveProperty('planned');
    expect(entryToWire(entry)).not.toHaveProperty('planned_note');
    expect(entryFromWire({ ...entryToWire(entry), planned: 'deep', planned_note: 'proposals' } as never).row).toEqual(entry);

    const old = { day: '2026-11-19', hour: 9, note: 'proposals', updated_at: 5 };
    // And from before hours had a state: an hour that was logged counts as done.
    expect(entryFromWire(old).row).toMatchObject({ flags: [], state: 'done', lost: false });
    expect(entryFromWire({ ...old, note: '' }).row.state).toBe('open');
    expect(entryFromWire({ ...old, state: 'doing' }).row.state).toBe('doing');
  });

  it('maps a flag to the table and back', () => {
    const options = [
      { id: 'yes', label: 'Hungry', color: 'ochre' as const },
      { id: 'o1a2b3', label: 'Tired', color: 'night' as const, archived: true },
    ];
    const flag = { id: 'halts', label: 'HALTS', icon: '🛑', position: 2, archived: false, options, updatedAt: 5 };
    expect(flagToWire(flag)).toEqual({ id: 'halts', label: 'HALTS', icon: '🛑', position: 2, archived: false, options, updated_at: 5 });
    // A row from before icons or options existed reads as no icon, and Yes and No.
    const { icon: _icon, options: _options, ...old } = flagToWire(flag);
    expect(flagFromWire(old).row.icon).toBe('');
    expect(flagFromWire(old).row.options).toEqual(DEFAULT_OPTIONS);
    expect(flagFromWire({ ...flagToWire(flag), updated_at: '7' as unknown as number }).row).toEqual({ ...flag, updatedAt: 7 });
  });

});
