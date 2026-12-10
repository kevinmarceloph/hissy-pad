// Lines of the pad inside an hour. A line carries the slot it is assigned to (core/slot.ts);
// these are the commands the pad's toolbar and the Hours screen run on it. They go through
// the pad's own store, so each one is an undo step and syncs like any other edit.
import { daySlot, nightSlot, slotWithout, inTemplate, onRepeatDay, slotOnDay, slotHoursLabel, insertAt, isLive, isTemplate, parseRepeat, repeatSlot, restore, unarchiveTo, setRepeatSlot, setSlot, slotByPrefix, slotCovers, slotKey, slotLabel, slotLeftovers, slotLines, type NodeRow } from '@hissypad/core';
import { DAY_START_DEFAULT, dayOf } from '@hissypad/core/hours';

import { applyAll, archiveShown, setClassifier, usePad } from '../store';
import { hoursIfOpen } from './index';
import { batchSubtree, cmdUnarchive } from '../archive';
import { holdEditing, targets } from '../selection';

// An hour typed in front of a line puts it in that hour of the day on screen (core's
// hourprefix.ts), the day starting at Hours' day start (Kevin, 2026-11-27).
setClassifier((all, ctx, ids) => {
  const start = hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT;
  return slotByPrefix(all, ctx, ids, dayOf(new Date(), start), start);
}, 'hour');

// The pad's toolbar: put the selected lines (or the one being edited) in an hour, or take
// them out of theirs with null. Returns how many lines it was asked about.
export function cmdSetSlot(slot: string | null, ids: readonly string[] = targets()): number {
  // The whole table: the line may not be in the view (a new item's card shows only what is under it).
  // A recurring item's template is in no hour itself: its hours are its instances', kept in its rule.
  const start = hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT;
  const today = dayOf(new Date(), start);
  // An open hour lists its archived lines: they go to another hour, or out of this one, as
  // they are, still archived (Kevin, 2026-11-29).
  // In the Archive, a line given a day or an hour leaves it: it comes back alive at the top
  // of the pad it was in, with the slot (Kevin, 2026-12-01). Taking a slot off is an edit
  // like any other there, and the line stays archived.
  const leaving = archiveShown() && slot !== null;
  const archived = usePad.getState().slotId !== null || archiveShown();
  if (ids.length) {
    applyAll((table, ctx) => {
      const all = leaving ? unarchiveTo(table, ctx, ids) : table;
      let out = setSlot(all, ctx, ids.filter((id) => !isTemplate(all[id])), slot, archived);
      for (const id of ids) if (isTemplate(all[id])) out = setRepeatSlot(out, ctx, id, slot, today, start);
      // Hours set on a recurring item, or on a line under it, are that one's alone: the
      // template keeps the hours it was given (Kevin, 2026-12-03).
      return out;
    }, { label: 'cmdSetSlot' });
  }
  return ids.length;
}

// The slot the targets share, null when they have none or differ: what the picker opens on.
// "Out of this hour", in an open hour: the lines leave the hour and keep its day, with no
// hour (their other hours, if they have any). Outside an open hour it is "Not scheduled".
export function cmdOutOfHour(ids: readonly string[] = targets()): number {
  const hour = usePad.getState().slotId;
  if (hour === null) return cmdSetSlot(null, ids);
  const start = hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT;
  let n = 0;
  applyAll((all, ctx) => {
    let out = all;
    for (const id of ids) {
      const r = out[id];
      if (!r || isTemplate(r)) continue;
      out = setSlot(out, ctx, [id], slotWithout(r.slot, hour, start), true);
      n++;
    }
    return out;
  }, { label: 'cmdOutOfHour' });
  return n;
}

export function targetSlot(ids: readonly string[] = targets()): string | null {
  const { all } = usePad.getState();
  // A template's are the hours its next instance goes in (on today, for one whose next day
  // waits on the last being done).
  const today = dayOf(new Date(), hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT);
  const ofTemplate = (id: string) => {
    const rule = parseRepeat(all[id]!.repeat)!;
    return repeatSlot(rule, rule.next > today ? rule.next : today);
  };
  // The hours of a line under a template are of no day: the picker shows them on today.
  const start = hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT;
  const ofLine = (slot: string | null) => (onRepeatDay(slot) ? slotOnDay(slot, today, start) : slot);
  const slots = new Set(ids.map((id) => (isTemplate(all[id]) ? ofTemplate(id) : ofLine(all[id]?.slot ?? null))));
  return slots.size === 1 ? [...slots][0]! : null;
}

// A line found by search, put in this hour from the Hours screen. It may sit in any pad, so
// the whole table is the target; a line in another hour moves to this one.
export function cmdSlotPut(id: string, day: string, hour: number) {
  applyAll((all, ctx) => (isLive(all[id]) ? setSlot(all, ctx, [id], slotKey(day, hour)) : all), { label: 'cmdSlotPut' });
}

// Whether a line is already in an hour: the search that finds lines for an hour says so.
export function inSlot(id: string, slot: string): boolean {
  return slotCovers(usePad.getState().all[id]?.slot, slot);
}

// "Fresh start" on an hour (Kevin, 2026-11-27): every line put in it that is not crossed
// out leaves the hour and is marked with the dot of a line that came back (`fresh`), so it
// shows in its pad as something to place again. A line in other hours too keeps those.
// Crossed-out and archived lines stay: they are what the hour was. One undo step. Returns
// how many lines left.
// @deprecated since 2026-12-01 (Kevin, round 5): no screen offers it any more. Kept so a
// way back in needs no new code; take it out with `slotLeftovers` if none comes.
export function cmdSlotFresh(day: string, hour: number): number {
  const slot = slotKey(day, hour);
  // A line that leaves the hour keeps the day: it is still Today's, with no hour.
  const start = hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT;
  const left = slotLeftovers(usePad.getState().all, slot, start);
  if (left.length === 0) return 0;
  applyAll((all, ctx) => {
    let out = all;
    for (const { id, slot: rest } of slotLeftovers(all, slot, start)) {
      out = setSlot(out, ctx, [id], rest);
      out = { ...out, [id]: { ...out[id]!, fresh: true, updatedAt: ctx.now() } };
    }
    return out;
  }, { label: 'cmdSlotFresh' });
  return left.length;
}

// The archived mark on a line of an open hour: the line comes back where it was in its
// pad, with what was archived under it, as done or as open as it was. One whose parent is
// archived too has no place to come back to and goes to the top of its pad (cmdUnarchive).
export function cmdSlotUnarchive(id: string) {
  const { all } = usePad.getState();
  const row = all[id];
  if (!row || row.deletedAt === null) return;
  if (row.parentId !== null && !isLive(all[row.parentId])) return void cmdUnarchive([id]);
  applyAll((rows, ctx) => restore(rows, ctx, batchSubtree(rows, id)), { label: 'cmdSlotUnarchive' });
}

// The hour's search button: each app's own Search, opened to put the line found in the
// hour instead of going to it. The apps set the opener; the shared screen only asks.
let openFinder: ((slot: string) => void) | null = null;
export function setSlotFinder(open: ((slot: string) => void) | null) {
  openFinder = open;
}
export function cmdFindForSlot(day: string, hour: number) {
  holdEditing();
  openFinder?.(slotKey(day, hour));
}

// A new line typed into an hour: it goes to the top of Today, already assigned (Kevin,
// 2026-11-25: whichever pad is open, an item made for an hour is for today's list). The
// open pad takes it only while there is no Today yet. Returns its id ('' for blank text).
export function cmdSlotAdd(day: string, hour: number, text: string): string {
  const clean = text.trim();
  if (!clean) return '';
  let id = '';
  applyAll((all, ctx) => {
    // The Inbox (the root): Today is a view of the lines given to the day, not a pad.
    const made = insertAt(all, ctx, { parentId: null, afterId: null }, clean);
    id = made.newId;
    return setSlot(made.rows, ctx, [id], slotKey(day, hour));
  }, { label: 'cmdSlotAdd' });
  return id;
}

export function linesInSlot(day: string, hour: number): NodeRow[] {
  return slotLines(usePad.getState().all, slotKey(day, hour));
}

// The hour picker is a screen of each app's (the shared SlotPicker in packages/ui, in a
// dialog on web and a modal on the phone). The toolbar's "Hour…" action only asks for it.
// The lines are taken when the picker opens: the line being edited counts as selected, and
// the picker taking focus ends that edit before the answer comes back.
// A caller whose own menu may have ended the edit already (the phone's More) passes the
// lines it had when that menu opened.
// Opened for a setting (Sort's right side: where a card is scheduled), it has no lines: the
// answer goes to `onSetting`, and `setting` is passed so the app can word the picker for it.
let openPicker: ((ids: readonly string[], setting?: { value: string | null }) => void) | null = null;
let picked: string[] = [];
let onSetting: ((slot: string | null) => void) | null = null;
export function setSlotPickerOpener(open: ((ids: readonly string[], setting?: { value: string | null }) => void) | null) {
  openPicker = open;
}
export function cmdPickSlotSetting(value: string | null, onPick: (slot: string | null) => void) {
  if (!openPicker) return;
  picked = [];
  onSetting = onPick;
  openPicker([], { value });
}
// The lines the picker was opened on: its Repeat section works on the one, when there is one.
export function slotPickerLines(): readonly string[] {
  return picked;
}
export function cmdPickSlot(ids: readonly string[] = targets()) {
  if (ids.length === 0 || !openPicker) return;
  holdEditing();
  picked = [...ids];
  onSetting = null;
  openPicker(picked);
}

// What the picker's answer does, with the line the app shows afterwards.
export function cmdApplySlot(slot: string | null): string {
  if (onSetting) {
    const set = onSetting;
    onSetting = null;
    set(slot);
    return '';
  }
  const ids = picked.length ? picked : targets();
  // A recurring item's template is put in no hour: the hours are for the items made from it.
  // The same for the lines under one: their hours are for their copies.
  const templates = ids.length > 0 && ids.every((id) => inTemplate(usePad.getState().all, id));
  const n = cmdSetSlot(slot, ids);
  picked = [];
  if (templates) return slot === null ? 'Its copies come with no hour.' : `Each copy goes in ${slotHoursLabel(slot)} of its day.`;
  const lines = `${n} ${n === 1 ? 'line' : 'lines'}`;
  const today = dayOf(new Date(), hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT);
  if (slot !== null && nightSlot(slot)) return `${lines} ${n === 1 ? 'is' : 'are'} for ${slotLabel(slot, today)}.`;
  if (slot !== null && daySlot(slot)) return `${lines} ${n === 1 ? 'is' : 'are'} for ${slotLabel(slot, today)}, with no hour.`;
  return slot === null ? `Took ${lines} out of ${n === 1 ? 'its' : 'their'} hour.` : `Put ${lines} in ${slotLabel(slot, today, hoursIfOpen()?.day.getState().start ?? DAY_START_DEFAULT)}.`;
}
