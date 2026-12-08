import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { dueLabel, NOW } from '@hissypad/core';
import { dayDate, dayOf, shiftDay } from '@hissypad/core/hours';
import { boomerangChoices, usePad } from '@hissypad/state';
import { hoursIfOpen, openHours, type HoursStores } from '@hissypad/state/hours';

import { DayPicker } from './DayPicker';
import { Tap } from './Tap';
import { LINE, ROW, SchemeContext, serif, SIZE, SMALL, useTheme } from './theme';

type Props = {
  // The day the lines' reminder is for now, or null: they have none, or not one they share.
  value: string | null;
  // Whether any of the lines has a reminder, so No reminder is offered: they can have
  // different days, with no one value. Defaults to having a value.
  back?: boolean;
  // How many lines are being given one, for the heading.
  count?: number;
  // A day was picked, or Now (NOW), or "No reminder" (null) for lines that have one. `today`
  // is the day it was counted from, for the words said back.
  onPick(due: string | null, today: string): void;
  onCancel(): void;
  // The heading in place of the question about the lines (a setting has none).
  title?: string;
  scheme?: 'light' | 'dark' | null;
  clock?: () => Date;
};

// Gives lines a reminder (Kevin, 2026-12-09; until then it sent them out of the pads): Now,
// or a later day (a day, no hour). The line stays in its pad and is listed in Later, under
// Now once its day has come. The days lines already wait for are one tap away, each with
// how many, and a calendar has any other; tomorrow is the earliest. A day here is a day as
// Hours has it: it starts at the day start. The pad's floating Later button opens it on web
// and on the phone.
export function BoomerangPicker({ scheme = null, ...props }: Props) {
  return (
    <SchemeContext.Provider value={scheme}>
      <Picker {...props} />
    </SchemeContext.Provider>
  );
}

function useHours(): HoursStores | null {
  const [stores, setStores] = useState(hoursIfOpen);
  useEffect(() => {
    let alive = true;
    if (!stores) void openHours().then((opened) => alive && setStores(opened));
    return () => {
      alive = false;
    };
  }, [stores]);
  return stores;
}

function Picker({ value, back = value !== null, count = 1, onPick, onCancel, title, clock = () => new Date() }: Omit<Props, 'scheme'>) {
  const theme = useTheme();
  const stores = useHours();
  const start = stores?.day.getState().start ?? 0;
  const today = dayOf(clock(), start);
  const first = shiftDay(today, 1);
  const [chosen, setChosen] = useState<string | null>(null);
  const all = usePad((s) => s.all);
  const choices = boomerangChoices(today, all);
  const day = chosen ?? (value && value >= first ? value : first);
  const hour = start === 0 ? 'midnight' : `${start % 12 === 0 ? 12 : start % 12}${start < 12 ? 'am' : 'pm'}`;

  return (
    <View style={[styles.sheet, { backgroundColor: theme.paper }]}>
      <Text role="heading" aria-level={2} style={[styles.title, { color: theme.ink }]}>
        {title ?? (count === 1 ? 'When to be reminded of this line?' : `When to be reminded of these ${count} lines?`)}
      </Text>
      <Text aria-live="polite" style={[styles.small, { color: theme.inkSoft }]}>
        {value ? (value <= today ? 'In Later now, under Now. ' : `In Later until ${dueLabel(value, today)} now. `) : ''}
        It stays in its pad and is listed in Later: under Now, or under its day until that day starts, at {hour}.
      </Text>
      {choices.length > 0 && (
        <View role="group" aria-label="Days lines wait for" style={styles.quick}>
          {choices.map((c) => {
            const lines = `${c.count} ${c.count === 1 ? 'line' : 'lines'}`;
            const label = dueLabel(c.due, today);
            const current = c.due === value;
            return (
              <Tap
                key={c.due}
                aria-label={`${label}${label === dayDate(c.due) ? '' : `, ${dayDate(c.due)}`}, ${lines} waiting${current ? ', where this is now' : ''}`}
                onPress={() => onPick(c.due, today)}
                style={[styles.choice, { borderColor: current ? theme.ink : theme.line }]}
                activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
                <Text style={[styles.body, { color: theme.ink }]}>{label}</Text>
                <Text style={[styles.small, { color: theme.inkSoft }]}>
                  {label === dayDate(c.due) ? lines : `${dayDate(c.due)} · ${lines}`}
                </Text>
              </Tap>
            );
          })}
        </View>
      )}
      <View style={[styles.calendar, { backgroundColor: theme.paperRaised, borderColor: theme.line }]}>
        <DayPicker day={day} today={today} from={first} onPick={setChosen} />
      </View>
      <View style={styles.actions}>
        {/* A setting (how far Sort sends a card) has no Now and nothing to take off. */}
        {title === undefined && (
          <Tap onPress={() => onPick(NOW, today)} style={[styles.action, { borderColor: value !== null && value <= today ? theme.ink : theme.line }]} activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
            <Text style={[styles.body, { color: theme.ink }]}>Now</Text>
          </Tap>
        )}
        {back && (
          <Tap onPress={() => onPick(null, today)} style={[styles.action, { borderColor: theme.line }]} activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
            <Text style={[styles.body, { color: theme.ink }]}>No reminder</Text>
          </Tap>
        )}
        <Tap onPress={onCancel} style={[styles.action, { borderColor: theme.line }]} activeStyle={{ borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
          <Text style={[styles.body, { color: theme.ink }]}>Cancel</Text>
        </Tap>
        {/* The pick, in words, on the button that makes it so. */}
        <Tap
          disabled={chosen === null}
          onPress={() => chosen && onPick(chosen, today)}
          style={[styles.action, styles.confirm, { borderColor: theme.ink, backgroundColor: chosen ? theme.ink : 'transparent' }]}
          activeStyle={{ opacity: 0.85 }}>
          <Text numberOfLines={1} style={[styles.body, { color: chosen ? theme.paper : theme.ink, fontWeight: '700' }]}>
            {chosen ? `Until ${dueLabel(chosen, today)}` : 'Pick a day'}
          </Text>
        </Tap>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { padding: 20, gap: 12, width: '100%' },
  title: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, fontWeight: '700' },
  body: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Two to a row on a phone, four on a wide dialog.
  choice: { flexGrow: 1, flexBasis: 130, minHeight: ROW, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderRadius: 4 },
  calendar: { alignSelf: 'flex-start', width: 300, maxWidth: '100%', padding: 6, borderWidth: 1, borderRadius: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  confirm: { flexGrow: 1, alignItems: 'center' },
  action: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 4 },
});
