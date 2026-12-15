import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { dayDate, dayKey, fromDayKey, type DayKey } from '@hissypad/core/hours';

import { Tap } from './Tap';
import { LINE, ROW, serif, SIZE, SMALL, useTheme } from './theme';

// The calendar and the icons beside a day (earlier, the calendar, later), shared by the
// one-hour screen, the hour picker and the Later picker. They were part of the list of a
// day's hours (DayScreen) until it was deleted on 2026-12-03.

// ---- the icons, drawn with Views so both apps have them without an icon font ----

export function Chevron({ color, forward = false }: { color: string; forward?: boolean }) {
  return (
    <View
      style={{
        width: 9,
        height: 9,
        borderColor: color,
        borderTopWidth: 1.5,
        borderLeftWidth: forward ? 0 : 1.5,
        borderRightWidth: forward ? 1.5 : 0,
        transform: [{ rotate: forward ? '45deg' : '-45deg' }],
        marginLeft: forward ? -4 : 4,
      }}
    />
  );
}

export function CalendarIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 17, height: 16, borderWidth: 1.5, borderColor: color, borderRadius: 2.5 }}>
      <View style={{ height: 1.5, marginTop: 3, backgroundColor: color }} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', marginTop: 2.5 }}>
        {[0, 1, 2].map((n) => (
          <View key={n} style={{ width: 2, height: 2, borderRadius: 1, backgroundColor: color }} />
        ))}
      </View>
    </View>
  );
}

// ---- the calendar: a month of days, the open day filled and today ringed -------------------

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// `from`: the first day that can be picked (the boomerang's picker: tomorrow at the earliest);
// earlier days are drawn quiet and do nothing, and there is no way back to today.
// `quietBefore`: the days before it are drawn quiet and can still be picked (the hour picker,
// for a line that is not done: a day that has passed).
export function DayPicker({ day, today, onPick, from, quietBefore }: { day: DayKey; today: DayKey; onPick(day: DayKey): void; from?: DayKey; quietBefore?: DayKey }) {
  const theme = useTheme();
  const shownDay = fromDayKey(day);
  const [month, setMonth] = useState({ year: shownDay.getFullYear(), month: shownDay.getMonth() });
  const first = new Date(month.year, month.month, 1);
  const days = new Date(month.year, month.month + 1, 0).getDate();
  const cells: (DayKey | null)[] = [
    ...Array.from({ length: first.getDay() }, () => null),
    ...Array.from({ length: days }, (_, i) => dayKey(new Date(month.year, month.month, i + 1))),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const turn = (by: number) => {
    const to = new Date(month.year, month.month + by, 1);
    setMonth({ year: to.getFullYear(), month: to.getMonth() });
  };

  return (
    <View style={styles.picker}>
      <View style={styles.pickerHead}>
        <Tap aria-label="Earlier month" onPress={() => turn(-1)} style={styles.iconButton} activeStyle={{ backgroundColor: theme.paper }}>
          <Chevron color={theme.ink} />
        </Tap>
        <Text role="heading" aria-level={2} style={[styles.pickerTitle, { color: theme.ink }]}>
          {MONTH_NAMES[month.month]} {month.year}
        </Text>
        <Tap aria-label="Later month" onPress={() => turn(1)} style={styles.iconButton} activeStyle={{ backgroundColor: theme.paper }}>
          <Chevron color={theme.ink} forward />
        </Tap>
      </View>
      <View style={styles.week}>
        {WEEKDAY_LETTERS.map((letter, i) => (
          <Text key={i} aria-hidden style={[styles.weekday, { color: theme.inkQuiet }]}>
            {letter}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={styles.week}>
          {cells.slice(w * 7, w * 7 + 7).map((cell, i) => {
            if (!cell) return <View key={i} style={styles.dayCell} />;
            const on = cell === day;
            const isToday = cell === today;
            const off = from !== undefined && cell < from;
            const quiet = off || (quietBefore !== undefined && cell < quietBefore);
            return (
              <Tap
                key={cell}
                aria-label={`${dayDate(cell)}${isToday ? ', today' : ''}`}
                aria-current={on ? 'date' : undefined}
                disabled={off}
                onPress={() => onPick(cell)}
                style={[styles.dayCell, styles.dayButton, isToday && { borderColor: theme.ink }, on && { backgroundColor: theme.ink, borderColor: theme.ink }]}
                activeStyle={{ borderColor: theme.ink }}>
                <Text style={[styles.dayNumber, { color: on ? theme.paper : quiet ? theme.inkQuiet : theme.ink }, (on || isToday) && { fontWeight: '700' }]}>
                  {fromDayKey(cell).getDate()}
                </Text>
              </Tap>
            );
          })}
        </View>
      ))}
      {day !== today && from === undefined && (
        <Tap onPress={() => onPick(today)} style={styles.menuItem} activeStyle={{ backgroundColor: theme.paper }}>
          <Text style={[styles.navText, { color: theme.accent }]}>Back to today</Text>
        </Tap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  iconButton: { width: 40, height: ROW, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  navText: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  menuItem: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 4 },
  picker: { gap: 2 },
  pickerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickerTitle: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, fontWeight: '700' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontFamily: serif, fontSize: 12, lineHeight: 20 },
  dayCell: { flex: 1, height: 38, margin: 1 },
  dayButton: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', borderRadius: 4 },
  dayNumber: { fontFamily: serif, fontSize: SMALL, lineHeight: 20, fontVariant: ['tabular-nums'] },
});
