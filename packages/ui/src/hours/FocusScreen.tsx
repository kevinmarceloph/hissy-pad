import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Dimensions, Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';

import { dayKey as dayViewKey, isBack, laterOrder, overdueHours, slotKey, slotProgress, slotsUndone, unscheduledCount } from '@hissypad/core';
import { dayDate, dayKey, dayOf, daySlots, dayTitle, fromDayKey, hourLabel, hourShown, shiftDay, slotState, summarize, type Slot, type SummaryHour } from '@hissypad/core/hours';
import { archivedInView, cmdAddAtTop, cmdDeleteDone, cmdSortBegin, dayNow, doneInView, laterShown, setArchivedShown, todayShown, usePad } from '@hissypad/state';
import { cmdFindForSlot, useAllCategories } from '@hissypad/state/hours';

import { CalendarIcon, Chevron, DayPicker } from './DayPicker';
import { DayStrip } from './DayStrip';
import { drawHours } from './drawn';
import { FindAddIcon, HostedLines, LaterLines, TodayLines, useHostedLines, useHourCurrent } from './HostedLines';
import { useBrand } from './host';
import type { HourCell } from './Mark';
import { useDay, useSync } from './provider';
import { PullIndicator, useRefreshControl } from './PullRefresh';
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

const STEP_SLOP = { top: 6, bottom: 8 };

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
// Top to bottom: the hour line (no list icon since 2026-12-03: the list of every hour,
// DayScreen, was deleted then), the hours before and after with the start of what each holds
// (above the strip since 2026-12-03), the day's hours as a strip of boxes (a tap on one
// goes to that hour, a drag along it shows each hour it passes, and a dot under a box says
// that hour has lines left to do), the hour's pad (its first line in a card, drawn
// by the host) with the lines done in it, and pinned at the bottom how the sync stands (the
// way to Today was there from 2026-12-04 to 2026-12-10; the nav has it). The day is changed from here too (Kevin, 2026-12-01
// and 2026-12-03): at the right of the date, a day back, the calendar and a day on; each
// keeps the hour. Over the pad float + (a new line in the hour) and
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
  useEffect(() => {
    if (stored !== day) void open(day);
  }, [stored, day, open]);
  const drawn = useMemo(
    () => drawHours(daySlots(day, start), stored === day ? byHour : {}, all, theme.palette, start),
    [day, start, stored, byHour, all, theme.palette],
  );
  const cells: Record<number, HourCell> = {};
  for (const h of drawn) cells[h.hour] = h.cell;
  const counted: SummaryHour[] = drawn.map((h) => ({ day: h.day, hour: h.hour, state: h.cell.state, category: h.says.category }));
  const summary = summarize(counted, day, now, categories, start);
  // The hours of the day that have passed with a line left behind: a dot under each one's
  // box (Kevin, 2026-12-10: past hours only, and a line being worked on is not left behind).
  const undone = useMemo(() => {
    const open = slotsUndone(all);
    return new Set(daySlots(day, start).filter((s) => slotState(s.day, s.hour, now) === 'past' && open.has(slotKey(s.day, s.hour))).map((s) => s.hour));
  }, [all, day, start, now]);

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

  return (
    <View style={[styles.screen, { backgroundColor: theme.paper }]}>
      <View style={styles.column}>
        <View style={styles.top}>
        {brand}
        <View
          role="heading"
          aria-level={1}
          aria-label={`${label}, ${when === date ? date : `${when}, ${date}`}`}
          style={[styles.head, brand ? styles.headRight : null]}>
          <Text style={[styles.hour, { color: isNow ? theme.accent : theme.ink }]}>{label}</Text>
          <View style={brand ? styles.whenRight : styles.when}>
            <Text numberOfLines={1} style={[styles.day, { color: theme.ink }]}>
              {when}
            </Text>
            <Text numberOfLines={1} style={[styles.date, { color: theme.inkSoft }]}>
              {under}
            </Text>
          </View>
        </View>
        {/* Another day, the same hour: a day back, the calendar, a day on, at the right of
            the date (Kevin, 2026-12-03). */}
        <View role="navigation" aria-label="Days" style={styles.days}>
          <Tap aria-label="Earlier day" onPress={() => stepDay(-1)} style={styles.dayButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Chevron color={theme.ink} />
          </Tap>
          <Tap
            aria-label="Pick a day"
            aria-expanded={calendar}
            onPress={() => setCalendar(!calendar)}
            style={[styles.dayButton, calendar && { backgroundColor: theme.paperRaised }]}
            activeStyle={{ backgroundColor: theme.paperRaised }}>
            <CalendarIcon color={theme.ink} />
          </Tap>
          <Tap aria-label="Later day" onPress={() => stepDay(1)} style={styles.dayButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Chevron color={theme.ink} forward />
          </Tap>
        </View>
        </View>

        {/* The hours before and after, right under the hour line and slim (Kevin,
            2026-11-29), over the strip since 2026-12-03: they are part of saying which hour
            this is, not of the pad. */}
        <View role="navigation" aria-label="Hours" style={styles.nav}>
          <Tap aria-label={`Previous hour, ${hourLabel(before.hour)}${says(before) ? `: ${says(before)}` : ''}`} onPress={() => go(before)} hitSlop={STEP_SLOP} style={styles.step} activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Chevron color={theme.inkSoft} />
            <Text style={[styles.small, { color: theme.inkSoft }]}>{hourLabel(before.hour)}</Text>
            <Text numberOfLines={1} style={[styles.small, styles.cut, { color: theme.inkQuiet }]}>
              {says(before)}
            </Text>
          </Tap>
          {!isNow && (
            <Tap aria-label="Back to the hour it is now" onPress={() => onGo(null)} hitSlop={STEP_SLOP} style={styles.nowLink} activeStyle={{ backgroundColor: theme.paperRaised }}>
              <Text style={[styles.small, { color: theme.accent, fontWeight: '700' }]}>Right now</Text>
            </Tap>
          )}
          <Tap aria-label={`Next hour, ${hourLabel(after.hour)}${says(after) ? `: ${says(after)}` : ''}`} onPress={() => go(after)} hitSlop={STEP_SLOP} style={[styles.step, styles.stepNext]} activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Text numberOfLines={1} style={[styles.small, styles.cut, styles.right, { color: theme.inkQuiet }]}>
              {says(after)}
            </Text>
            <Text style={[styles.small, { color: theme.inkSoft }]}>{hourLabel(after.hour)}</Text>
            <Chevron color={theme.inkSoft} forward />
          </Tap>
        </View>

        {/* The day at a glance (Kevin, 2026-12-01): a tap on a box goes to its hour, and a
            finger dragged along the strip shows each hour it passes. A dot under a box: that
            hour has a line still to do. */}
        <View style={styles.strip}>
          <DayStrip day={day} start={start} now={now} cells={cells} summary={summary} at={slot.hour} undone={undone} onHour={(to) => go(to)} />
        </View>

        <PullIndicator list={list} onRefresh={pulled} />
        <View style={styles.main} onLayout={column.onLayout}>
        <View style={[styles.main, column.list]}>
        <ScrollView ref={list} role="main" refreshControl={refreshControl} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.body, column.lines]}>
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
          <View style={styles.pad}>
            {/* A new hour is a new pad: its own done list, closed. */}
            <HostedLines key={slotKey(slot.day, slot.hour)} day={slot.day} hour={slot.hour} roomy />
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
          <View style={[styles.calendar, { backgroundColor: theme.paperRaised, borderColor: theme.line }]}>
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
export function TodayScreen() {
  const theme = useTheme();
  const name = 'Today';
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
  // Two tabs (Kevin, 2026-12-10): Today, and Later, what is not for today (reminders, later
  // days, recurring items). The tab is the screen's own, and follows the store when something
  // else opens Later or the day (a search hit on a template lands on Later's tab); the lines
  // under it ask the store for their view (TodayLines, LaterLines). Not read off the store
  // alone: those give the view back when they go, as React's strict mode makes them do once
  // on the way in. Later's number is its Now: the reminders that came.
  const [later, setLater] = useState(() => usePad.getState().later);
  useEffect(() => usePad.subscribe((s, was) => {
    if (laterShown(s) && !laterShown(was)) setLater(true);
    else if (todayShown(s) && !todayShown(was)) setLater(false);
  }), []);
  const all = usePad((s) => s.all);
  // Today's number is its lines still waiting for an hour (Kevin, 2026-12-10; on Hours' Today
  // button before).
  const waiting = useMemo(() => unscheduledCount(all, dayViewKey(today.day, today.start)), [all, today.day, today.start]);
  const came = useMemo(() => laterOrder(all, today.day).filter((r) => isBack(r, today.day) && !r.done).length, [all, today.day]);
  const tabs = (
    <View role="tablist" aria-label="Today or Later" style={[styles.tabs, { borderBottomColor: theme.rule }]}>
      <Tap role="tab" aria-selected={!later} aria-label={waiting > 0 ? `Today, ${waiting} to schedule` : 'Today'} onPress={() => setLater(false)} style={[styles.tab, !later && { borderBottomColor: theme.accent }]} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Text style={[styles.tabText, { color: later ? theme.inkSoft : theme.ink }, !later && styles.tabOn]}>Today{waiting > 0 ? `  ${waiting}` : ''}</Text>
      </Tap>
      <Tap role="tab" aria-selected={later} aria-label={came > 0 ? `Later, ${came} now` : 'Later'} onPress={() => setLater(true)} style={[styles.tab, later && { borderBottomColor: theme.accent }]} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Text style={[styles.tabText, { color: later ? theme.ink : theme.inkSoft }, later && styles.tabOn]}>Later{came > 0 ? `  ${came}` : ''}</Text>
      </Tap>
    </View>
  );
  const sortable = usePad((s) => todayShown(s) && Object.values(s.rows).some((r) => r.parentId === null && !r.done && !r.divider && r.text.trim() !== ''));
  const notes = (
    <>
          {/* Sort, on Today's tab (Kevin, 2026-12-10): the day's lines still open, one card at a
              time, as a pad's are. Each of Later's groups has its own at its heading. */}
          {!later && sortable && (
            <Tap aria-label="Sort today's lines, one at a time" onPress={() => cmdSortBegin({ kind: 'day' })} hitSlop={6} style={styles.note} activeStyle={{ backgroundColor: theme.paperRaised }}>
              <Text style={[styles.archivedText, { color: theme.inkQuiet }]}>Sort</Text>
            </Tap>
          )}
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
    </>
  );
  return (
    <View style={[styles.screen, { backgroundColor: theme.paper }]}>
      <View style={styles.column}>
        <View style={styles.top}>
          {brand}
          <View style={[styles.head, brand ? styles.headRight : null]}>
            <View style={brand ? styles.whenRight : styles.when}>
              <Text role="heading" aria-level={1} style={[styles.day, { color: theme.ink }, brand ? styles.right : null]}>
                {name}
              </Text>
              <Text numberOfLines={1} style={[styles.date, { color: theme.inkSoft }, brand ? styles.right : null]}>
                {dayDate(today.day)}
              </Text>
            </View>
          </View>
        </View>
        {tabs}
        {/* The notes' line, inside the tabs and flush right, as the pad has its own under its
            chips (Kevin, 2026-12-10; over the tabs before): it keeps its height when it is
            empty, so a note that comes or goes moves no line. */}
        <View testID="today-notes" style={styles.notes}>{notes}</View>
        <View style={styles.main} onLayout={column.onLayout}>
          <View style={[styles.main, column.list]}>
          <ScrollView ref={list} role="main" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets contentContainerStyle={[styles.body, column.lines]}>
            {later ? <LaterLines /> : <TodayLines />}
          </ScrollView>
          </View>
          {!busy && !later && (
            <View style={styles.floating} pointerEvents="box-none">
              {/* A new line at the top of the day, given the day with no hour (Kevin, 2026-12-08). */}
              <Tap aria-label="New line in Today" onPress={() => { cmdAddAtTop(); list.current?.scrollTo({ y: 0, animated: true }); }} style={[styles.round, { backgroundColor: theme.paperRaised, borderColor: theme.accent }]} activeStyle={{ backgroundColor: theme.paper }}>
                <Plus color={theme.accent} size={18} />
              </Tap>
            </View>
          )}
        </View>
      </View>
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

const styles = StyleSheet.create({
  // The pad's own note style at the top right ("Hide archived items", "Archive N completed").
  archivedText: { fontFamily: serif, fontSize: 13 },
  // Today's two notes, side by side under the tabs: the pad's status line (24pt, whatever it
  // holds), their words ending at the column's edge.
  notes: { height: 24, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', overflow: 'hidden', marginRight: -10 },
  note: { height: 24, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 4 },
  // Today | Later: the tab on screen is bold over an accent bar (not by color alone).
  tabs: { flexDirection: 'row', gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 4 },
  tab: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -StyleSheet.hairlineWidth },
  tabText: { fontFamily: serif, fontSize: SMALL + 1, lineHeight: 20, fontVariant: ['tabular-nums'] },
  tabOn: { fontWeight: '700' },
  screen: { flex: 1 },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: GUTTER },
  // The hour line: the hour large, the day beside it.
  head: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 4, borderRadius: 4 },
  hour: { fontFamily: serif, fontSize: 30, lineHeight: 38, fontWeight: '700', fontVariant: ['tabular-nums'] },
  when: { flexShrink: 1 },
  // With the app's name at the left (the phone): the row holds both, and the head is at the right.
  top: { flexDirection: 'row', alignItems: 'center' },
  headRight: { flex: 1, justifyContent: 'flex-end' },
  whenRight: { flexShrink: 1 },
  day: { fontFamily: serif, fontSize: SIZE, lineHeight: 22, fontWeight: '700' },
  date: { fontFamily: serif, fontSize: SMALL, lineHeight: 18 },
  back: { width: 28, alignItems: 'center' },
  // Room under the last control for the pad's toolbar and floating buttons.
  body: { paddingTop: 4, paddingBottom: 200 },
  pad: { paddingTop: 4, paddingBottom: 4 },
  strip: { paddingTop: 2, paddingBottom: 6 },
  // A day back, the calendar, a day on: at the right of the date.
  days: { flexDirection: 'row', alignItems: 'center', marginRight: -8 },
  dayButton: { width: 32, height: ROW, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  away: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 8 },
  calendar: {
    position: 'absolute', top: 58, right: GUTTER, zIndex: 9, width: 300, maxWidth: '100%', padding: 6, borderWidth: 1, borderRadius: 6,
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  main: { flex: 1 },
  // The round buttons over the pad, where the pad's own + is: on the web at the column's
  // right edge, 16px up (`.fab-add`); on the phone 12pt from the screen's edge and bottom
  // (8pt on a narrow one), out past the column's gutter (FloatingButtons).
  floating: { position: 'absolute', right: FLOAT_RIGHT, bottom: Platform.OS === 'web' ? 16 : 12, zIndex: 5, flexDirection: 'row', gap: 10 },
  round: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  bottom: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 6, gap: 4 },
  sync: { fontFamily: serif, fontSize: 12, lineHeight: 16, textAlign: 'center' },
  // One short line; hitSlop gives the taps their height back.
  nav: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 26, marginBottom: 2 },
  step: { flex: 1, minHeight: 26, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, borderRadius: 4 },
  stepNext: { justifyContent: 'flex-end' },
  cut: { flexShrink: 1 },
  right: { textAlign: 'right' },
  behind: { alignSelf: 'flex-start', minHeight: 26, justifyContent: 'center', paddingHorizontal: 4, marginBottom: 4, borderRadius: 4 },
  underline: { textDecorationLine: 'underline' },
  nowLink: { minHeight: 26, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 4 },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
});
