// The Diary (core's diary.ts): its rows, kept with the hours' (a row synced on its own, last
// write wins), and the paragraph being written, which is this device's alone until Enter
// locks it. Everything a screen does to the diary is a call here; no platform reads or
// writes a row itself.
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  EMPTY_DRAFT, FOREVER, LOG_MARK, cleanDraft, diaryLines, draftIdle, diaryParas, insertAt, lineDids, linkPara, lockDraft, logText, newUuid, putMention, putRef, readGoal, reopenPara, titlePara, unlinkPara, writeDraft,
  type DiaryDid, type DiaryDraft, type DiaryRow, type DiaryRows, type Doc, type DocStyles, type NodeRow, type Rows,
} from '@hissypad/core';

import { applyAll } from '../store';

const DRAFT_KEY = 'diary.draft';

export type DiaryState = {
  // Every row that is not deleted, by id.
  rows: DiaryRows;
  // The paragraph being written.
  draft: DiaryDraft;
  // The paragraph Enter just locked, while Backspace in the empty box still opens it again.
  justLocked: string | null;
  // Reads the draft this device kept. Once, before the first screen.
  load(): Promise<void>;
  // Reads the rows again: after a pull brought some from another device.
  adopt(): void;
  // How many words a day is for (agos's goal): the account's, a setting of the hours'.
  goal: number;
  setGoal(words: number): void;
  // The box's words, as typed in a plain field, or (with `styles`) as a rich box has them.
  write(text: string, styles?: DocStyles): void;
  // Enter: the draft becomes a locked paragraph. Its id, or null while it says nothing.
  // `tidy`: the words were typed in a plain field, so their Markdown and lists are read now.
  lock(tidy?: boolean): string | null;
  // Locks the draft if it has words and was left alone for `DIARY_IDLE`. A screen asks when
  // it opens and now and then while it is up.
  settle(tidy?: boolean): string | null;
  // A rich box locks a part of what was in it (Enter in the middle, or a paste of several
  // paragraphs): these words become a paragraph, and the box says what stays with `write`.
  lockDoc(doc: Doc): string | null;
  // Something was done to a line the diary names.
  log(line: string, did: DiaryDid, to: string | null): void;
  // An edit of this device's to the pads: what it did to the lines the diary names is logged.
  watch(prev: Rows, changed: readonly NodeRow[]): void;
  // Backspace in the empty box right after Enter: the paragraph is back in it. False when
  // there is none to take back.
  reopen(): boolean;
  // The paragraph being written answers an earlier one, or (null) none.
  replyTo(id: string | null): void;
  // The paragraph being written starts a title (words), ends the one running (''), or goes
  // on under it (null).
  titleDraft(title: string | null): void;
  // A locked paragraph's title, the same three ways.
  title(id: string, title: string | null): void;
  // The "@…" being typed becomes a reference to a line. Answers with where the caret goes.
  mention(at: { from: number; query: string }, lineText: string, line: string): number;
  // Words selected in the box become a reference to a line.
  refDraft(from: number, to: number, line: string): void;
  // Words selected in a locked paragraph are linked to a line; `unlink` takes one off.
  link(id: string, from: number, to: number, line: string): void;
  unlink(id: string, from: number): void;
  // A new, empty comment on a paragraph: its id, for the screen to put the caret in.
  addNote(para: string): string;
  // A comment's words. An empty one is removed.
  setNote(id: string, text: string): void;
};
export type DiaryStore = StoreApi<DiaryState>;

// The part of the hours' local store this needs.
export type DiaryLocal = {
  listDiary(): DiaryRow[];
  putDiary(row: DiaryRow): Promise<void>;
};
// The hours' settings, for the ones that follow the account.
export type DiarySettings = {
  getSetting(key: string): string | null;
  putSetting(key: string, value: string, updatedAt: number): Promise<void>;
};
const GOAL_KEY = 'diary.goal';

export type DiaryMeta = {
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string | null): Promise<void>;
};

const live = (list: readonly DiaryRow[]): DiaryRows => {
  const out: Record<string, DiaryRow> = {};
  for (const r of list) if (r.deletedAt === null) out[r.id] = r;
  return out;
};

export function createDiaryStore(local: DiaryLocal, meta: DiaryMeta, clock: () => number = Date.now, newId: () => string = newUuid, settings: DiarySettings | null = null): DiaryStore {
  // A stamp that is never the one before: two changes to a row in one millisecond are two.
  let last = 0;
  const now = () => (last = Math.max(clock(), last + 1));
  return createStore<DiaryState>((set, get) => {
    // Comments that have no words yet: on the page, in no storage.
    const fresh = new Map<string, DiaryRow>();
    const read = () => set({ rows: { ...Object.fromEntries(fresh), ...live(local.listDiary()) }, goal: readGoal(settings?.getSetting(GOAL_KEY) ?? null) });
    // The lines the diary names, for the rows they were read from.
    let named: { rows: DiaryRows; lines: Set<string> } | null = null;
    const put = (row: DiaryRow) => {
      // The local store holds a row as soon as it is put, so the page is right before the
      // device has written it down.
      void local.putDiary(row).catch(() => {});
      read();
    };
    const keep = (draft: DiaryDraft) => {
      set({ draft });
      const empty = draft.text === '' && draft.about === null && draft.title === null && draft.reopened === null;
      void meta.setMeta(DRAFT_KEY, empty ? null : JSON.stringify(draft)).catch(() => {});
    };
    const para = (id: string) => {
      const r = get().rows[id];
      return r && r.kind === 'para' ? r : null;
    };
    return {
      rows: live(local.listDiary()),
      draft: EMPTY_DRAFT,
      justLocked: null,
      goal: readGoal(settings?.getSetting(GOAL_KEY) ?? null),
      setGoal(words) {
        const goal = readGoal(String(Math.round(words)));
        set({ goal });
        void settings?.putSetting(GOAL_KEY, String(goal), now()).catch(() => {});
      },
      async load() {
        const kept = await meta.getMeta(DRAFT_KEY).catch(() => null);
        if (kept === null) return;
        try {
          set({ draft: cleanDraft(JSON.parse(kept)) });
        } catch {
          // What was kept cannot be read: the box starts empty.
        }
      },
      adopt: read,
      write(text, styles) {
        const draft = writeDraft(get().draft, text, now(), styles);
        if (draft === get().draft) return;
        // Once a word is typed the last paragraph is locked for good.
        if (get().justLocked !== null) set({ justLocked: null });
        keep(draft);
      },
      lock(tidy = false) {
        const { draft, rows } = get();
        const at = now();
        const row = lockDraft(draft, draft.reopened ?? newId(), at, tidy);
        if (!row) {
          // Opened again and emptied: the paragraph is gone, as an empty comment is.
          const old = draft.reopened === null ? undefined : rows[draft.reopened];
          if (old) put({ ...old, deletedAt: at, updatedAt: at });
          if (draft.reopened !== null) keep({ ...EMPTY_DRAFT, about: draft.about, title: draft.title });
          return null;
        }
        put(row);
        set({ justLocked: row.id });
        keep(EMPTY_DRAFT);
        return row.id;
      },
      settle(tidy = false) {
        return draftIdle(get().draft, clock()) ? get().lock(tidy) : null;
      },
      lockDoc(doc) {
        const { draft } = get();
        const at = now();
        const row = lockDraft({ ...draft, text: doc.text, styles: doc.styles }, draft.reopened ?? newId(), at);
        if (!row) return null;
        put(row);
        set({ justLocked: row.id });
        // What stays in the box is said next, with `write`: the references not used yet wait for it.
        const used = new Set(row.links.map((l) => l.line));
        keep({ ...EMPTY_DRAFT, refs: draft.refs.filter((r) => !used.has(r.line)) });
        return row.id;
      },
      log(line, did, to) {
        const at = now();
        put({ id: newId(), kind: 'note', at, text: logText(did, to), styles: {}, about: line, title: null, links: [], deletedAt: null, updatedAt: at });
      },
      watch(prev, changed) {
        const { rows } = get();
        if (named?.rows !== rows) named = { rows, lines: diaryLines(rows) };
        if (named.lines.size === 0) return;
        for (const r of changed) {
          if (!named.lines.has(r.id)) continue;
          for (const d of lineDids(prev[r.id], r, FOREVER)) get().log(r.id, d.did, d.to);
        }
      },
      reopen() {
        const { draft, justLocked, rows } = get();
        const row = justLocked === null ? undefined : rows[justLocked];
        if (!row || draft.text !== '' || draft.reopened !== null) return false;
        // Only the last one, and only while nothing was said about it.
        const paras = diaryParas(rows);
        if (paras[paras.length - 1]?.id !== row.id) return false;
        for (const id in rows) if (rows[id]!.about === row.id) return false;
        set({ justLocked: null });
        keep(reopenPara(row, now()));
        return true;
      },
      replyTo(id) {
        if (id !== null && !para(id)) return;
        keep({ ...get().draft, about: id });
      },
      titleDraft(title) {
        const said = title === null ? null : title.replace(/\s+/g, ' ').trim();
        keep({ ...get().draft, title: said });
      },
      title(id, title) {
        const row = para(id);
        if (!row) return;
        const next = titlePara(row, title, now());
        if (next !== row) put(next);
      },
      mention(at, lineText, line) {
        const res = putMention(get().draft, at, lineText, line);
        keep({ ...res.draft, at: res.draft.at || now() });
        return res.caret;
      },
      refDraft(from, to, line) {
        keep(putRef(get().draft, from, to, line));
      },
      link(id, from, to, line) {
        const row = para(id);
        if (!row) return;
        const next = linkPara(row, from, to, line, now());
        if (next !== row) put(next);
      },
      unlink(id, from) {
        const row = para(id);
        if (!row) return;
        const next = unlinkPara(row, from, now());
        if (next !== row) put(next);
      },
      addNote(paraId) {
        const at = now();
        const row: DiaryRow = { id: newId(), kind: 'note', at, text: '', styles: {}, about: paraId, title: null, links: [], deletedAt: null, updatedAt: at };
        // Not written down until it has words: an empty comment is none.
        fresh.set(row.id, row);
        read();
        return row.id;
      },
      setNote(id, text) {
        const row = get().rows[id];
        if (!row || row.kind !== 'note' || row.text.startsWith(LOG_MARK)) return;
        const at = now();
        const stored = !fresh.has(id);
        if (text.trim() === '') {
          fresh.delete(id);
          if (stored) put({ ...row, deletedAt: at, updatedAt: at });
          else read();
          return;
        }
        if (text === row.text && stored) return;
        fresh.delete(id);
        put({ ...row, text, updatedAt: at });
      },
    };
  });
}

// A store that lasts until the app closes: for a screen under test.
export function createStaticDiaryStore(clock?: () => number, newId?: () => string): DiaryStore {
  const kept = new Map<string, DiaryRow>();
  const meta = new Map<string, string>();
  return createDiaryStore(
    { listDiary: () => [...kept.values()], putDiary: async (row) => void kept.set(row.id, row) },
    { getMeta: async (key) => meta.get(key) ?? null, setMeta: async (key, value) => void (value === null ? meta.delete(key) : meta.set(key, value)) },
    clock,
    newId,
    { getSetting: (key) => meta.get(`setting.${key}`) ?? null, putSetting: async (key, value) => void meta.set(`setting.${key}`, value) },
  );
}

// A new line at the top of the Inbox with these words (words selected in the Diary: "create
// a new item from it"). One undo step of the pad's. Its id.
export function cmdDiaryItem(text: string): string {
  let id = '';
  applyAll((all, ctx) => {
    const res = insertAt(all, ctx, { parentId: null, afterId: null }, text.replace(/\s+/g, ' ').trim());
    id = res.newId;
    return res.rows;
  }, { label: 'cmdDiaryItem' });
  return id;
}
