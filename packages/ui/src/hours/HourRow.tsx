import { StyleSheet, Text, View } from 'react-native';

import { categoryShort, findCategory, type Category } from '@hissypad/core/hours';
import type { SlotCount } from '@hissypad/core';
import { hourLabel, type HourShown, type SlotState } from '@hissypad/core/hours';

import { StateMark } from './StateMark';
import { Tap } from './Tap';
import { LINE, ROW, serif, SIZE, SMALL, useTheme } from './theme';

type Props = {
  // The calendar day this hour is stored under.
  day: string;
  hour: number;
  // What the row says: the first line put in the hour (its words, category and state) and
  // how many more follow, or what an hour with no lines falls back on.
  says: HourShown;
  // The hour's own lines, crossed out and open: with two or more the row says "1/3".
  count?: SlotCount | undefined;
  // Lines crossed out during this hour that were not assigned to it (cleared ones too).
  extra?: number | undefined;
  state: SlotState;
  // Every category in order, archived ones included.
  categories: Category[];
  // A tap on the row: the hour's own screen (FocusScreen).
  onOpen(): void;
};

// One hour in the list of a day: a row that says what is in it, and opens the hour's own
// screen on a tap (FocusScreen; until round 4 the hour opened in place, under its row).
// The hour has nothing of its own to set: no state, no summary, no category, no flags
// (hidden, kept for a later version). Its title is its first line, its bullet that line's
// state, and "1/3" counts its lines done out of all ("+N" is for a line's sub items).
export function HourRow(props: Props) {
  const { hour, says, state, categories, extra = 0, onOpen } = props;
  const done = props.count?.done ?? 0;
  const total = done + (props.count?.open ?? 0);
  // One line needs no count: its bullet says whether it is done.
  const counted = total > 1;
  const theme = useTheme();
  const label = hourLabel(hour);
  const isNow = state === 'now';
  const mark = says.state;
  // An id with no category on this device shows as untagged; the id itself is kept.
  const category = findCategory(categories, says.category);
  // The row has one line, so a category shows by its icon, or by its name when it has none.
  const categoryShown = category ? categoryShort(category) : null;

  // A category id this device does not know, on an hour with no words, reads as untagged.
  const untagged = !category && says.category !== null && !says.title;
  const words = untagged ? 'Untagged' : [categoryShown, says.title || null].filter(Boolean).join(': ');
  // The row says in words what the mark and the counts show.
  const spoken = [
    words || (says.from !== null ? '(blank line)' : state === 'future' ? 'not yet' : 'blank'),
    counted ? `${done} of ${total} done` : null,
    mark === 'open' ? null : mark,
    extra > 0 ? `${extra} more done` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const name = `${label}${isNow ? ', now' : ''}: ${spoken}`;
  const hourText = (
    <Text
      style={[
        styles.hour,
        { color: isNow ? theme.accent : theme.inkQuiet },
        isNow && { fontWeight: '700' },
      ]}>
      {label}
    </Text>
  );
  return (
    <View style={[styles.wrap, { borderBottomColor: theme.rule }]}>
      <Tap onPress={onOpen} aria-label={name} style={styles.row} activeStyle={{ backgroundColor: theme.paperRaised }}>
        {hourText}
        {/* The hour's bullet is its first line's: a dot, a dot in a ring, a cross (first
            item done = hour done). In its category's color; an hour still ahead with
            nothing in it draws its dot faint. It is part of the row's button. */}
        <StateMark
          large
          style={styles.swatch}
          state={mark}
          color={category ? theme.palette[category.color] : state === 'future' && !words && mark === 'open' ? theme.rule : theme.inkSoft}
        />
        {words ? (
          <Text numberOfLines={1} style={[styles.text, styles.note, { color: mark === 'done' ? theme.inkQuiet : theme.ink }]}>
            {(categoryShown || untagged) && <Text style={{ color: theme.inkSoft }}>{categoryShown ?? 'Untagged'}</Text>}
            {categoryShown && says.title ? '  ' : ''}
            {says.title}
          </Text>
        ) : (
          <Text numberOfLines={1} style={[styles.text, styles.note, { color: theme.inkQuiet }]}>
            {isNow ? 'happening now' : state === 'past' && says.from === null ? 'blank' : ''}
          </Text>
        )}
        {counted && (
          // The hour's own lines, done out of all.
          <Text aria-hidden style={[styles.items, { color: theme.inkSoft }]}>
            {done}/{total}
          </Text>
        )}
        {extra > 0 && (
          // The lines crossed out in this hour that were assigned elsewhere or nowhere,
          // cleared ones too: a cross, the pad's mark for a line done, and how many (Kevin,
          // 2026-11-25). The open hour lists them behind "✕N done".
          <Text aria-hidden style={[styles.items, { color: theme.inkSoft }]}>
            ✕{extra}
          </Text>
        )}
      </Tap>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  hour: { width: 46, textAlign: 'right', fontFamily: serif, fontSize: SMALL, lineHeight: LINE },
  swatch: { width: 18, height: 18 },
  text: { flex: 1 },
  note: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  items: { fontFamily: serif, fontSize: SMALL, lineHeight: 20, fontVariant: ['tabular-nums'] },
});
