import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';

import { overdueHours, slotKey, slotProgress, slotsUndone } from '@hissypad/core';
import { dayDate, dayKey, dayOf, daySlots, dayTitle, fromDayKey, hourLabel, hourShown, shiftDay, slotState, summarize, type Slot, type SummaryHour } from '@hissypad/core/hours';
import { archivedInView, cmdAddAtTop, cmdDeleteDone, cmdSortBegin, dayNow, doneInView, laterNowCount, laterShown, setArchivedShown, todayShown, usePad, waitingCount } from '@hissypad/state';
import { cmdFindForSlot, useAllCategories } from '@hissypad/state/hours';

import { CalendarIcon, Chevron, DayPicker } from './DayPicker';
import { DayStrip } from './DayStrip';
import { drawHours } from './drawn';
import { FindAddIcon, HostedLines, LaterLines, TodayLines, useHostedLines, useHourCurrent } from './HostedLines';
import { useAddDrag, useBrand } from './host';
import type { HourCell } from './Mark';
import { useDay, useSync } from './provider';
import { PullIndicator, useRefreshControl } from './PullRefresh';
import { SortMark } from './SortMark';
import { Tap } from './Tap';
import { GUTTER, MAX_WIDTH, ROW, serif, SIZE, SMALL, useTheme } from './theme';

// The clock is a prop so tests can pin it; the app re-reads the real one every half
// minute, so the screen moves on to the next hour by itself.
const realClock = () => new Date();
function useNow(clock: () => Date): Date {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock()), 30_000);
    return () => clearInterval(timer);
  }, [clock]);
  return now;
}

// The calendar slot `by` hours from another, over midnight too.
function stepSlot(slot: Slot, by: number): Slot {
  const at = fromDayKey(slot.day);
  at.setHours(slot.hour + by);
  return { day: dayKey(at), hour: at.getHours() };
}
export const sameSlot = (a: Slot, b: Slot) => a.day === b.day && a.hour === b.hour;
export const slotNow = (now: Date): Slot => ({ day: dayKey(now), hour: now.getHours() });

// Web only: the list's scrollbar belongs at the window's edge, where a page's is, not at the
// column's, in the middle of a wide window (Kevin, 2026-12-10). So the list reaches out to the
// window's right edge (`--edge`, the stylesheet's: how far the column's text is from it),
// and its lines keep the column's width, measured, whether a scrollbar takes room or not.
const TO_EDGE = Platform.OS === 'web' ? ({ marginRight: 'calc(-1 * var(--edge, 0px))' } as unknown as ViewStyle) : null;
function useColumn(): { onLayout: ((e: LayoutChangeEvent) => void) | undefined; list: ViewStyle | null; lines: ViewStyle | null } {
  const [width, setWidth] = useState(0);
  if (Platform.OS !== 'web') return { onLayout: undefined, list: null, lines: null };
  return { onLayout: (e) => setWidth(e.nativeEvent.layout.width), list: TO_EDGE, lines: width > 0 ? { width } : null };
}

type Props = {
  // The hour on screen, a calendar slot; null follows the clock.
  at: Slot | null;
  clock?: (() => Date) | undefined;
  // Another hour (null: back to the one the clock is in).
  onGo(slot: Slot | null): void;
};

// Hours' home (Kevin, 2026-11-27, round 4: "focus mode"; 2026-12-01, round 5): one hour.
// Top to bottom: the hour line, which is the one control for where the screen is (Kevin,
// 2026-12-10): the hour between two arrows (an hour back, an hour on, over midnight too),
// those between two double arrows (a day back, a day on, the same hour), and
// beside it the day, a button for the calendar, which keeps the hour; then the day's hours as
// a strip of boxes (a tap on one goes to that hour, a drag along it shows each hour it
// passes, a dot under a box says that hour has lines left to do, and a cross in a box that the
// hour was declared lost: Kevin, 2026-12-19, from the line under a past hour's lines), the hour's pad (its
// first line in a card, drawn by the host; over it on another hour, the way back to the one
// the clock is in) with the lines done in it, and pinned at the bottom how the sync stands.
// Before that day the day had its own arrows and calendar at the right of the date, and the
// hours before and after were a line under it with the start of what each holds (still said
// in the arrows' labels). Over the pad float + (a new line in the hour) and
// find-then-add (a line from any pad for the hour; on the hour's empty card instead when no
// line is left to do). Pulling the pad down syncs.
export function FocusScreen({ at, clock = realClock, onGo }: Props) {
  const theme = useTheme();
  const now = useNow(clock);
  const start = useDay((s) => s.start);
  const all = usePad((s) => s.all);

  const current = slotNow(now);
  const slot = at ?? current;
  const isNow = sameSlot(slot, current);
  const label = hourLabel(slot.hour);
  // The day as Hours draws it: an hour before the day start belongs to the day before.
  const day = slot.hour < start ? shiftDay(slot.day, -1) : slot.day;
  const title = dayTitle(day, now, start);
  const date = dayDate(day);
  // What the hour line says beside the hour (Kevin, 2026-11-27): "Right now"; for another
  // hour of the day the clock is in, how far off it is ("2 hours ago", "In 3 hours"); for
  // an hour of another day, the day ("Yesterday", "Tomorrow", or its date).
  const at0 = fromDayKey(slot.day);
  at0.setHours(slot.hour);
  const from = fromDayKey(current.day);
  from.setHours(current.hour);
  const away = Math.round((at0.getTime() - from.getTime()) / 3_600_000);
  const hours = (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'}`;
  const when = isNow ? 'Right now' : title === 'Today' ? (away < 0 ? `${hours(-away)} ago` : `In ${hours(away)}`) : title;
  // Under it, the date; for a day far enough off that the line above is already its date,
  // how many days off it is, so the date is not said twice.
  const daysOff = Math.round((fromDayKey(day).getTime() - fromDayKey(dayOf(now, start)).getTime()) / 86_400_000);
  const under = when !== date ? date : daysOff < 0 ? `${-daysOff} days ago` : `In ${daysOff} days`;

  // What an hour beside this one holds, cut to a line: its first line.
  const says = (s: Slot) => {
    const { top, more } = slotProgress(all, slotKey(s.day, s.hour));
    return hourShown(top && { ...top, category: null }, more).title;
  };
  const before = stepSlot(slot, -1);
  const after = stepSlot(slot, 1);
  const go = (to: Slot) => onGo(sameSlot(to, slotNow(clock())) ? null : to);
  // Another day, the same hour. `slot` is a calendar slot and `day` the day as Hours draws
  // it, so an hour before the day start is on the calendar day after the one picked.
  const [calendar, setCalendar] = useState(false);
  const stepDay = (by: number) => go({ day: shiftDay(slot.day, by), hour: slot.hour });
  const pickDay = (to: string) => {
    setCalendar(false);
    go({ day: slot.hour < start ? shiftDay(to, 1) : to, hour: slot.hour });
  };
  // In the hour it is now: how many lines today's earlier hours left open (Kevin,
  // 2026-12-01). A hint, no list: a tap goes to the first of those hours, and Next sweeps on.
  const behind = isNow ? overdueHours(all, day, start, slotKey(slot.day, slot.hour)) : null;
  const firstBehind: Slot | null = behind?.first ? { day: behind.first.slice(0, 10), hour: Number(behind.first.slice(11, 13)) } : null;
  // On the phone: the app's name at the left of the first row, the hour at its right.
  const brand = useBrand();

  // The day's hours as boxes. What was written on the hours before 2026-11-27 (`byHour`)
  // is the day store's, which holds one day: this hour's, so the list the strip leads to
  // opens on the same day.
  const stored = useDay((s) => s.day);
  const open = useDay((s) => s.open);
  const byHour = useDay((s) => s.byHour);
  const categories = useAllCategories();
  // The day store starts on the day the clock is in with nothing read yet, so that day is
  // opened once too: a lost hour is one of its rows.
  const read = useRef(false);
  useEffect(() => {
    if (stored !== day || !read.current) void open(day);
    read.current = true;
  }, [stored, day, open]);
  const drawn = useMemo(
    () => drawHours(daySlots(day, start), stored === day ? byHour : {}, all, theme.palette, start),
    [day, start, stored, byHour, all, theme.palette],
  );
  const cells: Record<number, HourCell> = {};
  for (const h of drawn) cells[h.hour] = h.cell;
  const counted: SummaryHour[] = drawn.map((h) => ({ day: h.day, hour: h.hour, state: h.cell.state, category: h.says.category, lost: h.lost }));
  const summary = summarize(counted, day, now, categories, start);
  // The hours of the day that have passed with a line left behind: a dot under each one's
  // box (Kevin, 2026-12-10: past hours only, and a line being worked on is not left behind).
  const undone = useMemo(() => {
    const open = slotsUndone(all);
    return new Set(daySlots(day, start).filter((s) => slotState(s.day, s.hour, now) === 'past' && open.has(slotKey(s.day, s.hour))).map((s) => s.hour));
  }, [all, day, start, now]);

  // Lost Mode (Kevin, 2026-12-19): an hour that has passed can be declared lost, which draws
  // a cross in its box, and taken back; with lines in it or none (Kevin, 2026-12-23: an empty
  // hour only before). The one thing written on the hour's own row, so only once that day's
  // rows are the ones in hand.
  const dayReady = useDay((s) => s.status === 'ready');
  const save = useDay((s) => s.save);
  const here = drawn.find((h) => h.day === slot.day && h.hour === slot.hour);
  const lost =
    here && stored === day && dayReady && slotState(slot.day, slot.hour, now) === 'past'
      ? { on: here.lost, set: (on: boolean) => void save(slot.hour, { lost: on }) }
      : undefined;

  // Pulling the pad down syncs now, the pad's rows and the hours'.
  const sync = useSync();
  const refreshDay = useDay((s) => s.refresh);
  const pulled = async () => {
    await sync.syncNow();
    await refreshDay();
  };
  const refreshControl = useRefreshControl(pulled);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const column = useColumn();
  // While a line is being typed in or lines are selected, the host's toolbar and its own
  // floating buttons have the bottom of the screen.
  const busy = usePad((s) => s.editing !== null || s.selection.length > 0);
  // With no line left to do, the hour's empty card has the find button itself.
  // (A screen with no host editor draws no card, and keeps the button.)
  const hosted = useHostedLines() !== null;
  const findFloats = useHourCurrent(slotKey(slot.day, slot.hour)) || !hosted;

  // The one control for the hour and the day (Kevin, 2026-12-10; two before: the day's arrows
  // and calendar at the right of the date, and a line of the hours before and after under
  // it): the hour between two arrows, an hour back and an hour on, over midnight too; around
  // those, two double arrows, a day back and a day on with the same hour (Kevin, later the
  // same day); and the day, which is the button for the calendar.
  const stepper = (
    <View role="navigation" aria-label="Hours and days" style={[styles.stepper, brand ? styles.stepperWide : null]}>
      <Tap aria-label="Earlier day" onPress={() => stepDay(-1)} style={styles.stepButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <DoubleChevron color={theme.inkSoft} />
      </Tap>
      <Tap aria-label={`Previous hour, ${hourLabel(before.hour)}${says(before) ? `: ${says(before)}` : ''}`} onPress={() => go(before)} style={styles.stepButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Chevron color={theme.ink} />
      </Tap>
      <Text style={[styles.hour, brand ? styles.hourWide : null, { color: isNow ? theme.accent : theme.ink }]}>{label}</Text>
      <Tap aria-label={`Next hour, ${hourLabel(after.hour)}${says(after) ? `: ${says(after)}` : ''}`} onPress={() => go(after)} style={styles.stepButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Chevron color={theme.ink} forward />
      </Tap>
      <Tap aria-label="Later day" onPress={() => stepDay(1)} style={styles.stepButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <DoubleChevron color={theme.inkSoft} forward />
      </Tap>
    </View>
  );
  const dayButton = (
    <Tap
      aria-label="Pick a day"
      aria-expanded={calendar}
      onPress={() => setCalendar(!calendar)}
      style={[styles.dayButton, calendar && { backgroundColor: theme.paperRaised }]}
      activeStyle={{ backgroundColor: theme.paperRaised }}>
      <View style={styles.when}>
        <Text numberOfLines={1} style={[styles.day, { color: theme.ink }, brand ? styles.right : null]}>
          {when}
        </Text>
        <Text numberOfLines={1} style={[styles.date, { color: theme.inkSoft }, brand ? styles.right : null]}>
          {under}
        </Text>
      </View>
      <CalendarIcon color={theme.ink} />
    </Tap>
  );
  const heading = { role: 'heading' as const, 'aria-level': 1, 'aria-label': `${label}, ${when === date ? date : `${when}, ${date}`}` };

  return (
    <View style={[styles.screen, { backgroundColor: theme.paper }]}>
      <View style={styles.column}>
        {/* On the web the control is one row. On the phone the app's name has the left of the
            first row, which has no room for all of it: the day is at that row's right and the
            hour with its arrows is a row of its own under it, as wide as the screen. */}
        {brand ? (
          <View {...heading}>
            <View style={styles.top}>
              {brand}
              <View style={[styles.head, styles.headRight]}>{dayButton}</View>
            </View>
            {stepper}
          </View>
        ) : (
          <View style={styles.top}>
            <View {...heading} style={styles.head}>
              {stepper}
              {dayButton}
            </View>
          </View>
        )}

        {/* The day at a glance (Kevin, 2026-12-01): a tap on a box goes to its hour, and a
            finger dragged along the strip shows each hour it passes. A dot under a box: that
            hour has a line still to do. */}
        <View style={styles.strip}>
          <DayStrip day={day} start={start} now={now} cells={cells} summary={summary} at={slot.hour} undone={undone} onHour={(to) => go(to)} />
        </View>

        <PullIndicator list={list} onRefresh={pulled} />
        <View style={styles.main} onLayout={column.onLayout}>
        <View style={[styles.main, column.list]}>
        <ScrollView ref={list} role={MAIN} refreshControl={refreshControl} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.body, column.lines]}>
          {behind && firstBehind && behind.count > 0 && (
            <Tap
              aria-label={`${behind.count} open ${behind.count === 1 ? 'line' : 'lines'} in earlier hours today. Go to ${hourLabel(firstBehind.hour)}`}
              onPress={() => go(firstBehind)}
              hitSlop={6}
              style={styles.behind}
              activeStyle={{ backgroundColor: theme.paperRaised }}>
              <Text style={[styles.small, { color: theme.inkSoft }]}>
                {behind.count} open in earlier hours today, from <Text style={styles.underline}>{hourLabel(firstBehind.hour)}</Text>
              </Text>
            </Tap>
          )}
          {/* On another hour, the way back to the one the clock is in, where that hour has
              its hint of the earlier ones. */}
          {!isNow && (
            <Tap aria-label="Back to the hour it is now" onPress={() => onGo(null)} hitSlop={6} style={styles.behind} activeStyle={{ backgroundColor: theme.paperRaised }}>
              <Text style={[styles.small, { color: theme.accent, fontWeight: '700' }]}>Back to right now</Text>
            </Tap>
          )}
          <View style={styles.pad}>
            {/* A new hour is a new pad: its own done list, closed. */}
            <HostedLines key={slotKey(slot.day, slot.hour)} day={slot.day} hour={slot.hour} roomy lost={lost} />
          </View>
        </ScrollView>
        </View>
        {!busy && (
          <View style={styles.floating} pointerEvents="box-none">
            {findFloats && (
              <Tap aria-label="Find a line in a pad for this hour" onPress={() => cmdFindForSlot(slot.day, slot.hour)} style={[styles.round, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]} activeStyle={{ borderColor: theme.accent }}>
                <FindAddIcon color={theme.ink} />
              </Tap>
            )}
            {/* A new line at the top of the hour, as the pad's + does (Kevin, 2026-12-08). */}
            <Tap aria-label="New line in this hour" onPress={() => { cmdAddAtTop(); list.current?.scrollTo({ y: 0, animated: true }); }} style={[styles.round, { backgroundColor: theme.paperRaised, borderColor: theme.accent }]} activeStyle={{ backgroundColor: theme.paper }}>
              <Plus color={theme.accent} size={18} />
            </Tap>
          </View>
        )}
        </View>

        {/* Pinned under the pad: how the sync stands. The Today button that was here (Kevin,
            2026-12-04) is gone since 2026-12-10: its two numbers are on the nav's Today and
            Hours items and on the Today screen's tab. */}
        {!busy && (
          <View style={[styles.bottom, { borderTopColor: theme.rule }]}>
            <Text role="status" numberOfLines={1} style={[styles.sync, { color: theme.inkQuiet }]}>
              {sync.line}
            </Text>
          </View>
        )}

        {/* The calendar opens over the screen, under the hour line; a press outside closes it. */}
        {calendar && <Pressable aria-hidden onPress={() => setCalendar(false)} style={styles.away} />}
        {calendar && (
          <View style={[styles.calendar, brand ? styles.calendarRight : styles.calendarLeft, brand ? styles.calendarUnderName : null, { backgroundColor: theme.paperRaised, borderColor: theme.line }]}>
            <DayPicker day={day} today={dayOf(now, start)} onPick={pickDay} />
          </View>
        )}
      </View>
    </View>
  );
}


// Today, inside Hours (Kevin, 2026-12-04: the Today pad moved here from the row of pads, and
// took the place of the Unscheduled and Schedule screens): the day's own lines, then Hourly
// Items, Tonight and Leftovers (Future Dates and Recurring are Later's), each folded away or open.
// The host's own pad editor draws it, so every pad command works.
// `only`: the host has a way to Later beside Today's (the web's sidebar, Kevin, 2026-12-11),
// so this is one of the two alone, with no tabs, and the host says which.
export type TodayTab = 'today' | 'future' | 'remind';
export function TodayScreen({ only = null }: { only?: TodayTab | null }) {
  const theme = useTheme();
  const today = dayNow();
  // The same new-line button as the hour's, away while the host's toolbar has the bottom
  // of the screen.
  const busy = usePad((s) => s.editing !== null || s.selection.length > 0);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const column = useColumn();
  // The day's archived lines shown or hidden, at the top right (Kevin, 2026-12-03). Today's
  // own setting, apart from the hours' (Kevin, 2026-12-04).
  const archived = usePad((s) => (todayShown(s) ? archivedInView(s) : 0));
  const archivedShown = usePad((s) => s.dayArchivedShown);
  // "Archive N completed", as the pad has it (Kevin, 2026-12-04): every crossed-out line of
  // the day, the ones in a folded section too. Undo brings them back.
  const done = usePad((s) => (todayShown(s) ? doneInView(s) : 0));
  // A mode of its own (Kevin, 2026-12-04): no way back here. On the phone the first row is
  // the app's name at the left, as on its other screens, and the notes go under it.
  const brand = useBrand();
  const addDrag = useAddDrag();
  // Two tabs (Kevin, 2026-12-10): Today, and Later, what is not for today (reminders, later
  // days, recurring items). The tab is the screen's own, and follows the store when something
  // else opens Later or the day (a search hit on a template lands on Later's tab); the lines
  // under it ask the store for their view (TodayLines, LaterLines). Not read off the store
  // alone: those give the view back when they go, as React's strict mode makes them do once
  // on the way in. Later's number is its Now: the reminders that came.
  // Three since 2026-12-11 (Kevin: "Today/Future/Remind"): Later is two, Future (the lines
  // given to a later day, the recurring items) and Remind (the lines with a reminder).
  const [tab, setTab] = useState<TodayTab>(() => (usePad.getState().later ? usePad.getState().laterPart : 'today'));
  const on = only ?? tab;
  const later = on !== 'today';
  const name = only === 'future' ? 'Future' : only === 'remind' ? 'Remind' : 'Today';
  useEffect(() => usePad.subscribe((s, was) => {
    if (laterShown(s) && (!laterShown(was) || s.laterPart !== was.laterPart)) setTab(s.laterPart);
    else if (todayShown(s) && !todayShown(was)) setTab('today');
  }), []);
  const all = usePad((s) => s.all);
  // Today's number is its lines still waiting for an hour (Kevin, 2026-12-10; on Hours' Today
  // button before).
  const waiting = useMemo(() => waitingCount(all, today.day, today.start), [all, today.day, today.start]);
  const came = useMemo(() => laterNowCount(all, today.day), [all, today.day]);
  // The three share the row's whole width (Kevin, 2026-12-11).
  const TABS: { tab: TodayTab; label: string; n: number; said: string }[] = [
    { tab: 'today', label: 'Today', n: waiting, said: `${waiting} to schedule` },
    { tab: 'future', label: 'Future', n: 0, said: '' },
    { tab: 'remind', label: 'Remind', n: came, said: `${came} now` },
  ];
  const tabs = (
    <View role="tablist" aria-label="Today, Future or Remind" style={[styles.tabs, { borderBottomColor: theme.rule }]}>
      {TABS.map((t) => (
        <Tap key={t.tab} role="tab" aria-selected={on === t.tab} aria-label={t.n > 0 ? `${t.label}, ${t.said}` : t.label} onPress={() => setTab(t.tab)} style={[styles.tab, on === t.tab && { borderBottomColor: theme.accent }]} activeStyle={{ backgroundColor: theme.paperRaised }}>
          <Text numberOfLines={1} style={[styles.tabText, { color: on === t.tab ? theme.ink : theme.inkSoft }, on === t.tab && styles.tabOn]}>{t.label}{t.n > 0 ? `  ${t.n}` : ''}</Text>
        </Tap>
      ))}
    </View>
  );
  // (A template is no card: Future's Recurring lines do not count.)
  const sortable = usePad((s) => (todayShown(s) || laterShown(s)) && Object.values(s.rows).some((r) => r.parentId === null && !r.done && !r.repeat && r.text.trim() !== ''));
  const notes = (
    <>
          {archived > 0 && (
            <Tap aria-pressed={archivedShown} aria-label={archivedShown ? 'Hide archived items' : `Show ${archived} archived ${archived === 1 ? 'item' : 'items'}`} onPress={() => setArchivedShown(!archivedShown, 'day')} hitSlop={6} style={styles.note} activeStyle={{ backgroundColor: theme.paperRaised }}>
              <Text style={[styles.archivedText, { color: theme.inkQuiet }]}>{archivedShown ? 'Hide archived items' : `Show ${archived} archived`}</Text>
            </Tap>
          )}
          {done > 0 && (
            <Tap aria-label={`Archive ${done} completed`} onPress={() => { cmdDeleteDone(); }} hitSlop={6} style={styles.note} activeStyle={{ backgroundColor: theme.paperRaised }}>
              <Text style={[styles.archivedText, { color: theme.inkQuiet }]}>Archive {done} completed</Text>
            </Tap>
          )}
          {/* Sort, on each of the three tabs (Kevin, 2026-12-10: on Today's, the word "Sort";
              2026-12-16: the pads' icon, and Future and Remind too): the tab's lines still
              open, one card at a time, as a pad's are. Each section under a tab has its own
              at its heading. */}
          {sortable && (
            <Tap
              aria-label={on === 'future' ? "Sort Future's lines, one at a time" : on === 'remind' ? "Sort Remind's lines, one at a time" : "Sort today's lines, one at a time"}
              onPress={() => cmdSortBegin(on === 'future' ? { kind: 'future' } : on === 'remind' ? { kind: 'later' } : { kind: 'day' })}
              hitSlop={6}
              style={styles.note}
              activeStyle={{ backgroundColor: theme.paperRaised }}>
              <SortMark color={theme.inkSoft} />
            </Tap>
          )}
    </>
  );
  return (
    <View style={[styles.screen, { backgroundColor: theme.paper }]}>
      <View style={styles.column}>
        <View style={styles.top}>
          {brand}
          <View style={[styles.head, brand ? styles.headRight : styles.headFlush]}>
            <View style={styles.when}>
              <Text role="heading" aria-level={1} style={[styles.day, { color: theme.ink }, brand ? styles.right : null]}>
                {name}
              </Text>
              {(only === null || only === 'today') && (
                <Text numberOfLines={1} style={[styles.date, { color: theme.inkSoft }, brand ? styles.right : null]}>
                  {dayDate(today.day)}
                </Text>
              )}
            </View>
          </View>
        </View>
        {only ? <View style={[styles.rule, { borderBottomColor: theme.rule }]} /> : tabs}
        {/* The notes' line, inside the tabs and flush right, as the pad has its own under its
            chips (Kevin, 2026-12-10; over the tabs before): it keeps its height when it is
            empty, so a note that comes or goes moves no line. */}
        <View testID="today-notes" style={styles.notes}>{notes}</View>
        <View style={styles.main} onLayout={column.onLayout}>
          <View style={[styles.main, column.list]}>
          <ScrollView ref={list} role={MAIN} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.body, column.lines]}>
            {on === 'today' ? <TodayLines /> : <LaterLines part={on} />}
          </ScrollView>
          </View>
          {!busy && (
            <View style={styles.floating} pointerEvents="box-none">
              {/* A new line at the top of the day, given the day with no hour (Kevin, 2026-12-08);
                  in Remind, at the top of Now: a reminder for today; in Future, a line for tomorrow. Dragged onto the lines
                  where the host can carry it (Kevin, 2026-12-11; `useAddDrag`), it opens the
                  line where it is let go, with the when of the line before it or of the
                  section it was dropped at the top of. */}
              <Tap
                aria-label={on === 'future' ? 'New line in Future' : on === 'remind' ? 'New line in Remind' : 'New line in Today'}
                {...addDrag?.props}
                onPress={() => {
                  if (addDrag?.dragged()) return;
                  cmdAddAtTop();
                  if (!later) list.current?.scrollTo({ y: 0, animated: true });
                }}
                style={[styles.round, addDrag ? styles.carried : null, { backgroundColor: theme.paperRaised, borderColor: theme.accent }]}
                activeStyle={{ backgroundColor: theme.paper }}>
                <Plus color={theme.accent} size={18} />
              </Tap>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

// Two chevrons, for a day where one is an hour.
function DoubleChevron({ color, forward = false }: { color: string; forward?: boolean }) {
  return (
    <View style={[styles.double, forward ? styles.doubleOn : null]}>
      {[0, 1].map((n) => (
        <View key={n} style={{ width: 9, height: 9, borderColor: color, borderTopWidth: 1.5, borderLeftWidth: forward ? 0 : 1.5, borderRightWidth: forward ? 1.5 : 0, transform: [{ rotate: forward ? '45deg' : '-45deg' }], marginLeft: n ? -3 : 0 }} />
      ))}
    </View>
  );
}

// A plus, drawn with Views like the other icons here.
function Plus({ color, size }: { color: string; size: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size, height: 2, borderRadius: 1, backgroundColor: color }} />
      <View style={{ position: 'absolute', width: 2, height: size, borderRadius: 1, backgroundColor: color }} />
    </View>
  );
}

// The phone's pad keeps its floating buttons 12pt from the edge, 8 under 380pt wide.
const FLOAT_RIGHT = Platform.OS === 'web' ? 0 : -(GUTTER - (Dimensions.get('window').width < 380 ? 8 : 12));

// The screen's own landmark, where the host has none: the web's shell is a <main> already,
// and two of them leave a screen reader with no one main part to go to.
const MAIN = Platform.OS === 'web' ? undefined : 'main';

const styles = StyleSheet.create({
  // The pad's own note style at the top right ("Hide archived items", "Archive N completed").
  archivedText: { fontFamily: serif, fontSize: 13 },
  // Today's two notes, side by side under the tabs: the pad's status line (24pt, whatever it
  // holds), their words ending at the column's edge.
  notes: { height: 24, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', overflow: 'hidden', marginRight: -10 },
  note: { height: 24, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 4 },
  // Today | Future | Remind, each a third of the row: the tab on screen is bold over an accent bar (not by color alone).
  // Where the tabs' line is, on a screen that is Today or Later alone.
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 4 },
  tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 4 },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -StyleSheet.hairlineWidth },
  tabText: { fontFamily: serif, fontSize: SMALL + 1, lineHeight: 20, fontVariant: ['tabular-nums'] },
  tabOn: { fontWeight: '700' },
  screen: { flex: 1 },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: GUTTER },
  // The hour line: the hour large, the day beside it.
  head: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56, marginLeft: -6, borderRadius: 4 },
  // The hour between its two arrows.
  stepper: { flexDirection: 'row', alignItems: 'center' },
  // The two lean on each other; the shift puts the pair's middle in the button's.
  double: { flexDirection: 'row', alignItems: 'center', marginLeft: 4 },
  doubleOn: { marginLeft: -4 },
  // On the phone, a row of its own: the arrows at the two ends, the hour in the middle.
  stepperWide: { minHeight: 48 },
  hourWide: { flex: 1, textAlign: 'center' },
  stepButton: { width: 26, height: ROW, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  hour: { fontFamily: serif, fontSize: 30, lineHeight: 38, fontWeight: '700', fontVariant: ['tabular-nums'] },
  when: { flexShrink: 1 },
  // Today's name has no arrow before it, so it starts where the lines' column does (the hour
  // line's -6 is for its arrows).
  headFlush: { marginLeft: 0 },
  // With the app's name at the left (the phone): the row holds both, and the head is at the right.
  top: { flexDirection: 'row', alignItems: 'center' },
  // The row is as tall as the first row of the host's other screens (48pt on the phone), so the
  // name stays where it is from one mode to the next (it sat 4pt lower here until 2026-12-16).
  headRight: { flex: 1, justifyContent: 'flex-end', minHeight: 48 },
  calendarUnderName: { top: 50 },
  day: { fontFamily: serif, fontSize: SIZE, lineHeight: 22, fontWeight: '700' },
  date: { fontFamily: serif, fontSize: SMALL, lineHeight: 18 },
  back: { width: 28, alignItems: 'center' },
  // Room under the last control for the pad's toolbar and floating buttons.
  body: { paddingTop: 4, paddingBottom: 200 },
  pad: { paddingTop: 4, paddingBottom: 4 },
  strip: { paddingTop: 2, paddingBottom: 6 },
  // The day beside the hour, with the calendar's icon: one button.
  dayButton: { flexShrink: 1, minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, borderRadius: 4 },
  away: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 8 },
  calendar: {
    position: 'absolute', top: 58, zIndex: 9, width: 300, maxWidth: '100%', padding: 6, borderWidth: 1, borderRadius: 6,
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  // Under the day it was opened from: at the left on the web, at the right beside the app's name.
  calendarLeft: { left: GUTTER },
  calendarRight: { right: GUTTER },
  main: { flex: 1 },
  // The round buttons over the pad, where the pad's own + is: on the web at the column's
  // right edge, 16px up (`.fab-add`); on the phone 12pt from the screen's edge and bottom
  // (8pt on a narrow one), out past the column's gutter (FloatingButtons).
  floating: { position: 'absolute', right: FLOAT_RIGHT, bottom: Platform.OS === 'web' ? 16 : 12, zIndex: 5, flexDirection: 'row', gap: 10 },
  round: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  // The + while a host can carry it (the web): a drag on it is not a scroll, and selects nothing.
  carried: { touchAction: 'none', userSelect: 'none' } as unknown as ViewStyle,
  bottom: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 6, gap: 4 },
  sync: { fontFamily: serif, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  right: { textAlign: 'right' },
  behind: { alignSelf: 'flex-start', minHeight: 26, justifyContent: 'center', paddingHorizontal: 4, marginBottom: 4, borderRadius: 4 },
  underline: { textDecorationLine: 'underline' },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
});
