// A pad is a category (Kevin, 2026-12-09): a line's category is the pad or sub-pad it lives
// in, drawn as that pad's icon before the text. This is the list the apps read to draw it.
// Until that day a line carried one of Hours' categories on its own row; the column, Hours'
// list and its picker are gone.
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { lookKey, moveByEmoji, padLooks, type PadLook, type Rows } from '@hissypad/core';
import { lookCategory, type Category } from '@hissypad/core/hours';

import { dayNow, setClassifier, usePad } from '../store';

// ---- the list the pad draws from ----------------------------------------------------------

// Every pad and sub-pad with a look of its own (an icon, a color), as a category, by its
// row's id: whatever draws a category by id draws from here.
export const lineCategories = createStore(() => ({ list: [] as Category[], byId: {} as Record<string, Category> }));

let looks: PadLook[] = [];
const sameLooks = (a: PadLook[], b: PadLook[]) => a.length === b.length && a.every((l, i) => l.id === b[i]!.id && l.label === b[i]!.label && l.icon === b[i]!.icon && l.color === b[i]!.color);
function adoptLooks(all: Rows) {
  const next = padLooks(all);
  if (sameLooks(next, looks)) return;
  looks = next;
  const list = looks.map(lookCategory);
  lineCategories.setState({ list, byId: Object.fromEntries(list.map((c) => [c.id, c])) });
}
adoptLooks(usePad.getState().all);
usePad.subscribe((s, before) => {
  if (s.all !== before.all) adoptLooks(s.all);
});

// What a line's category is looked up by (core's lookKey): the pad or sub-pad that gives it
// its look, or null while it finds none.
export function useLookKey(id: string | null | undefined): string | null {
  return usePad((s) => (id ? lookKey(s.all, id) : null));
}

// A line's category as it is drawn: its pad's look, by the line's own id.
export function useLook(id: string | null | undefined): Category | undefined {
  return useLineCategory(useLookKey(id));
}

// ---- an emoji in front of a line is its pad -----------------------------------------------
// A pad's or a sub-pad's icon typed in front of a line moves the line there, with a reminder
// for now (core's moveByEmoji; the store holds the line on screen until it is let go of).

setClassifier((all, ctx, ids) => moveByEmoji(all, ctx, ids, dayNow().day));

// The category a line carries, or undefined while none (or not synced yet).
export function useLineCategory(id: string | null | undefined): Category | undefined {
  return useStore(lineCategories, (s) => (id ? s.byId[id] : undefined));
}

// Every category: the pads and sub-pads that have a look.
export function useAllCategories(): Category[] {
  return useStore(lineCategories, (s) => s.list);
}

// A category's icon and a space, to put before a name in a list that can only hold text (a
// select's options, the phone's menus); '' for none, or one with no icon.
export function categoryPrefix(id: string | null | undefined): string {
  const c = id ? lineCategories.getState().byId[id] : undefined;
  return c?.icon ? `${c.icon} ` : '';
}
