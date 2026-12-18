import { useRef, type ComponentRef } from 'react';
import { Platform, StyleSheet, Text, View, type GestureResponderEvent, type ViewStyle } from 'react-native';

import { categoryShort } from '@hissypad/core/hours';
import { daySlots, hourLabel, slotState, type DayKey } from '@hissypad/core/hours';
import type { Summary } from '@hissypad/core/hours';

import { hourBox, Mark, type HourCell } from './Mark';
import { Tap } from './Tap';
import { serif, useTheme } from './theme';

type Props = {
  day: DayKey;
  // The hour the day starts at: the strip runs from it for 24 hours.
  start: number;
  now: Date;
  // Each hour as its box is drawn, by hour of the day.
  cells: Record<number, HourCell>;
  summary: Summary;
  // The hour on screen (the focus screen's), marked with a bar over its box. The hour the
  // clock is in has its bar under: where the bar is tells the two apart, not its color.
  at?: number | undefined;
  // The hours that have passed with a line left behind: a dot under the box (Kevin,
  // 2026-12-03; past hours only and no dot for a line being done since 2026-12-10). The hour
  // the clock is in has its bar there: a bar is "now", a dot is "not done".
  undone?: ReadonlySet<number> | undefined;
  // With this each box is a button for its hour, and a finger dragged along the strip passes
  // over the hours one by one (Kevin, 2026-12-01, round 7). `slot` is the calendar slot.
  // `scrub` is true while the finger is still down on its way across, false for a tap and
  // for the hour the finger is lifted on.
  onHour?: ((slot: { day: DayKey; hour: number }, scrub: boolean) => void) | undefined;
};

// How far a finger moves along the strip before it is a scrub and not a tap.
const SCRUB_AFTER = 6;
// Web only: the browser must not pan or select while a finger is dragged along the strip.
const NO_PAN = Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none' } as unknown as ViewStyle) : null;

// Web only, and it does nothing by itself: react-native-web's search for the node that a
// pressed box and the box now under the pointer share never tries the topmost node that
// takes touches (getLowestCommonAncestor stops one short). With the strip as that node, a
// quick drag that left its first box in one move was never offered to the strip, and the
// scrub did not start. One more such node above the strip, and the strip is found.
const ABOVE = { onStartShouldSetResponder: () => false };

const plural = (n: number) => (n === 1 ? 'hour' : 'hours');
const hours = (n: number) => `${n}h`;

// The day in words: how many of its hours are marked done, and the done hours by category.
// Nothing on screen says this (2026-11-23, Kevin: the strip alone, no text under it), so it
// is the strip's name for a screen reader.
export function stripWords(summary: Summary): string {
  const count =
    summary.elapsed === 0
      ? summary.done > 0
        ? `${summary.done} ${plural(summary.done)} done ahead of time.`
        : 'This day has not started.'
      : summary.done === 0
        ? 'No hour of this day is marked done yet.'
        : `${summary.elapsed - summary.open} of ${summary.elapsed} ${plural(summary.elapsed)} done.`;
  const parts = summary.byCategory.map(({ category, hours: n }) => `${categoryShort(category)} ${hours(n)}`);
  if (summary.untagged > 0) parts.push(`Untagged ${hours(summary.untagged)}`);
  if (summary.lost > 0) parts.push(`Lost ${hours(summary.lost)}`);
  if (summary.open > 0) parts.push(`Not done ${hours(summary.open)}`);
  return [count, parts.length ? `${parts.join('; ')}.` : ''].filter(Boolean).join(' ');
}

// The whole day at a glance: 24 boxes, from the day's start hour around the clock. A box
// is solid once its hour is done, an outline around a core while it is being done, a
// colored outline when something is in it, a thin grey one when it is empty, and an empty
// one with a cross when the hour was declared lost (see Mark). A bar under a box marks the hour in progress. Under it, only the four hour ticks.
// With `onHour` a tap on a box goes to its hour and a drag along the strip goes through them.
export function DayStrip({ day, start, now, cells, summary, at, undone, onHour }: Props) {
  const theme = useTheme();
  const marked = at !== undefined;
  const slots = daySlots(day, start);

  // Scrubbing: a drag along the boxes. A tap is each box's own; once the finger has moved
  // sideways the strip takes the touch, and says the hour under the finger each time it changes.
  const box = useRef<ComponentRef<typeof View>>(null);
  const frame = useRef({ x: 0, width: 0 });
  const from = useRef(0);
  const under = useRef<number | null>(null);
  const hourAt = (pageX: number) => {
    const { x, width } = frame.current;
    if (width <= 0) return null;
    return Math.min(slots.length - 1, Math.max(0, Math.floor(((pageX - x) / width) * slots.length)));
  };
  const say = (e: GestureResponderEvent, scrub: boolean) => {
    const i = hourAt(e.nativeEvent.pageX);
    if (i === null || (scrub && i === under.current)) return;
    under.current = i;
    onHour?.(slots[i]!, scrub);
  };
  const scrubbing = onHour
    ? {
        onStartShouldSetResponderCapture: (e: GestureResponderEvent) => {
          from.current = e.nativeEvent.pageX;
          under.current = null;
          box.current?.measure((_x, _y, width, _h, pageX) => (frame.current = { x: pageX, width }));
          return false;
        },
        onMoveShouldSetResponderCapture: (e: GestureResponderEvent) => Math.abs(e.nativeEvent.pageX - from.current) > SCRUB_AFTER,
        onResponderGrant: (e: GestureResponderEvent) => say(e, true),
        onResponderMove: (e: GestureResponderEvent) => say(e, true),
        onResponderRelease: (e: GestureResponderEvent) => say(e, false),
        onResponderTerminationRequest: () => false,
      }
    : null;

  return (
    <View {...(onHour ? ABOVE : null)}>
      <View ref={box} style={[styles.strip, onHour ? NO_PAN : null]} role={onHour ? 'group' : 'img'} aria-label={stripWords(summary)} {...scrubbing}>
        {slots.map((slot) => {
          const { hour } = slot;
          const state = slotState(slot.day, hour, now);
          const drawn = (
            <>
              {marked && <View style={[styles.now, hour === at && { backgroundColor: theme.ink }]} />}
              <Mark style={styles.cell} {...hourBox(cells[hour], theme.ink)} faint={state === 'future'} />
              {state === 'now' ? (
                <View style={[styles.under, { backgroundColor: theme.accent }]} />
              ) : (
                <View style={styles.under}>{undone?.has(hour) && <View style={[styles.dot, { backgroundColor: theme.accent }]} />}</View>
              )}
            </>
          );
          return onHour ? (
            <Tap key={hour} aria-label={`Go to ${hourLabel(hour)}${cells[hour]?.lost ? ', lost' : ''}${undone?.has(hour) ? ', lines left to do' : ''}`} aria-current={hour === at ? 'true' : undefined} onPress={() => onHour(slot, false)} hitSlop={{ top: 6, bottom: 6 }} style={styles.slot} activeStyle={{ opacity: 0.6 }}>
              {drawn}
            </Tap>
          ) : (
            <View key={hour} style={styles.slot}>
              {drawn}
            </View>
          );
        })}
      </View>
      <View style={styles.ticks}>
        {[0, 6, 12, 18].map((i) => hourLabel((start + i) % 24)).map((label) => (
          <Text key={label} style={[styles.tick, { color: theme.inkQuiet }]}>
            {label}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: 2 },
  slot: { flex: 1, gap: 2 },
  cell: { height: 22 },
  now: { height: 3, borderRadius: 1.5 },
  under: { height: 4, borderRadius: 2, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2 },
  ticks: { flexDirection: 'row', marginTop: 2 },
  tick: { flex: 1, fontFamily: serif, fontSize: 12, lineHeight: 16 },
});
