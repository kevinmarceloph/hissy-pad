import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useStore } from 'zustand';

import { CHIME_CHOICES, chimesSpoken, chimeTimes, clockLabel, filledSpoken, hourLabel, ranDayLabel, HOURS, minuteLabel, sleepSpoken, stepSleepHour, toggleChime } from '@hissypad/core/hours';
import { chimeLog, getChimePlatform, readChimeLog } from '@hissypad/state/hours';

import { useChimes } from './provider';
import { Tap } from './Tap';
import { ROW, serif, SMALL, useTheme } from './theme';

// Hours' settings, drawn by each app's own Settings (HoursSettingsApp): the web's dialog
// and the phone's sheet. They were a panel of the list of a day's hours until 2026-12-01.

// The device's settings: the hour a day starts at, and the chimes.
export function Settings({ start, onStart }: { start: number; onStart(hour: number): void }) {
  const theme = useTheme();
  const chimesNeedThePageOpen = getChimePlatform()?.needsPageOpen ?? false;
  const soundChime = getChimePlatform()?.sound ?? null;
  const chimes = useChimes((s) => s.minutes);
  const chimesSupported = useChimes((s) => s.supported);
  const chimeOutcome = useChimes((s) => s.outcome);
  const setChimes = useChimes((s) => s.set);
  const sleep = useChimes((s) => s.sleep);
  const setSleep = useChimes((s) => s.setSleep);
  const filledQuiet = useChimes((s) => s.filledQuiet);
  const setFilledQuiet = useChimes((s) => s.setFilledQuiet);
  const chimeLimit = getChimePlatform()?.limit ?? null;
  const overLimit = chimeLimit !== null && sleep.on && chimeTimes(chimes, sleep).length > chimeLimit;
  // One end of the sleeping time: the hour with a step back and a step on at its sides.
  const sleepEnd = (name: 'from' | 'to', label: string) => {
    const other = name === 'from' ? sleep.to : sleep.from;
    const step = (by: 1 | -1) => void setSleep({ ...sleep, [name]: stepSleepHour(sleep[name], by, other) });
    const button = (by: 1 | -1) => (
      <Tap
        aria-label={`${label} an hour ${by === 1 ? 'later' : 'earlier'}`}
        onPress={() => step(by)}
        style={[styles.choice, styles.step, { borderColor: theme.line }]}
        activeStyle={{ borderColor: theme.ink }}>
        <Text style={[styles.count, { color: theme.ink }]}>{by === 1 ? '+' : '\u2212'}</Text>
      </Tap>
    );
    return (
      <View style={styles.sleepEnd}>
        <Text style={[styles.count, styles.sleepLabel, { color: theme.inkSoft }]}>{label}</Text>
        {button(-1)}
        <Text aria-label={`${label} ${hourLabel(sleep[name])}`} style={[styles.count, styles.sleepHour, { color: theme.ink }]}>
          {hourLabel(sleep[name])}
        </Text>
        {button(1)}
      </View>
    );
  };

  return (
        <>
          <View style={styles.setting}>
            <Text role="heading" aria-level={2} style={[styles.settingTitle, { color: theme.ink }]}>
              Day starts at {hourLabel(start)}
            </Text>
            <Text style={[styles.count, { color: theme.inkSoft }]}>
              A day runs from this hour to the same hour the next day.
            </Text>
            <View role="radiogroup" aria-label="Day starts at" style={styles.choices}>
              {HOURS.map((hour) => {
                const on = hour === start;
                return (
                  <Tap
                    key={hour}
                    role="radio"
                    aria-checked={on}
                    aria-label={hourLabel(hour)}
                    onPress={() => onStart(hour)}
                    style={[styles.choice, { borderColor: on ? theme.ink : theme.line }, on && { backgroundColor: theme.ink }]}
                    activeStyle={{ borderColor: theme.ink }}>
                    <Text style={[styles.count, { color: on ? theme.paper : theme.ink }, on && { fontWeight: '700' }]}>
                      {hourLabel(hour)}
                    </Text>
                  </Tap>
                );
              })}
            </View>
          </View>
          {chimesSupported && (
            <View style={styles.setting}>
              <Text role="heading" aria-level={2} style={[styles.settingTitle, { color: theme.ink }]}>
                {chimesSpoken(chimes)}
              </Text>
              <Text style={[styles.count, { color: theme.inkSoft }]}>
                Minutes past every hour to chime. Pick as many as you like.
                {chimesNeedThePageOpen ? ' A browser can only chime while this page is open.' : ''}
              </Text>
              <View role="group" aria-label="Chime at" style={styles.choices}>
                {CHIME_CHOICES.map((minute) => {
                  const on = chimes.includes(minute);
                  return (
                    <Tap
                      key={minute}
                      role="checkbox"
                      aria-checked={on}
                      aria-label={minuteLabel(minute)}
                      onPress={() => void setChimes(toggleChime(chimes, minute))}
                      style={[styles.choice, { borderColor: on ? theme.ink : theme.line }, on && { backgroundColor: theme.ink }]}
                      activeStyle={{ borderColor: theme.ink }}>
                      <Text style={[styles.count, { color: on ? theme.paper : theme.ink }, on && { fontWeight: '700' }]}>
                        {on ? '\u2713 ' : ''}
                        {minuteLabel(minute)}
                      </Text>
                    </Tap>
                  );
                })}
              </View>
              {chimeOutcome === 'sound' && (
                <Text role="status" style={[styles.count, { color: theme.inkSoft }]}>
                  This browser is not showing notifications for HissyPad, so a chime is a sound only.
                </Text>
              )}
              {chimeOutcome === 'denied' && (
                <Text role="alert" style={[styles.count, { color: theme.accent }]}>
                  Notifications are turned off for HissyPad. Allow them in Settings, then try again.
                </Text>
              )}
              {soundChime && (
                <Tap
                  onPress={soundChime}
                  style={[styles.retry, styles.footerButton, styles.hear, { borderColor: theme.ink }]}
                  activeStyle={{ backgroundColor: theme.paperRaised }}>
                  <Text style={[styles.footerText, { color: theme.ink }]}>Hear it</Text>
                </Tap>
              )}
            </View>
          )}
          {chimesSupported && (
            <View style={styles.setting}>
              <Text role="heading" aria-level={2} style={[styles.settingTitle, { color: theme.ink }]}>
                {sleepSpoken(sleep)}
              </Text>
              <Text style={[styles.count, { color: theme.inkSoft }]}>
                No chimes during these hours, every day.
              </Text>
              <View style={styles.choices}>
                <Tap
                  role="checkbox"
                  aria-checked={sleep.on}
                  aria-label="Sleeping time"
                  onPress={() => void setSleep({ ...sleep, on: !sleep.on })}
                  style={[styles.choice, styles.sleepToggle, { borderColor: sleep.on ? theme.ink : theme.line }, sleep.on && { backgroundColor: theme.ink }]}
                  activeStyle={{ borderColor: theme.ink }}>
                  <Text style={[styles.count, { color: sleep.on ? theme.paper : theme.ink }, sleep.on && { fontWeight: '700' }]}>
                    {sleep.on ? '\u2713 On' : 'Off'}
                  </Text>
                </Tap>
              </View>
              {sleep.on && (
                <View style={styles.sleepEnds}>
                  {sleepEnd('from', 'From')}
                  {sleepEnd('to', 'Until')}
                </View>
              )}
              {overLimit && (
                <Text role="status" style={[styles.count, { color: theme.inkSoft }]}>
                  This phone holds {chimeLimit} chimes a day. With this many, the last ones before the sleeping time are left out.
                </Text>
              )}
            </View>
          )}
          {chimesSupported && (
            <View style={styles.setting}>
              <Text role="heading" aria-level={2} style={[styles.settingTitle, { color: theme.ink }]}>
                {filledSpoken(filledQuiet)}
              </Text>
              <Text style={[styles.count, { color: theme.inkSoft }]}>
                {filledQuiet
                  ? 'An hour that already has lines in it does not chime: on the hour it lists the ones left to do instead.'
                  : 'Every hour chimes, with lines in it or not, and none lists its items on the hour.'}
              </Text>
              <View style={styles.choices}>
                <Tap
                  role="checkbox"
                  aria-checked={filledQuiet}
                  aria-label="No chimes in an hour with items"
                  onPress={() => void setFilledQuiet(!filledQuiet)}
                  style={[styles.choice, styles.sleepToggle, { borderColor: filledQuiet ? theme.ink : theme.line }, filledQuiet && { backgroundColor: theme.ink }]}
                  activeStyle={{ borderColor: theme.ink }}>
                  <Text style={[styles.count, { color: filledQuiet ? theme.paper : theme.ink }, filledQuiet && { fontWeight: '700' }]}>
                    {filledQuiet ? '\u2713 On' : 'Off'}
                  </Text>
                </Tap>
              </View>
            </View>
          )}
          {chimesSupported && <ChimesRung ahead={!chimesNeedThePageOpen} />}
        </>
  );
}
// The chimes that rang on this device, the newest first (Kevin, 2026-12-15). One is new
// until this list is looked at, or until a later hour has chimed: the ones that were new
// when the list was opened stay marked while it is open, in words, not by color alone.
// `ahead`: a phone, whose list is what it had scheduled.
const RUNG_SHOWN = 40;
function ChimesRung({ ahead }: { ahead: boolean }) {
  const theme = useTheme();
  const entries = useStore(chimeLog, (s) => s.entries);
  // Every one seen unread while the list is open, one that rings meanwhile included.
  const [fresh] = useState(() => new Set<string>());
  for (const e of entries) if (!e.read) fresh.add(`${e.at}:${e.kind}`);
  useEffect(() => readChimeLog(), [entries]);
  const now = new Date();
  const shown = entries.slice(-RUNG_SHOWN).reverse();
  return (
    <View style={styles.setting}>
      <Text role="heading" aria-level={2} style={[styles.settingTitle, { color: theme.ink }]}>
        Chimes that rang
      </Text>
      <Text style={[styles.count, { color: theme.inkSoft }]}>
        {shown.length === 0
          ? 'None on this device yet.'
          : ahead
            ? 'On this device, the newest first: what was scheduled to ring.'
            : 'On this device, the newest first.'}
      </Text>
      {shown.length > 0 && (
        <View role="list" aria-label="Chimes that rang" style={styles.rung}>
          {shown.map((e) => {
            const at = new Date(e.at);
            const isNew = fresh.has(`${e.at}:${e.kind}`);
            return (
              <View key={`${e.at}:${e.kind}`} role="listitem" style={[styles.rang, { borderColor: theme.line }]}>
                <Text style={[styles.count, { color: theme.inkSoft }]}>
                  {ranDayLabel(at, now)} {clockLabel(at)}
                  {isNew ? <Text style={{ color: theme.ink, fontWeight: '700' }}>{'  \u25CF New'}</Text> : null}
                </Text>
                <Text style={[styles.count, { color: theme.ink }, isNew && { fontWeight: '700' }]}>{e.title}</Text>
                {e.body ? <Text style={[styles.count, { color: theme.ink }]}>{e.body}</Text> : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rung: { gap: 0 },
  rang: { paddingVertical: 8, borderTopWidth: 1 },
  retry: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 4 },
  count: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  setting: { gap: 8 },
  settingTitle: { fontFamily: serif, fontSize: SMALL, lineHeight: 20, fontWeight: '700' },
  footerButton: { paddingHorizontal: 10 },
  footerText: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  hear: { alignSelf: 'flex-start' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  step: { minWidth: ROW },
  sleepToggle: { paddingHorizontal: 12 },
  sleepEnds: { gap: 6 },
  sleepEnd: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sleepLabel: { minWidth: 44 },
  sleepHour: { minWidth: 48, textAlign: 'center', fontWeight: '700' },
  choice: { minWidth: 56, minHeight: ROW, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 4 },
});
