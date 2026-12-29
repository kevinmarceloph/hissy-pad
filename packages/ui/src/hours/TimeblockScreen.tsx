import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BLOCK_INBOX, blockKnown, blockPad, blockPlace, blockPreview, blockSpan, dayBlocks, slotKey, stateOf, type BlockPreview, type BlockSlot, type NodeRow, type TimeBlock } from '@hissypad/core';
import { dayDate, dayKey, dayOf, daySlots, dayTitle, fromDayKey, hourLabel, shiftDay, type Category, type DayKey } from '@hissypad/core/hours';
import { cmdStepLine, tabList, usePad } from '@hissypad/state';
import { useAllCategories } from '@hissypad/state/hours';

import { CategoryBadge } from './CategoryBadge';
import { CalendarIcon, Chevron, DayPicker } from './DayPicker';
import { useBrand } from './host';
import { useBlocks, useDay } from './provider';
import { StateMark } from './StateMark';
import { Tap } from './Tap';
import { GUTTER, MAX_WIDTH, ROW, serif, SIZE, SMALL, useTheme, type Theme } from './theme';

// Timeblock (Kevin, 2026-12-28): the day as blocks of hours, each given to one pad, beside
// Hours. The main thing to do here is to give an hour to a pad; the block then shows the top
// of that pad as it is now. Hours in a row with the same pad are one block, as long as they
// run (core's timeblock.ts). The block the clock is in is drawn large at the top of the day;
// the rest of the day is listed under it, hour by hour, and an hour with no pad is a thin
// row that asks for one. An hour that is over is listed only if it had a block or lines.
//
// Nothing here edits a line's words: a block's name opens its pad, where they are edited.
// The ring before a line steps it on (to do, doing, done), as the sidebar's card does.

const realClock = () => new Date();
function useNow(clock: () => Date): Date {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock()), 30_000);
    return () => clearInterval(timer);
  }, [clock]);
  return now;
}

const sameSlot = (a: BlockSlot, b: BlockSlot) => a.day === b.day && a.hour === b.hour;
// The calendar slot an hour after another, over midnight too.
function nextSlot(slot: BlockSlot): BlockSlot {
  const at = fromDayKey(slot.day);
  at.setHours(slot.hour + 1);
  return { day: dayKey(at), hour: at.getHours() };
}
const keyOf = (s: BlockSlot) => slotKey(s.day, s.hour);
const hoursSaid = (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'}`;
// "1 hr 40 min", "40 min", "2 hr".
function leftSaid(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 ? `${h} hr` : '', m > 0 || h === 0 ? `${m} min` : ''].filter(Boolean).join(' ');
}
// How many lines a block shows before "+N more": more for a longer block, most for the one
// the clock is in.
const shownFor = (hours: number, now: boolean) => (now ? 7 : Math.min(1 + 2 * hours, 7));

type Place = { place: string; name: string; look: Category | undefined };
type When = 'past' | 'now' | 'future';

type Props = {
  clock?: () => Date;
  // Opens a block's pad (null: the Inbox). Without it a block's name is not a button.
  onPad?: (pad: string | null) => void;
};

export function TimeblockScreen({ clock = realClock, onPad }: Props) {
  const theme = useTheme();
  const now = useNow(clock);
  const brand = useBrand();
  const start = useDay((s) => s.start);
  const byHour = useBlocks((s) => s.byHour);
  const give = useBlocks((s) => s.give);
  const all = usePad((s) => s.all);
  const categories = useAllCategories();

  const today = dayOf(now, start);
  // The day on screen: today until another is picked, and today again when it is picked.
  const [picked, setPicked] = useState<DayKey | null>(null);
  const day = picked ?? today;
  const goDay = (to: DayKey) => {
    setPicking(null);
    setCalendar(false);
    setPicked(to === today ? null : to);
  };
  const [calendar, setCalendar] = useState(false);
  // The block whose list of pads is open, by its first hour's slot.
  const [picking, setPicking] = useState<string | null>(null);

  const places: Place[] = useMemo(() => {
    const looks = new Map(categories.map((c) => [c.id, c]));
    return tabList(all).map((p) => ({ place: blockPlace(p.id), name: p.name, look: p.id ? looks.get(p.id) : undefined }));
  }, [all, categories]);
  const placeOf = (place: string): Place => places.find((p) => p.place === place) ?? { place, name: place === BLOCK_INBOX ? 'Inbox' : all[place]?.text || 'Untitled pad', look: categories.find((c) => c.id === place) };

  const slots = useMemo(() => daySlots(day, start), [day, start]);
  const blocks = useMemo(() => dayBlocks(byHour, slots, (place) => blockKnown(all, place)), [byHour, slots, all]);
  const current: BlockSlot = { day: dayKey(now), hour: now.getHours() };
  const at = slots.findIndex((s) => sameSlot(s, current));
  const whenOf = (block: TimeBlock): When => {
    if (at < 0) return day < today ? 'past' : 'future';
    const first = slots.findIndex((s) => sameSlot(s, block.slots[0]!));
    return first > at ? 'future' : first + block.slots.length - 1 < at ? 'past' : 'now';
  };
  const lastOfDay = slots[slots.length - 1]!;

  const rows = blocks
    .map((block) => ({ block, when: whenOf(block), preview: blockPreview(all, block, today) }))
    // An hour that is over and was given to nothing is only listed for the lines put in it.
    .filter((r) => r.block.place !== null || r.when !== 'past' || r.preview.scheduled.length > 0);
  const nowRow = rows.find((r) => r.when === 'now' && r.block.place !== null);
  // With a block the clock is in, that one is the card at the top, and the list under it is
  // what is still to come and then what is over. With none the day is one list, in order.
  type Row = (typeof rows)[number];
  const ahead = rows.filter((r) => r !== nowRow && r.when !== 'past');
  const over = rows.filter((r) => r.when === 'past');
  const listed: (Row | { heading: string })[] = nowRow
    ? [...(ahead.length > 0 ? [{ heading: 'Rest of the day' }, ...ahead] : []), ...(over.length > 0 ? [{ heading: 'Earlier' }, ...over] : [])]
    : rows;
  const planned = blocks.reduce((n, b) => n + (b.place !== null ? b.slots.length : 0), 0);

  const pick = (block: TimeBlock, place: string | null) => {
    setPicking(null);
    // The block the clock is in changes from this hour on: the hours of it that are over stay.
    const from = whenOf(block) === 'now' ? block.slots.filter((s) => slots.findIndex((x) => sameSlot(x, s)) >= at) : block.slots;
    void give(from, place);
  };
  const longer = (block: TimeBlock) => void give([nextSlot(block.slots[block.slots.length - 1]!)], block.place);
  const shorter = (block: TimeBlock) => void give([block.slots[block.slots.length - 1]!], null);
  const endEarly = (block: TimeBlock) => void give(block.slots.filter((s) => slots.findIndex((x) => sameSlot(x, s)) > at), null);
  const canGrow = (block: TimeBlock) => !sameSlot(block.slots[block.slots.length - 1]!, lastOfDay);

  const chips = (block: TimeBlock) => (
    <View role="group" aria-label="Which pad?" style={[styles.chips, { borderColor: theme.accent, backgroundColor: theme.accentSoft }]}>
      {places.map((p) => (
        <Tap key={p.place} aria-label={p.name} aria-pressed={block.place === p.place} onPress={() => pick(block, p.place)} style={[styles.chip, { borderColor: block.place === p.place ? theme.ink : theme.rule, backgroundColor: theme.paperRaised }]} activeStyle={{ backgroundColor: theme.paper }}>
          {p.look && <CategoryBadge category={p.look} size={18} />}
          <Text numberOfLines={1} style={[styles.small, { color: theme.ink }, block.place === p.place && styles.bold]}>{p.name}</Text>
        </Tap>
      ))}
      {block.place !== null && (
        <Tap aria-label="No pad" onPress={() => pick(block, null)} style={[styles.chip, { borderColor: theme.rule, backgroundColor: theme.paperRaised }]} activeStyle={{ backgroundColor: theme.paper }}>
          <Text style={[styles.small, { color: theme.inkSoft }]}>No pad</Text>
        </Tap>
      )}
      <Tap aria-label="Cancel" onPress={() => setPicking(null)} style={styles.chipPlain} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Text style={[styles.small, styles.underline, { color: theme.inkSoft }]}>Cancel</Text>
      </Tap>
    </View>
  );

  const title = dayTitle(day, now, start);
  const date = dayDate(day);
  const dayControl = (
    <View style={styles.dayControl}>
      <Tap aria-label="Earlier day" onPress={() => goDay(shiftDay(day, -1))} style={styles.stepButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Chevron color={theme.ink} />
      </Tap>
      <Tap aria-label="Pick a day" aria-expanded={calendar} onPress={() => setCalendar(!calendar)} style={[styles.dayButton, calendar && { backgroundColor: theme.paperRaised }]} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <View>
          <Text numberOfLines={1} style={[styles.day, { color: theme.ink }]}>{title}</Text>
          {title !== date && <Text numberOfLines={1} style={[styles.date, { color: theme.inkSoft }]}>{date}</Text>}
        </View>
        <CalendarIcon color={theme.ink} />
      </Tap>
      <Tap aria-label="Later day" onPress={() => goDay(shiftDay(day, 1))} style={styles.stepButton} activeStyle={{ backgroundColor: theme.paperRaised }}>
        <Chevron color={theme.ink} forward />
      </Tap>
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: theme.paper }]}>
      <View style={styles.column}>
        {/* On the phone the row starts with the app's name and is as tall as every other
            screen's first row there, so the name does not move between modes. */}
        <View style={[styles.top, brand ? styles.topBrand : null]}>
          {brand ?? (
            <Text role="heading" aria-level={1} style={[styles.title, { color: theme.ink }]}>Timeblock</Text>
          )}
          <View style={styles.topRight}>{dayControl}</View>
        </View>
        {/* With the app's name in the first row (the phone) the screen's own name is here. */}
        <View style={styles.countRow}>
          {brand ? <Text role="heading" aria-level={1} style={[styles.small, styles.bold, { color: theme.ink }]}>Timeblock</Text> : null}
          <Text numberOfLines={1} style={[styles.small, styles.grow, { color: theme.inkSoft }]}>
            {planned === 0 ? 'No hour of this day is given to a pad yet.' : `${hoursSaid(planned)} given to a pad.`}
          </Text>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {nowRow && (
            <NowCard
              theme={theme}
              block={nowRow.block}
              preview={nowRow.preview}
              place={placeOf(nowRow.block.place!)}
              left={(slots.findIndex((s) => sameSlot(s, nowRow.block.slots[nowRow.block.slots.length - 1]!)) - at + 1) * 60 - now.getMinutes()}
              ahead={nowRow.block.slots.some((s) => slots.findIndex((x) => sameSlot(x, s)) > at)}
              picking={picking === keyOf(nowRow.block.slots[0]!)}
              chips={chips(nowRow.block)}
              onPick={() => setPicking(keyOf(nowRow.block.slots[0]!))}
              onLonger={canGrow(nowRow.block) ? () => longer(nowRow.block) : null}
              onEnd={() => endEarly(nowRow.block)}
              onPad={onPad}
            />
          )}

          {listed.map((item) => {
            if ('heading' in item) {
              return <Text key={item.heading} role="heading" aria-level={2} style={[styles.heading, { color: theme.inkSoft }]}>{item.heading}</Text>;
            }
            const { block, when, preview } = item;
            const key = keyOf(block.slots[0]!);
            const span = blockSpan(block, hourLabel);
            const open = picking === key;
            if (block.place === null) {
              return (
                <View key={key} style={styles.row}>
                  <TimeColumn theme={theme} from={span.from} to={null} hours={1} now={when === 'now'} />
                  <View style={styles.rowBody}>
                    {open ? chips(block) : when === 'past' ? null : (
                      <Tap aria-label={`Pick a pad for ${span.from}`} onPress={() => setPicking(key)} style={[styles.empty, { borderColor: when === 'now' ? theme.accent : theme.line }]} activeStyle={{ backgroundColor: theme.paperRaised }}>
                        <Text style={[styles.small, { color: theme.inkSoft }]}>+ Pick a pad for this hour</Text>
                      </Tap>
                    )}
                    {preview.scheduled.length > 0 && (
                      <View style={styles.loose}>
                        <Lines theme={theme} rows={preview.scheduled} max={3} dim={when === 'past'} />
                      </View>
                    )}
                  </View>
                </View>
              );
            }
            const place = placeOf(block.place);
            const isNow = when === 'now';
            return (
              <View key={key} style={styles.row}>
                <TimeColumn theme={theme} from={span.from} to={span.to} hours={span.hours} now={isNow} />
                <View style={styles.rowBody}>
                  <View
                    role="group"
                    aria-label={`${place.name}, ${span.from}${span.to ? ` to ${span.to}, ${hoursSaid(span.hours)}` : ''}${isNow ? ', now' : ''}`}
                    style={[styles.card, { backgroundColor: theme.paperRaised, borderColor: isNow ? theme.accent : theme.rule }, isNow && styles.cardNow, when === 'past' && styles.cardPast]}>
                    <View style={styles.cardHead}>
                      <PadName theme={theme} place={place} onPad={onPad} />
                      <Text numberOfLines={1} style={[styles.small, styles.grow, { color: theme.inkSoft }]}>{summary(preview, when)}</Text>
                      {isNow && <Text style={[styles.tag, { color: theme.accent }]}>NOW</Text>}
                    </View>
                    <BlockLines theme={theme} preview={preview} when={when} max={shownFor(span.hours, false)} />
                    {open ? chips(block) : (
                      <View style={styles.actions}>
                        {when !== 'past' && canGrow(block) && <Link theme={theme} label="Longer" a11y={`Make the ${place.name} block an hour longer`} onPress={() => longer(block)} />}
                        {when !== 'past' && span.hours > 1 && <Link theme={theme} label="Shorter" a11y={`Make the ${place.name} block an hour shorter`} onPress={() => shorter(block)} />}
                        <Link theme={theme} label="Change pad" a11y={`Change the pad of the ${span.from} block`} onPress={() => setPicking(key)} />
                      </View>
                    )}
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>

        {calendar && <Pressable aria-hidden onPress={() => setCalendar(false)} style={styles.away} />}
        {calendar && (
          <View style={[styles.calendar, { backgroundColor: theme.paperRaised, borderColor: theme.line }]}>
            <DayPicker day={day} today={today} onPick={goDay} />
          </View>
        )}
      </View>
    </View>
  );
}

// What a block says beside its pad's name.
function summary(preview: BlockPreview, when: When): string {
  const open = preview.scheduled.filter((r) => !r.done).length + (when === 'past' ? 0 : preview.lines.length);
  const done = preview.scheduled.filter((r) => r.done).length + preview.done.length;
  if (when === 'past') return done > 0 ? `${done} done` : 'Over';
  return [open > 0 ? `${open} to do` : 'Nothing to do', done > 0 ? `${done} done` : ''].filter(Boolean).join(' · ');
}

function TimeColumn({ theme, from, to, hours, now }: { theme: Theme; from: string; to: string | null; hours: number; now: boolean }) {
  return (
    <View style={styles.time}>
      <Text style={[styles.timeFrom, { color: now ? theme.accent : theme.ink }]}>{from}</Text>
      {to && <Text style={[styles.timeTo, { color: theme.inkSoft }]}>to {to}</Text>}
      {to && <Text style={[styles.timeTo, { color: theme.inkSoft }]}>{hoursSaid(hours)}</Text>}
    </View>
  );
}

function PadName({ theme, place, large = false, onPad }: { theme: Theme; place: Place; large?: boolean; onPad: Props['onPad'] }) {
  const inner = (
    <>
      {place.look && <CategoryBadge category={place.look} size={large ? 28 : 20} />}
      <Text numberOfLines={1} style={[large ? styles.nameLarge : styles.name, { color: theme.ink }]}>{place.name}</Text>
    </>
  );
  if (!onPad) return <View style={styles.padName}>{inner}</View>;
  return (
    <Tap aria-label={`Open ${place.name}`} onPress={() => onPad(blockPad(place.place))} style={styles.padName} activeStyle={{ backgroundColor: theme.paper }}>
      {inner}
    </Tap>
  );
}

function Link({ theme, label, a11y, onPress }: { theme: Theme; label: string; a11y: string; onPress: () => void }) {
  return (
    <Tap aria-label={a11y} onPress={onPress} style={styles.link} activeStyle={{ backgroundColor: theme.paper }}>
      <Text style={[styles.small, styles.underline, { color: theme.inkSoft }]}>{label}</Text>
    </Tap>
  );
}

// A block's lines: the ones given to its hours first, then the top of its pad (for a block
// that is over, what was crossed out in it instead), cut to `max` with the rest counted.
function BlockLines({ theme, preview, when, max, large = false }: { theme: Theme; preview: BlockPreview; when: When; max: number; large?: boolean }) {
  const rows = [...preview.scheduled, ...(when === 'past' ? preview.done : preview.lines)];
  if (rows.length === 0) return null;
  return <Lines theme={theme} rows={rows} max={max} dim={when === 'past'} large={large} />;
}

function Lines({ theme, rows, max, dim = false, large = false }: { theme: Theme; rows: NodeRow[]; max: number; dim?: boolean; large?: boolean }) {
  const shown = rows.slice(0, max);
  const more = rows.length - shown.length;
  return (
    <View style={styles.lines}>
      {shown.map((r, i) => {
        const state = stateOf(r);
        const over = state === 'done' || state === 'cancelled';
        const first = large && i === 0 && !over;
        const mark = <StateMark state={state} color={over || dim ? theme.inkQuiet : theme.ink} large={first} />;
        return (
          <View key={r.id} style={styles.line}>
            {over ? <View style={styles.mark}>{mark}</View> : (
              <Tap aria-label={`${state === 'doing' ? 'Cross out' : 'Start'}: ${r.text}`} onPress={() => void cmdStepLine(r.id)} hitSlop={8} style={styles.mark} activeStyle={{ backgroundColor: theme.paper }}>
                {mark}
              </Tap>
            )}
            <Text numberOfLines={2} style={[first ? styles.lineFirst : styles.lineText, { color: over ? theme.inkQuiet : dim ? theme.inkSoft : theme.ink }, over && styles.struck, state === 'doing' && styles.bold]}>
              {r.text.trim() || 'Untitled'}
            </Text>
          </View>
        );
      })}
      {more > 0 && <Text style={[styles.small, styles.more, { color: theme.inkSoft }]}>+{more} more</Text>}
    </View>
  );
}

// The block the clock is in, large: its pad, how long is left of it, and the top of the pad.
function NowCard({ theme, block, preview, place, left, ahead, picking, chips, onPick, onLonger, onEnd, onPad }: {
  theme: Theme; block: TimeBlock; preview: BlockPreview; place: Place; left: number; ahead: boolean; picking: boolean; chips: ReactNode;
  onPick: () => void; onLonger: (() => void) | null; onEnd: () => void; onPad: Props['onPad'];
}) {
  const span = blockSpan(block, hourLabel);
  const total = span.hours * 60;
  const part = Math.max(0, Math.min(1, (total - left) / total));
  const until = span.to ?? hourLabel((block.slots[0]!.hour + 1) % 24);
  return (
    <View role="region" aria-label={`Now: ${place.name}`} style={[styles.now, { backgroundColor: theme.paperRaised, borderColor: theme.accent }]}>
      <Text style={[styles.tag, { color: theme.accent }]}>NOW · {span.from.toUpperCase()} TO {until.toUpperCase()}</Text>
      <PadName theme={theme} place={place} large onPad={onPad} />
      <View style={styles.progress}>
        <View aria-hidden style={[styles.bar, { backgroundColor: theme.accentSoft }]}>
          <View style={[styles.barDone, { backgroundColor: theme.accent, width: `${Math.round(part * 100)}%` }]} />
        </View>
        <Text style={[styles.small, { color: theme.inkSoft }]}>{leftSaid(Math.max(0, left))} left{span.hours > 1 ? ` of ${hoursSaid(span.hours)}` : ''}</Text>
      </View>
      <BlockLines theme={theme} preview={preview} when="now" max={shownFor(span.hours, true)} large />
      {preview.scheduled.length + preview.lines.length === 0 && <Text style={[styles.small, { color: theme.inkSoft }]}>Nothing left to do in this pad.</Text>}
      {picking ? chips : (
        <View style={styles.buttons}>
          {onLonger && (
            <Tap aria-label="Keep going an hour" onPress={onLonger} style={[styles.button, { backgroundColor: theme.ink, borderColor: theme.ink }]}>
              <Text style={[styles.buttonText, { color: theme.paper }]}>Keep going an hour</Text>
            </Tap>
          )}
          <Tap aria-label="Switch pad" onPress={onPick} style={[styles.button, { borderColor: theme.line }]} activeStyle={{ backgroundColor: theme.paper }}>
            <Text style={[styles.buttonText, { color: theme.ink }]}>Switch pad</Text>
          </Tap>
          {ahead && (
            <Tap aria-label="End early" onPress={onEnd} style={[styles.button, { borderColor: theme.line }]} activeStyle={{ backgroundColor: theme.paper }}>
              <Text style={[styles.buttonText, { color: theme.ink }]}>End early</Text>
            </Tap>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: GUTTER },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  topBrand: { minHeight: 48 },
  topRight: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end' },
  title: { fontFamily: serif, fontSize: 30, lineHeight: 38, fontWeight: '700' },
  dayControl: { flexDirection: 'row', alignItems: 'center', marginRight: -6 },
  stepButton: { width: 32, height: ROW, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  dayButton: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderRadius: 4 },
  day: { fontFamily: serif, fontSize: SIZE, lineHeight: 22, fontWeight: '700', textAlign: 'right' },
  date: { fontFamily: serif, fontSize: SMALL, lineHeight: 18, textAlign: 'right' },
  countRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingBottom: 8 },
  body: { paddingTop: 4, paddingBottom: 120, gap: 10 },
  heading: { fontFamily: serif, fontSize: 13, lineHeight: 18, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginTop: 10 },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  bold: { fontWeight: '700' },
  underline: { textDecorationLine: 'underline' },
  struck: { textDecorationLine: 'line-through' },
  grow: { flex: 1 },
  tag: { fontFamily: serif, fontSize: 12, lineHeight: 18, fontWeight: '700', letterSpacing: 1 },

  // One hour or one block: the time at the left, what it holds at the right.
  row: { flexDirection: 'row', gap: 14 },
  rowBody: { flex: 1, minWidth: 0, gap: 6 },
  time: { width: 64, alignItems: 'flex-end', paddingTop: 11 },
  timeFrom: { fontFamily: serif, fontSize: SMALL + 1, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  timeTo: { fontFamily: serif, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  empty: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderStyle: 'dashed', borderRadius: 10 },
  loose: { paddingLeft: 6 },
  card: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 6, gap: 4 },
  cardNow: { borderWidth: 2 },
  cardPast: { opacity: 0.85 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  padName: { flexShrink: 1, minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 4, marginLeft: -4, paddingHorizontal: 4 },
  name: { flexShrink: 1, fontFamily: serif, fontSize: SIZE + 1, lineHeight: 26, fontWeight: '700' },
  nameLarge: { flexShrink: 1, fontFamily: serif, fontSize: 30, lineHeight: 38, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginLeft: -6 },
  link: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 6, borderRadius: 4 },

  lines: { gap: 2 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  mark: { width: 24, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 4, marginLeft: -4 },
  lineText: { flex: 1, fontFamily: serif, fontSize: SMALL + 1, lineHeight: 26 },
  lineFirst: { flex: 1, fontFamily: serif, fontSize: 20, lineHeight: 26 },
  more: { paddingLeft: 26 },

  // The list of pads an hour is given from, in place of the row's button.
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, padding: 8, borderWidth: 2, borderRadius: 10 },
  chip: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderWidth: 1, borderRadius: 18, maxWidth: '100%' },
  chipPlain: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 4 },

  now: { borderWidth: 2, borderRadius: 14, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16, gap: 10 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  barDone: { height: 8, borderRadius: 4 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 },
  button: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 8 },
  buttonText: { fontFamily: serif, fontSize: SMALL + 1, lineHeight: 22 },

  away: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 8 },
  calendar: {
    position: 'absolute', top: 58, right: GUTTER, zIndex: 9, width: 300, maxWidth: '100%', padding: 6, borderWidth: 1, borderRadius: 6,
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
});
