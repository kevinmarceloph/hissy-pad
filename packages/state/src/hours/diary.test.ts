import { describe, expect, it } from 'vitest';
import { createMemoryBackend, HoursStore } from '@hissypad/core/hours';
import { DIARY_IDLE, diaryLogs, diaryNotes, diaryParas, paraLogs, type NodeRow, type Rows } from '@hissypad/core';

import { createDiaryStore } from './diary';
import { createSyncEngine } from './engine';
import { createFakeRemote } from './fakeRemote';

// One device: its rows, its diary, a clock that moves a second a call and ids in order.
async function device(backend = createMemoryBackend(), name = 'a') {
  const store = new HoursStore(backend);
  await store.open();
  let t = 1000;
  let n = 0;
  const diary = createDiaryStore(store, store.sync, () => (t += 1000), () => `${name}${++n}`, store);
  await diary.getState().load();
  const paras = () => diaryParas(diary.getState().rows, diary.getState().draft.reopened);
  return { store, diary, paras, backend };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the diary store', () => {
  it('Enter locks the paragraph being written: a row to push, and an empty box', async () => {
    const { store, diary, paras } = await device();
    diary.getState().write('What matters this week');
    expect(await store.sync.diary.dirty()).toEqual([]);
    expect(diary.getState().lock()).toBe('a1');
    expect(paras().map((p) => p.text)).toEqual(['What matters this week']);
    expect(diary.getState().draft.text).toBe('');
    expect((await store.sync.diary.dirty()).map((r) => r.id)).toEqual(['a1']);
    // An empty box locks nothing.
    expect(diary.getState().lock()).toBeNull();
    expect(paras()).toHaveLength(1);
  });

  it('closes a paragraph with words that was left alone, and only then', async () => {
    const store = new HoursStore(createMemoryBackend());
    await store.open();
    let t = 1_000_000;
    const diary = createDiaryStore(store, store.sync, () => t, () => 'p1', store);
    expect(diary.getState().settle()).toBeNull();
    diary.getState().write('A thought left');
    t += DIARY_IDLE - 1000;
    expect(diary.getState().settle()).toBeNull();
    diary.getState().write('A thought left here');
    t += DIARY_IDLE - 1000;
    expect(diary.getState().settle()).toBeNull();
    t += 1000;
    expect(diary.getState().settle()).toBe('p1');
    expect(diary.getState().draft.text).toBe('');
    expect(diaryParas(diary.getState().rows).map((p) => p.text)).toEqual(['A thought left here']);
    // Taken back with Backspace, it is not closed again at once.
    expect(diary.getState().reopen()).toBe(true);
    expect(diary.getState().settle()).toBeNull();
    // Only spaces: nothing to close.
    diary.getState().write('   ');
    t += DIARY_IDLE;
    expect(diary.getState().settle()).toBeNull();
  });

  it('keeps the paragraph being written on its device, through a restart, and sends it nowhere', async () => {
    const first = await device();
    first.diary.getState().write('Half a thought');
    first.diary.getState().replyTo(null);
    await settle();
    const again = await device(first.backend);
    expect(again.diary.getState().draft.text).toBe('Half a thought');
    expect(await again.store.sync.diary.dirty()).toEqual([]);
  });

  it('Backspace right after Enter takes the paragraph back, and locking writes the same row', async () => {
    const { diary, paras, store } = await device();
    diary.getState().write('Frist');
    const id = diary.getState().lock()!;
    expect(diary.getState().reopen()).toBe(true);
    expect(diary.getState().draft).toMatchObject({ text: 'Frist', reopened: id });
    expect(paras()).toEqual([]);
    diary.getState().write('First');
    expect(diary.getState().lock()).toBe(id);
    expect(paras().map((p) => [p.id, p.text])).toEqual([[id, 'First']]);
    expect(store.listDiary()).toHaveLength(1);
    // Once a word of the next one is typed, it is locked for good.
    diary.getState().write('N');
    diary.getState().write('');
    expect(diary.getState().reopen()).toBe(false);
  });

  it('a paragraph taken back and emptied is removed', async () => {
    const { diary, paras, store } = await device();
    diary.getState().write('Never mind');
    diary.getState().lock();
    diary.getState().reopen();
    diary.getState().write('');
    expect(diary.getState().lock()).toBeNull();
    expect(paras()).toEqual([]);
    expect(store.listDiary()[0]!.deletedAt).not.toBeNull();
    expect(diary.getState().draft.reopened).toBeNull();
  });

  it('a reply and a title go with the paragraph as it locks', async () => {
    const { diary, paras } = await device();
    diary.getState().write('One');
    const one = diary.getState().lock()!;
    diary.getState().replyTo(one);
    diary.getState().titleDraft('  Plans ');
    diary.getState().write('Two');
    diary.getState().lock();
    expect(paras()[1]).toMatchObject({ about: one, title: 'Plans' });
    diary.getState().title(one, 'Start');
    expect(paras()[0]!.title).toBe('Start');
    diary.getState().title(one, null);
    expect(paras()[0]!.title).toBeNull();
  });

  it('a comment has no row until it has words, is edited in place, and an empty one is removed', async () => {
    const { diary, store } = await device();
    diary.getState().write('One');
    const one = diary.getState().lock()!;
    const note = diary.getState().addNote(one);
    expect(store.listDiary()).toHaveLength(1);
    // A pull that lands while it is being typed leaves it on the page.
    diary.getState().adopt();
    expect(diaryNotes(diary.getState().rows).get(one)).toHaveLength(1);
    diary.getState().setNote(note, 'Is it though');
    diary.getState().setNote(note, 'Is it, though?');
    expect(diaryNotes(diary.getState().rows).get(one)!.map((n) => n.text)).toEqual(['Is it, though?']);
    expect(store.listDiary()).toHaveLength(2);
    diary.getState().setNote(note, '  ');
    expect(diaryNotes(diary.getState().rows).get(one)).toBeUndefined();
    expect(store.listDiary().find((r) => r.id === note)!.deletedAt).not.toBeNull();
    // One that never had words leaves nothing behind.
    const empty = diary.getState().addNote(one);
    diary.getState().setNote(empty, '');
    expect(store.listDiary()).toHaveLength(2);
  });

  it('names a line with "@" while writing, and links selected words of a locked paragraph', async () => {
    const { diary, paras } = await device();
    diary.getState().write('Then @mil');
    const caret = diary.getState().mention({ from: 5, query: 'mil' }, 'Buy milk', 'L1');
    expect(diary.getState().draft.text).toBe('Then @Buy milk ');
    expect(caret).toBe(15);
    const id = diary.getState().lock()!;
    expect(paras()[0]!.links).toEqual([{ from: 5, to: 14, line: 'L1' }]);
    diary.getState().link(id, 0, 4, 'L2');
    expect(paras()[0]!.links.map((l) => l.line)).toEqual(['L2', 'L1']);
    diary.getState().unlink(id, 5);
    expect(paras()[0]!.links.map((l) => l.line)).toEqual(['L2']);
  });

  it('syncs to another device, row by row', async () => {
    const remote = createFakeRemote();
    const a = await device();
    const b = await device(createMemoryBackend(), 'b');
    const engine = (d: typeof a) => createSyncEngine({ local: d.store.sync, remote, onPulled: () => d.diary.getState().adopt(), cursorSlackMs: 0 });
    a.diary.getState().write('From the laptop');
    const one = a.diary.getState().lock()!;
    await settle();
    await engine(a).sync();
    expect(remote.diaryRows.size).toBe(1);
    await engine(b).sync();
    expect(b.paras().map((p) => p.text)).toEqual(['From the laptop']);
    // A comment made on b reaches a, and a's paragraph is untouched by it.
    b.diary.getState().setNote(b.diary.getState().addNote(one), 'Seen on the other one');
    await settle();
    await engine(b).sync();
    await engine(a).sync();
    expect(diaryNotes(a.diary.getState().rows).get(one)!.map((n) => n.text)).toEqual(['Seen on the other one']);
    expect(await a.store.sync.diary.dirty()).toEqual([]);
  });

  it('locks rich words, a part of them at a time, and reads the Markdown of a plain field', async () => {
    const { diary, paras } = await device();
    diary.getState().write('one two', { bold: [[4, 7]] });
    expect(diary.getState().draft.styles).toEqual({ bold: [[4, 7]] });
    // Enter in the middle: the first part locks, the rest stays in the box.
    expect(diary.getState().lockDoc({ text: 'one', styles: {} })).toBe('a1');
    diary.getState().write('two', { bold: [[0, 3]] });
    diary.getState().lock();
    expect(paras().map((p) => [p.text, p.styles])).toEqual([['one', {}], ['two', { bold: [[0, 3]] }]]);
    diary.getState().write('- a **b**');
    diary.getState().lock(true);
    expect(paras()[2]).toMatchObject({ text: '- a b', styles: { bold: [[4, 5]] } });
  });

  it('keeps the goal with the account, and logs what this device does to a line the diary names', async () => {
    const { store, diary, paras } = await device();
    expect(diary.getState().goal).toBe(750);
    diary.getState().setGoal(500);
    expect(store.getSetting('diary.goal')).toBe('500');
    diary.getState().write('call the dentist');
    diary.getState().refDraft(0, 4, 'L1');
    diary.getState().lock();
    const line = { id: 'L1', done: false, cancelled: false, doing: false, slot: null, due: null, deletedAt: null } as unknown as NodeRow;
    const other = { ...line, id: 'L2' } as NodeRow;
    const prev = { L1: line, L2: other } as Rows;
    diary.getState().watch(prev, [{ ...line, doing: true, slot: '2026-12-29T14' } as NodeRow, { ...other, done: true } as NodeRow]);
    const logs = paraLogs(paras()[0]!, diaryLogs(diary.getState().rows));
    expect(logs.map((l) => [l.did, l.to])).toEqual([['doing', null], ['slot', '2026-12-29T14']]);
    // A log is a row to push like any other, and no comment.
    expect((await store.sync.diary.dirty()).length).toBe(3);
    expect(diaryNotes(diary.getState().rows).get(paras()[0]!.id)).toBeUndefined();
  });
});
