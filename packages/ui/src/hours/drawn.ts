import { comingRepeats, lookKey, padLooks, slotKey, slotProgress, type NodeRow, type Rows, type SlotCount } from '@hissypad/core';
import { lookCategory } from '@hissypad/core/hours';
import type { DayKey } from '@hissypad/core/hours';
import { hourLost, hourShown, shiftDay, type Entry, type HourShown } from '@hissypad/core/hours';

import type { HourCell } from './Mark';
import type { Theme } from './theme';

// One hour as a screen draws it.
export type DrawnHour = {
  // The calendar slot, never the day as drawn.
  day: DayKey;
  hour: number;
  // The line on top of the hour's list, and how many more of its own lines follow.
  top: NodeRow | undefined;
  more: number;
  // Its own lines, crossed out and open: the row says "1/3".
  count: SlotCount;
  // What its row says: the first line's words, category and state, or what an hour with
  // no lines falls back on (hourShown).
  says: HourShown;
  // Its box in a strip of hours.
  cell: HourCell;
  // The hour was declared lost and has no line of its own (hourLost).
  lost: boolean;
};

// Every hour of a day on the screen, from the pad's lines, their pads' looks and what is stored on the hour from before 2026-11-27 (`byHour`, by hour
// of the day; read only). The day screen and the hour picker both draw from this, so an
// hour looks the same in both.
export function drawHours(
  slots: readonly { day: DayKey; hour: number }[],
  byHour: Record<number, Entry>,
  all: Rows,
  palette: Theme['palette'],
  // The hour the day starts at. With it, an hour with nothing in it yet shows the recurring
  // item whose schedule falls on it (a day still to come has no instance of it yet).
  start?: number,
): DrawnHour[] {
  // The days of Hours the slots are in: an hour before the day start is the day before's.
  const coming = new Map<DayKey, Map<string, NodeRow>>();
  const comingAt = (day: DayKey, hour: number) => {
    if (start === undefined) return undefined;
    const on = hour < start ? shiftDay(day, -1) : day;
    let map = coming.get(on);
    if (!map) coming.set(on, (map = comingRepeats(all, on, start)));
    return map.get(slotKey(day, hour));
  };
  const looks = new Map(padLooks(all).map((l) => [l.id, lookCategory(l)]));
  return slots.map(({ day, hour }) => {
    const { top, more, count } = slotProgress(all, slotKey(day, hour));
    const lead = top ? undefined : comingAt(day, hour);
    // A line's category is its pad's look (lookKey), not a column of its own.
    const says = hourShown(top && { ...top, category: lookKey(all, top.id) }, more, byHour[hour], lead && { text: lead.text, category: lookKey(all, lead.id) });
    const category = looks.get(says.category ?? '');
    const lost = hourLost(byHour[hour], !!top);
    const cell: HourCell = {
      state: says.state,
      color: category ? palette[category.color] : null,
      icon: category?.icon || null,
      any: says.from !== null,
      lost,
    };
    return { day, hour, top, more, count, says, cell, lost };
  });
}
