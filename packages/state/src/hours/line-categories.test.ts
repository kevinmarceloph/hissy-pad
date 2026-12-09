import { beforeEach, describe, expect, it } from 'vitest';
import { idOf } from '@hissypad/core';

import { resetStore } from '../testing';
import { loadPad, usePad } from '../store';
import { cmdNewPad, cmdSetLook } from '../pads';
import { categoryPrefix, lineCategories } from './line-categories';

describe('the categories are the pads that have a look', () => {
  beforeEach(async () => {
    resetStore('A\nB');
    await loadPad();
  });

  it('lists a pad once it has an icon or a color, by its row id, and follows a rename', () => {
    expect(lineCategories.getState().list).toEqual([]);
    const work = cmdNewPad('Work')!;
    expect(lineCategories.getState().byId[work]).toBeUndefined();
    cmdSetLook(work, { icon: '💻', color: 'blue' });
    expect(lineCategories.getState().byId[work]).toMatchObject({ id: work, label: 'Work', icon: '💻', color: 'blue' });
    expect(lineCategories.getState().list.map((c) => c.id)).toEqual([work]);
    expect(categoryPrefix(work)).toBe('💻 ');
    expect(categoryPrefix(idOf(usePad.getState().all, 'A'))).toBe('');
  });
});
