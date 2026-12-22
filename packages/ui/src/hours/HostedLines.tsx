import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { byOutline, scopeSlot, slotArchived, slotDoneIn, slotKey, type TodayPart } from '@hissypad/core';
import { closeLater, closeSlot, closeToday, cmdAppendAtEnd, laterShown, openLater, openToday, todayShown, setArchivedShown, hitBulletSaid, hitChips, hitKids, hitNote, lineHit, openSlot, usePad, type SearchHit } from '@hissypad/state';
import { cmdFindForSlot, useLineCategory } from '@hissypad/state/hours';

import { CategoryBadge } from './CategoryBadge';

import { HitMark } from './HitMark';
import { Tap } from './Tap';
import { LINE, serif, SIZE, SMALL, useTheme } from './theme';

// Whether an hour has a current item: a top-level line that is not done
// (core's hourCard draws it as the card). Without one the hour offers an empty card.
export function useHourCurrent(slot: string): boolean {
  const all = usePad((s) => s.all);
  // (Kept by the table's outline, core's byOutline: words typed in a line change none of it.)
  return useMemo(() => byOutline(all, `hourCurrent ${slot}`, () => {
    const { rows, archived } = scopeSlot(all, slot);
    return Object.values(rows).some((r) => r.parentId === null && !r.done && !r.divider && !archived.has(r.id));
  }), [all, slot]);
}

// The app's own pad editor, handed to Hours by its host: these screens cannot import it
// (the web's is DOM, the phone's its own rows). It draws the store's `rows`, which are the
// open hour's lines while the store shows that hour (openSlot), the whole of Today while it
// shows that (openToday; `part` is null then), or one part of Today (openPart).
// `later`: Later, the Today screen's other tab, while the store shows that (openLater).
export type RenderLines = (what: { day: string; hour: number; slot: string } | { part: TodayPart | null } | { later: true }) => ReactNode;
export const LinesContext = createContext<RenderLines | null>(null);
export const useHostedLines = () => useContext(LinesContext);

type Props = {
  // The calendar day and hour of the slot, never the day as drawn.
  day: string;
  hour: number;
  // Closes the hour, where it is one of a list. The focus screen has nothing to close.
  onClose?: (() => void) | undefined;
  // More empty space under the lines to tap for a new one: the hour has the screen to itself.
  roomy?: boolean | undefined;
  // Lost Mode (Kevin, 2026-12-19): given for an hour that has passed, with lines in it or none (2026-12-23),
  // which can be declared lost, and taken back. `on` is whether it is.
  lost?: { on: boolean; set(on: boolean): void } | undefined;
};

// An open hour: a pad scoped to it (PLAN.md, "Hours joins the pad" and "The hour view,
// round 3"). The store is asked to show this hour, the host draws its rows, archived ones
// among them, and the host's toolbar acts on them. Under the lines, empty space that takes
// a tap for a new line, the way the space under a pad does; or, when no line of the hour is
// left to do (none at all, or all done), an empty card that takes the tap and has the
// find-then-add button at its top right (Kevin, 2026-12-01, round 6). Under that, one quiet line: a
// text toggle ("✕2 done") for the lines crossed out while the hour ran that were not put in
// it, the archived lines' toggle, and Close. First on that line, for an hour that has passed,
// "Mark as lost" (Kevin, 2026-12-19; `lost`). (Find is a floating button of the focus screen
// since 2026-12-01, and the count and Fresh start are gone from here: Kevin, round 5.)
export function HostedLines({ day, hour, onClose, roomy = false, lost }: Props) {
  const theme = useTheme();
  // Both apps hand an editor in. Without one (a screen under test) no lines are drawn and
  // the store's view is left alone.
  const render = useHostedLines();
  const slot = slotKey(day, hour);
  const shown = usePad((s) => s.slotId);
  const zoomed = usePad((s) => s.zoomId !== null);
  const all = usePad((s) => s.all);
  const empty = usePad((s) => s.slotId === slot && Object.keys(s.rows).length === 0);
  const mine = render !== null && shown === slot;
  const current = useHourCurrent(slot);

  // The store shows one thing at a time. A card that zooms into a line (a new item's)
  // takes the view while it is open; the hour takes it back when the card is gone.
  useEffect(() => {
    if (render && shown !== slot && !zoomed) openSlot(slot);
  }, [render, shown, slot, zoomed]);
  // Leaving the hour gives the view back to the pad.
  useEffect(
    () => () => {
      if (usePad.getState().slotId === slot) closeSlot();
    },
    [slot],
  );

  // What the row counts as ✕N, in the order it was crossed out (Kevin, 2026-11-25).
  const finished = useMemo(() => slotDoneIn(all, slot), [all, slot]);
  const [listed, setListed] = useState(false);
  // The hour's archived lines, shown or not (the hours' own toggle; Today has another).
  const archived = useMemo(() => slotArchived(all, slot).size, [all, slot]);
  const archivedShown = usePad((s) => s.archivedShown);

  return (
    <View>
      {mine && render({ day, hour, slot })}
      {mine && !current && (
        // No current item: an empty card where the next one goes. A tap opens a new line at
        // the end of the hour, which is then the card, with the caret in it.
        <View style={[styles.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
          <Tap aria-label="Add a line to this hour" onPress={cmdAppendAtEnd} style={styles.cardLine} activeStyle={null}>
            <Text style={[styles.cardText, { color: theme.inkQuiet }]}>{lost?.on ? 'This hour was lost.' : empty ? 'What is this hour for?' : 'What is next?'}</Text>
          </Tap>
          <Tap aria-label="Find a line in a pad for this hour" onPress={() => cmdFindForSlot(day, hour)} hitSlop={6} style={styles.cardFind} activeStyle={{ backgroundColor: theme.paper }}>
            <FindAddIcon color={theme.inkSoft} />
          </Tap>
        </View>
      )}
      {mine && current && (
        // Empty space under the lines: a tap opens a new line at the end of the hour, as a
        // tap under a pad does (Kevin, 2026-11-27).
        <Tap aria-label="Add a line to this hour" onPress={cmdAppendAtEnd} style={[styles.space, roomy && styles.roomy]} activeStyle={null}>
          {null}
        </Tap>
      )}
      {(finished.length > 0 || archived > 0 || onClose || lost) && (
      <View style={styles.foot}>
        {/* A past hour, with lines or none: say it was lost, which draws a cross in its box
            of the day's strip, or take that back. */}
        {lost && (
          <Tap aria-pressed={lost.on} aria-label={lost.on ? 'This hour is marked as lost. Take it back' : 'Mark this hour as lost'} onPress={() => lost.set(!lost.on)} hitSlop={6} style={styles.link} activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Text style={[styles.small, styles.underline, { color: theme.inkSoft }]}>{lost.on ? 'Not lost' : 'Mark as lost'}</Text>
          </Tap>
        )}
        {finished.length > 0 && (
          <Tap aria-expanded={listed} aria-label={`Done in this hour: ${finished.length}`} onPress={() => setListed(!listed)} hitSlop={6} style={styles.link} activeStyle={{ backgroundColor: theme.paper }}>
            <Text style={[styles.small, styles.underline, { color: theme.inkSoft }]}>
              ✕{finished.length} done {listed ? '▴' : '▾'}
            </Text>
          </Tap>
        )}
        {/* The hour's archived lines: listed with their mark, or left out. */}
        {archived > 0 && (
          <Tap aria-pressed={archivedShown} aria-label={archivedShown ? 'Hide archived items' : `Show ${archived} archived ${archived === 1 ? 'item' : 'items'}`} onPress={() => setArchivedShown(!archivedShown, 'hour')} hitSlop={6} style={styles.link} activeStyle={{ backgroundColor: theme.paperRaised }}>
            <Text style={[styles.small, styles.underline, { color: theme.inkSoft }]}>{archivedShown ? 'Hide archived' : `Show ${archived} archived`}</Text>
          </Tap>
        )}
        <View style={styles.gap} />
        {onClose && (
          <Tap aria-label="Close this hour" onPress={onClose} hitSlop={6} style={styles.link} activeStyle={{ backgroundColor: theme.paper }}>
            <Text style={[styles.small, { color: theme.ink }]}>Close</Text>
          </Tap>
        )}
      </View>
      )}
      {listed && finished.length > 0 && (
        // Lines from any pad, crossed out while this hour ran, cleared ones too. Read only:
        // they live in their own pads, and in their own hours if they have one.
        <View role="list" aria-label="Lines done in this hour">
          {finished.map((r) => (
            <DoneLine key={r.id} hit={lineHit(all, r.id)!} />
          ))}
        </View>
      )}
    </View>
  );
}

// Today, whole, inside Hours (Kevin, 2026-12-04: the Today pad is behind Hours' Today
// button): the day's own lines, then its sections, each under a heading that folds it away.
// The host's editor draws it the way it draws an hour: the store is asked to show the day
// (openToday), and gives the pad back when this goes. A card that zooms into a line has the
// rows meanwhile; the day is back when it closes.
export function TodayLines() {
  const theme = useTheme();
  const render = useHostedLines();
  const shown = usePad((s) => todayShown(s));
  const busy = usePad((s) => s.slotId !== null || s.zoomId !== null);
  const empty = usePad((s) => todayShown(s) && Object.keys(s.rows).length === 0);
  useEffect(() => {
    if (render && !busy && !shown) openToday();
  }, [render, busy, shown]);
  useEffect(() => () => closeToday(), []);
  const mine = render !== null && shown;
  return (
    <View>
      {mine && render({ part: null })}
      {mine && empty && (
        <Tap aria-label="Add a line to Today" onPress={cmdAppendAtEnd} style={styles.blank} activeStyle={null}>
          <Text style={[styles.small, styles.hint, { color: theme.inkQuiet }]}>Nothing is given to today yet. Tap here to add a line.</Text>
        </Tap>
      )}
      {mine && !empty && (
        // Empty space under the day, as under a pad (its `.tail`): a tap opens a new line at
        // the end of the day's own lines (`lastOwn`: above Hourly Items, Leftovers and the other sections).
        <Tap aria-label="Add a line at the end" onPress={cmdAppendAtEnd} style={styles.tail} activeStyle={null}>
          {null}
        </Tap>
      )}
    </View>
  );
}

// Later, the Today screen's other tab (Kevin, 2026-12-10: "Later should move to a tab inside
// Today"): every line with a reminder, Now first and then the days ahead, and under them the
// lines given to a later day (Future Dates) and the recurring items' templates (Recurring).
// Drawn the way the day is: the store is asked to show Later (openLater) and gives the pad
// back when this goes. A line gets in here by its time (Later and Hour… on the toolbar), so
// there is no empty space to tap for a new one.
// Two tabs since 2026-12-11 (Kevin: "Today/Future/Remind"): `part` says which, Remind (the
// lines with a reminder) or Future (the later days' lines and the recurring items). One
// mount for both, so going from one to the other gives nothing back in between.
export function LaterLines({ part = 'remind' }: { part?: 'future' | 'remind' }) {
  const theme = useTheme();
  const render = useHostedLines();
  const shown = usePad((s) => laterShown(s) && s.laterPart === part);
  const busy = usePad((s) => s.slotId !== null || s.zoomId !== null);
  const empty = usePad((s) => laterShown(s) && Object.keys(s.rows).length === 0);
  useEffect(() => {
    if (render && !busy && !shown) openLater(part);
  }, [render, busy, shown, part]);
  useEffect(() => () => closeLater(), []);
  const mine = render !== null && shown;
  return (
    <View>
      {mine && render({ later: true })}
      {mine && empty && (
        <View style={styles.blank}>
          <Text style={[styles.small, styles.hint, { color: theme.inkQuiet }]}>{part === 'future' ? 'Nothing is ahead. A line given to a later day or made a recurring item is listed here, and stays in its pad.' : 'Nothing is waiting. A line with a reminder is listed here, and stays in its pad.'}</Text>
        </View>
      )}
    </View>
  );
}

// One line done in the hour, read like a hit in Search (Kevin, 2026-11-27: the two look
// alike): its category's mark, its text crossed out, "+N" for the lines under it; under
// that, what kind of line it is and where it sits, pad first.
function DoneLine({ hit }: { hit: SearchHit }) {
  const theme = useTheme();
  const category = useLineCategory(hit.category);
  const note = hitNote(hit);
  const kids = hitKids(hit);
  const chips = hitChips(hit);
  const said = [hit.parts.map((p) => p.text).join(''), hitBulletSaid({ ...hit, done: false, doing: false }) || null, category ? category.label : null, ...chips.map((c) => c.said), kids ? `${hit.children} under it` : null, note || null].filter(Boolean).join(', ');
  return (
    <View role="listitem" aria-label={said} style={styles.line}>
      <View aria-hidden style={styles.bullet}>
        <HitMark hit={hit} color={theme.inkQuiet} doneColor={theme.inkQuiet} accent={theme.accent} />
      </View>
      <View aria-hidden style={styles.words}>
        <View style={styles.first}>
          {category && <CategoryBadge category={category} size={20} style={styles.badge} />}
          <Text style={[styles.text, styles.struck, hit.kind === 'header' && { fontWeight: '700' }, { color: theme.inkQuiet, textDecorationColor: theme.accent }]}>{hit.parts.map((p) => p.text).join('')}</Text>
          {chips.map((c) => (
            <Text key={c.kind} numberOfLines={1} style={[styles.small, styles.kids, { color: theme.inkSoft }]}>{c.text}</Text>
          ))}
          {kids !== '' && <Text style={[styles.small, styles.kids, { color: theme.inkSoft }]}>{kids}</Text>}
        </View>
        {note !== '' && (
          <Text numberOfLines={1} style={[styles.note, { color: theme.inkQuiet }]}>
            {note}
          </Text>
        )}
      </View>
    </View>
  );
}

// A magnifier with a plus at its upper right: find a line and add it to the hour. One icon
// (Kevin, 2026-12-01, round 6), drawn with Views so both apps have it without an icon font.
export function FindAddIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 22, height: 22 }}>
      <View style={{ position: 'absolute', left: 0, top: 5, width: 13, height: 13, borderRadius: 6.5, borderWidth: 1.75, borderColor: color }} />
      <View style={{ position: 'absolute', left: 9.5, top: 17.5, width: 7.5, height: 1.75, borderRadius: 1, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', left: 14, top: 3.1, width: 8, height: 1.75, borderRadius: 1, backgroundColor: color }} />
      <View style={{ position: 'absolute', left: 17.1, top: 0, width: 1.75, height: 8, borderRadius: 1, backgroundColor: color }} />
    </View>
  );
}

const styles = StyleSheet.create({
  // The empty card: the look of the current item's card, as each app's pad draws it.
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, marginTop: 4, marginBottom: 10, paddingLeft: Platform.OS === 'web' ? 14 : 16, paddingRight: 6, paddingVertical: 6, borderWidth: 1, borderRadius: 8 },
  cardLine: { flex: 1, minHeight: 36, justifyContent: 'center' },
  cardText: { fontFamily: serif, fontSize: 20, lineHeight: 28, fontStyle: 'italic' },
  cardFind: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  // The tap target under the lines: a line and a half of nothing, like the foot of a pad.
  space: { minHeight: Math.round(LINE * 1.5) },
  roomy: { minHeight: LINE * 4, justifyContent: 'flex-start' },
  // Under Today's lines: as tall as the pad's tail (3rem on the web, 56pt on the phone).
  tail: { minHeight: Platform.OS === 'web' ? 48 : 56 },
  // (One line tall: the hour's label beside it is centered on the pad's first line.)
  blank: { minHeight: LINE + 8, paddingBottom: 8, justifyContent: 'center', paddingLeft: Platform.OS === 'web' ? 9 : 10 },
  hint: { fontStyle: 'italic' },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, minHeight: 32 },
  gap: { flex: 1 },
  link: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 4 },
  underline: { textDecorationLine: 'underline' },
  // A line as the pad draws one: a bullet in its own column, the words in the pad's line.
  // The bullet sits where each app's pad puts its own: measured against the web's rows,
  // and the phone's 36pt gutter.
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 2, ...(Platform.OS === 'web' ? { marginLeft: 4, gap: 5 } : null) },
  bullet: { width: Platform.OS === 'web' ? 28 : 36, height: LINE, alignItems: 'center', justifyContent: 'center' },
  text: { flexShrink: 1, fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  words: { flex: 1 },
  first: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  badge: { marginTop: (LINE - 20) / 2 },
  kids: { lineHeight: LINE, fontVariant: ['tabular-nums'] },
  note: { fontFamily: serif, fontSize: 13, lineHeight: 18 },
  struck: { textDecorationLine: 'line-through' },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
});
