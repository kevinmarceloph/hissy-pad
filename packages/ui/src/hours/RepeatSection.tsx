import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LAST_DAY, LAST_WEEK, MONTH_WEEKS, ordinal, WEEK_WORDS, WEEKDAYS, KEEP_WORDS, REPEAT_DEFAULT, REPEAT_KEEPS, REPEAT_MAX, REPEAT_UNITS, repeatLabel, repeatLink, unitWord, type RepeatChoice, type Rows } from '@hissypad/core';
import { cmdMakeRepeat, cmdOpenTemplate, cmdRepeatMany, cmdSetRepeat, cmdStopRepeat, cmdUnlinkRepeat, repeatWords, usePad } from '@hissypad/state';

import { Tap } from './Tap';
import { LINE, ROW, serif, SIZE, SMALL, useTheme } from './theme';

type Props = {
  // The line the hour picker was opened on.
  id: string;
  // Every line it was opened on, when there are several (Kevin, 2026-12-15: the section
  // was hidden for a selection): one rule for all of them, a draft until its button is
  // pressed, which makes each line a recurring item of its own.
  ids?: readonly string[];
  // The template was gone to: the host closes the picker and shows the pad.
  onOpenTemplate?(): void;
  clock?: () => Date;
};

// How the lines stand with recurring, in a few words: the hour picker says it on its Repeat
// tab, whichever tab is open. One line: its rule and when the next one comes. Several: the
// rule they all have, or how many of them repeat.
export function repeatSays(all: Rows, ids: readonly string[], now: Date): string {
  const lines = ids.filter((one) => all[one] && !all[one]!.pad);
  if (lines.length <= 1) {
    const link = lines[0] ? repeatLink(all, lines[0]) : null;
    return link ? repeatWords(link.templateId, now) : 'Does not repeat';
  }
  const linked = lines.map((one) => repeatLink(all, one)).filter((l) => l);
  const labels = new Set(linked.map((l) => repeatLabel(l!.rule)));
  if (linked.length === 0) return 'Does not repeat';
  return linked.length === lines.length && labels.size === 1 ? [...labels][0]! : `${linked.length} of ${lines.length} repeat`;
}

// The hour picker's Repeat tab (a tab of its own since 2026-12-15, Kevin; a section under
// the hours that opened in their place before): makes a line a recurring item, as
// in Things. Two kinds: a new one every so often whatever happened to the last (and then
// what becomes of one still open: use it again, replace it, or add another beside it), or
// a new one so long after the last was crossed out. The rule is the template's: on an
// instance or on the template itself each change is written as it is made; on a line that
// does not repeat yet it is a draft until the button under it is pressed.
// An instance also has the way to its template (kept in Later, where its lines can be
// edited for the ones to come) and Unlink, which makes it an ordinary line again.
export function RepeatSection({ id, ids, onOpenTemplate, clock = () => new Date() }: Props) {
  const theme = useTheme();
  const all = usePad((s) => s.all);
  const many = ids && ids.length > 1 ? ids.filter((one) => all[one] && !all[one]!.pad) : null;
  const links = many ? many.map((one) => repeatLink(all, one)) : [];
  // With several lines nothing here is one line's: the rule is a draft for all of them.
  const link = many ? null : repeatLink(all, id);
  const [draft, setDraft] = useState<RepeatChoice>(() => links.find((l) => l)?.rule ?? REPEAT_DEFAULT);
  const choice: RepeatChoice = link ? link.rule : draft;
  const change = (patch: Partial<RepeatChoice>) => {
    const next = { ...choice, ...patch };
    if (link) cmdSetRepeat(id, next, clock());
    else setDraft(next);
  };
  // On a phone the section can be taller than the screen (a month's days): it scrolls.
  const tall = useWindowDimensions().height;
  const row = all[id];
  if (many ? many.length === 0 : !row || row.pad) return null;
  const on = choice.on ?? [];
  const weeks = choice.weeks ?? [];
  const days = choice.days ?? [];
  // A month's days are dates, or weekdays of its weeks ("the third Tuesday"), as a calendar
  // has it. The second starts from the day it is: its weekday, in its week of the month.
  // Each change is written as it is made and a week with no weekday is no rule, so neither
  // list can be emptied here: the way out is back to dates.
  const byWeekday = weeks.length > 0 && days.length > 0;
  const toWeekdays = () => {
    const now = clock();
    const week = Math.ceil(now.getDate() / 7);
    change({ on: [], weeks: [week > 4 ? LAST_WEEK : week], days: [now.getDay()] });
  };
  // One of a list's choices, in or out of it: a weekday or a date in `on`, a week of the
  // month, a weekday of those weeks.
  const pick = (key: 'on' | 'weeks' | 'days', list: readonly number[], value: number, label: string, name: string, shape: 'date' | 'pill' = 'date') => {
    const picked = list.includes(value);
    const order = (v: number) => (v < 0 ? 99 : v);
    const next = picked ? list.filter((d) => d !== value) : [...list, value].sort((a, b) => order(a) - order(b));
    const kept = key !== 'on' && next.length === 0;
    return (
      <Tap
        key={value}
        role="checkbox"
        aria-checked={picked}
        aria-label={name}
        onPress={() => { if (!kept) change({ [key]: next }); }}
        style={[shape === 'date' ? styles.date : styles.choice, { borderColor: picked ? theme.ink : theme.line, backgroundColor: picked ? theme.ink : 'transparent' }]}
        activeStyle={{ borderColor: theme.ink }}>
        <Text style={[shape === 'date' ? styles.small : styles.body, { color: picked ? theme.paper : theme.ink }, picked && { fontWeight: '700' }]}>{label}</Text>
      </Tap>
    );
  };

  const linked = links.filter((l) => l);
  const radio = (on: boolean, label: string, onPress: () => void) => (
    <Tap
      key={label}
      role="radio"
      aria-checked={on}
      onPress={onPress}
      style={[styles.choice, { borderColor: on ? theme.ink : theme.line, backgroundColor: on ? theme.ink : 'transparent' }]}
      activeStyle={{ borderColor: theme.ink }}>
      <Text style={[styles.body, { color: on ? theme.paper : theme.ink }, on && { fontWeight: '700' }]}>{label}</Text>
    </Tap>
  );
  const plain = (label: string, onPress: () => void, strong = false) => (
    <Tap
      onPress={onPress}
      style={[styles.action, { borderColor: strong ? theme.ink : theme.line, backgroundColor: strong ? theme.ink : 'transparent' }, strong && styles.grow]}
      activeStyle={strong ? { opacity: 0.85 } : { borderColor: theme.ink, backgroundColor: theme.paperRaised }}>
      <Text numberOfLines={1} style={[styles.body, { color: strong ? theme.paper : theme.ink }, strong && { fontWeight: '700' }]}>
        {label}
      </Text>
    </Tap>
  );

  return (
    <View>
      {(
        <ScrollView style={Platform.OS === 'web' || tall <= 0 ? null : { maxHeight: Math.max(240, tall - 330) }} contentContainerStyle={styles.inside} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {many && (
            <Text style={[styles.small, { color: theme.inkSoft }]}>
              One rule for the {many.length} lines: each is a recurring item of its own.{linked.length > 0 ? ' The ones that repeat already take this rule too.' : ''}
            </Text>
          )}
          {link && (
            <Text style={[styles.small, { color: theme.inkSoft }]}>
              {link.role === 'template'
                ? 'This is the template: the items to come are copies of it and the lines under it.'
                : 'This is one of a recurring item. A change here is for the ones to come too.'}
            </Text>
          )}
          {/* One card (Kevin, 2026-12-09: "make it prettier"): the rule in words on top, then a
              row per setting, its name at the left and its choices at the right. */}
          <View style={[styles.card, { borderColor: theme.line, backgroundColor: theme.paperRaised }]}>
            <View style={styles.summary}>
              <Text aria-hidden style={[styles.loop, { color: theme.accent }]}>{'\u21BB'}</Text>
              <Text aria-live="polite" style={[styles.body, styles.says, { color: theme.ink, fontWeight: '700' }]}>{repeatLabel(choice)}</Text>
            </View>
            <View style={[styles.setting, { borderTopColor: theme.line }]}>
              <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>A new one</Text>
              <View role="radiogroup" aria-label="How it repeats" style={styles.group}>
                {radio(choice.mode === 'every', 'On a schedule', () => change({ mode: 'every' }))}
                {radio(choice.mode === 'after', 'After it is done', () => change({ mode: 'after' }))}
              </View>
            </View>
            <View style={[styles.setting, { borderTopColor: theme.line }]}>
              <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>{choice.mode === 'every' ? 'Every' : 'Comes'}</Text>
              {/* The units are children of the row itself, beside the count. In a group of
                  their own (a basis that may shrink, inside one that wraps) a phone gave them
                  no width: four empty rings, one over the other (Kevin, 2026-12-11). */}
              <View role="radiogroup" aria-label="Days, weeks, months or years" style={styles.group}>
                <View style={[styles.stepper, { borderColor: theme.line }]}>
                  <Tap aria-label="Fewer" disabled={choice.n <= 1} onPress={() => change({ n: choice.n - 1 })} style={styles.step} activeStyle={{ backgroundColor: theme.paper }}>
                    <Text style={[styles.body, { color: choice.n <= 1 ? theme.inkQuiet : theme.ink }]}>−</Text>
                  </Tap>
                  <Text aria-label="How many" aria-live="polite" style={[styles.body, styles.count, { color: theme.ink }]}>
                    {choice.n}
                  </Text>
                  <Tap aria-label="More" disabled={choice.n >= REPEAT_MAX} onPress={() => change({ n: choice.n + 1 })} style={styles.step} activeStyle={{ backgroundColor: theme.paper }}>
                    <Text style={[styles.body, { color: theme.ink }]}>+</Text>
                  </Tap>
                </View>
                {/* The days picked are a week's or a month's: another unit starts with none. */}
                {REPEAT_UNITS.map((unit) => radio(choice.unit === unit, unitWord(unit, choice.n), () => change(unit === choice.unit ? {} : { unit, on: [], weeks: [], days: [] })))}
                {choice.mode === 'after' && <Text style={[styles.small, styles.tail, { color: theme.inkSoft }]}>after the last is done</Text>}
              </View>
            </View>
            {/* Which days of the week, or of the month, it shows up on. With none picked it is
                the day the count started on. */}
            {choice.mode === 'every' && choice.unit === 'w' && (
              <View style={[styles.setting, { borderTopColor: theme.line }]}>
                <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>On</Text>
                <View role="group" aria-label="Days of the week" style={styles.group}>
                  {WEEKDAYS.map((w) => pick('on', on, w.day, w.name.slice(0, 2), w.name))}
                </View>
              </View>
            )}
            {choice.mode === 'every' && choice.unit === 'm' && (
              <View style={[styles.setting, { borderTopColor: theme.line }]}>
                <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>On</Text>
                <View role="radiogroup" aria-label="Dates or weekdays of the month" style={styles.group}>
                  {radio(!byWeekday, 'Dates', () => { if (byWeekday) change({ weeks: [], days: [] }); })}
                  {radio(byWeekday, 'Weekdays', () => { if (!byWeekday) toWeekdays(); })}
                </View>
              </View>
            )}
            {choice.mode === 'every' && choice.unit === 'm' && !byWeekday && (
              <View style={[styles.setting, { borderTopColor: theme.line }]}>
                <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>The</Text>
                <View style={styles.stack}>
                  <View role="group" aria-label="Days of the month" style={styles.month}>
                    {Array.from({ length: 31 }, (_, i) => pick('on', on, i + 1, String(i + 1), ordinal(i + 1)))}
                  </View>
                  <View role="group" aria-label="The end of the month" style={styles.row}>
                    {pick('on', on, LAST_DAY, 'Last day', 'Last day of the month', 'pill')}
                  </View>
                  <Text style={[styles.small, { color: theme.inkSoft }]}>
                    {on.length === 0 ? 'None picked: the date it starts on.' : on.some((d) => d > 28) ? 'In a shorter month the 29th, 30th and 31st are its last day.' : ' '}
                  </Text>
                </View>
              </View>
            )}
            {choice.mode === 'every' && choice.unit === 'm' && byWeekday && (
              <View style={[styles.setting, { borderTopColor: theme.line }]}>
                <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>The</Text>
                <View style={styles.stack}>
                  <View role="group" aria-label="Weeks of the month" style={styles.row}>
                    {MONTH_WEEKS.map((w) => pick('weeks', weeks, w, WEEK_WORDS[w]!, `The ${WEEK_WORDS[w]} week`, 'pill'))}
                  </View>
                  <View role="group" aria-label="Weekdays of those weeks" style={styles.row}>
                    {WEEKDAYS.map((w) => pick('days', days, w.day, w.name.slice(0, 2), w.name))}
                  </View>
                </View>
              </View>
            )}
            {choice.mode === 'every' && choice.unit === 'y' && (
              <View style={[styles.setting, { borderTopColor: theme.line }]}>
                <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>On</Text>
                <Text style={[styles.small, { color: theme.inkSoft }]}>The date it starts on.</Text>
              </View>
            )}
            {choice.mode === 'every' && (
              <View style={[styles.setting, { borderTopColor: theme.line }]}>
                <Text style={[styles.small, styles.name, { color: theme.inkSoft }]}>If still open</Text>
                <View role="radiogroup" aria-label="If the last one is still open" style={styles.group}>
                  {REPEAT_KEEPS.map((keep) => radio(choice.keep === keep, KEEP_WORDS[keep], () => change({ keep })))}
                </View>
              </View>
            )}
          </View>
          <View style={styles.row}>
            {many && plain(`Repeat ${many.length} lines: ${repeatLabel(choice).replace(/^./, (c) => c.toLowerCase())}`, () => cmdRepeatMany(many, choice, clock()), true)}
            {many && links.some((l) => l?.role === 'instance') && plain('Unlink these', () => cmdUnlinkRepeat(many, clock()))}
            {!many && !link && plain(`Repeat: ${repeatLabel(choice).replace(/^./, (c) => c.toLowerCase())}`, () => cmdMakeRepeat(id, choice, clock()), true)}
            {link?.role === 'instance' &&
              plain('Go to the template', () => {
                if (cmdOpenTemplate(id)) onOpenTemplate?.();
              })}
            {link?.role === 'instance' && plain('Unlink this one', () => cmdUnlinkRepeat([id], clock()))}
            {link?.role === 'template' && plain('Stop repeating', () => cmdStopRepeat(id))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  says: { flex: 1 },
  inside: { gap: 10, paddingTop: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // A set of choices inside a row: it wraps within the width it is given (a phone's).
  group: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, flexShrink: 1, flexGrow: 1, flexBasis: 200, maxWidth: '100%' },
  tail: { flexShrink: 1 },
  stack: { gap: 6, flexShrink: 1, flexGrow: 1, flexBasis: 200 },
  // A month's days, seven to a row.
  month: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, maxWidth: 7 * 36 + 6 * 4 },
  date: { width: 36, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 17 },
  body: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  small: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  choice: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderRadius: 17 },
  // The card and its rows: a setting's name in a column at the left, wrapping over its
  // choices where the window is narrow.
  card: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  summary: { flexDirection: 'row', alignItems: 'center', columnGap: 8, paddingVertical: 10, paddingHorizontal: 12 },
  loop: { fontSize: 20, lineHeight: 24 },
  setting: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6, paddingVertical: 8, paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth },
  name: { width: 96 },
  // Fewer, the count, more: one control.
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 17, overflow: 'hidden' },
  step: { width: 34, height: 32, alignItems: 'center', justifyContent: 'center' },
  count: { minWidth: 24, textAlign: 'center', fontWeight: '700' },
  action: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 4 },
  grow: { flexGrow: 1, alignItems: 'center' },
});
