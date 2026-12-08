import { beforeEach, describe, expect, it } from 'vitest';
import { idOf, normalizeRow } from '@hissypad/core';
import { fromWire, toWire } from '@hissypad/core';
import { patchCategory, SAMPLE_CATEGORIES } from '@hissypad/core/hours';

import { resetStore } from '../testing';
import { loadPad, usePad } from '../store';
import { select } from '../selection';
import { undo } from '../history';
import { cmdPasteAfterSelection, copyPayload } from '../commands';
import {
  adoptLineCategories, cmdSetCategory, lineCategories,
} from './line-categories';

const [WORK, BODY] = [{ ...SAMPLE_CATEGORIES[0]!, icon: '💻' }, SAMPLE_CATEGORIES[1]!];
const id = (text: string) => idOf(usePad.getState().rows, text);
const cat = (text: string) => usePad.getState().rows[id(text)]!.category;

describe('a line with a category', () => {
  beforeEach(async () => {
    resetStore('A\nB\nC');
    await loadPad();
    adoptLineCategories([WORK, BODY]);
  });

  it('copies a line with its category as the emoji in front of its text', () => {
    select([id('A'), id('B')]);
    cmdSetCategory(WORK.id);
    select([id('C')]);
    cmdSetCategory(BODY.id); // no icon: nothing in front
    const all = usePad.getState().rows;
    expect(copyPayload(all, [id('A')])).toEqual({ text: '💻 A' });
    const many = copyPayload(all, [id('A'), id('B'), id('C')]);
    expect(many.text).toBe('- 💻 A\n- 💻 B\n- C');
    expect(many.html).toContain('<li>💻 A</li>');
    // Pasted back in, the emoji puts the copy in the category again and leaves the text.
    select([id('C')]);
    cmdPasteAfterSelection('- 💻 D\n- E');
    expect([cat('D'), cat('E')]).toEqual([WORK.id, null]);
  });

  it('gives the selected lines a category, reads it back, and undoes in one step', () => {
    select([id('A'), id('B')]);
    expect(cmdSetCategory(WORK.id)).toBe(2);
    expect([cat('A'), cat('B'), cat('C')]).toEqual([WORK.id, WORK.id, null]);
    undo();
    expect([cat('A'), cat('B')]).toEqual([null, null]);
  });

  it('keeps an archived category drawable, and follows a rename', () => {
    adoptLineCategories([patchCategory(WORK, { archived: true, label: 'Deep work' }, 9), BODY]);
    expect(lineCategories.getState().byId[WORK.id]?.label).toBe('Deep work');
  });

  it('travels to and from the server, and an older row reads as none', () => {
    cmdSetCategory(BODY.id, [id('A')]);
    const row = usePad.getState().rows[id('A')]!;
    expect(toWire(row).category).toBe(BODY.id);
    expect(fromWire(toWire(row)).row.category).toBe(BODY.id);
    const { category: _gone, ...old } = toWire(row);
    expect(fromWire(old).row.category).toBeNull();
    expect(normalizeRow({ id: 'x' }).category).toBeNull();
  });
});
