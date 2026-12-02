import { StyleSheet, Text, View } from 'react-native';

import { CHIME_CHOICES, chimesSpoken, hourLabel, HOURS, minuteLabel, toggleChime } from '@hissypad/core/hours';
import { getChimePlatform } from '@hissypad/state/hours';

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
        </>
  );
}
const styles = StyleSheet.create({
  retry: { minHeight: ROW, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 4 },
  count: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  setting: { gap: 8 },
  settingTitle: { fontFamily: serif, fontSize: SMALL, lineHeight: 20, fontWeight: '700' },
  footerButton: { paddingHorizontal: 10 },
  footerText: { fontFamily: serif, fontSize: SMALL, lineHeight: 20 },
  hear: { alignSelf: 'flex-start' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { minWidth: 56, minHeight: ROW, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 4 },
});
