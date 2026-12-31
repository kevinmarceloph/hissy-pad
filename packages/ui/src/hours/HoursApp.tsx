import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { openHours, type HoursStores } from '@hissypad/state/hours';

import type { Slot } from '@hissypad/core/hours';

import { Settings } from './HoursSettings';
import { AddDragContext, BrandContext, type AddDragHost } from './host';
import { FocusScreen, TodayScreen } from './FocusScreen';
import { LinesContext, type RenderLines } from './HostedLines';
import { StoresProvider, useDay } from './provider';
import { TimeblockScreen } from './TimeblockScreen';
import { LINE, SchemeContext, serif, SIZE, useTheme } from './theme';

// Flags are hidden since 2026-11-27 (Kevin: kept for a later version): FlagsScreen and the
// flag store are still here, with no way in.
// 'focus' is Hours (Kevin, 2026-11-27, round 4): one hour. 'today' is Today, whole: a mode
// of its own in both apps, between Hours and Pad (Kevin, 2026-12-04; a screen behind Hours'
// Today button for a few hours before that). The host says which is on screen. The list of
// a day's hours (DayScreen) was deleted on 2026-12-03 (Kevin). 'future' and 'remind' are Later's
// two halves (Kevin, 2026-12-11: "Today/Future/Remind"), each a screen of its own for a host
// that has a way to it beside Today's (the web's sidebar): there `split` takes the tabs off
// the Today screen. With no `split` the three are the Today screen's tabs, and the host
// says 'today'.
// 'blocks' is Timeblock (Kevin, 2026-12-28): the day as blocks of hours, each given to a pad,
// beside Hours.
export type HoursScreen = 'focus' | 'today' | 'future' | 'remind' | 'blocks';

type Props = {
  // The host's own Light / Dark choice; null or absent follows the device.
  scheme?: 'light' | 'dark' | null;
  // The host's own pad editor for the lines of an open hour. Both apps hand one in;
  // without it (a screen under test) an open hour draws no lines.
  renderLines?: RenderLines;
  // The app's name, for the left of each screen's first row (host.tsx). The phone hands it
  // in; with it, the day's own menu is left out.
  brand?: ReactNode;
  // Which of the two screens to draw: the hour (Hours) or the day (Today).
  screen?: HoursScreen;
  // Today, Future and Remind are three screens the host goes to itself: none draws the tabs.
  split?: boolean;
  // A number the host changes to bring the hour's screen back to the hour it is now (the
  // phone, when the Current hour widget is tapped).
  now?: number;
  // The host's drag for the floating + of Today and Later (host.tsx); without it the + only
  // takes a tap.
  addDrag?: AddDragHost;
  // The hour the focus screen is on (null: the one the clock is in), for a host that keeps
  // it itself: the web has it in its address, so a link or a reload opens the same hour.
  // With `onAt` the host is asked for every change; without, the screen keeps its own.
  at?: Slot | null;
  onAt?: (slot: Slot | null) => void;
  // Timeblock's way to a block's pad (null: the Inbox): the host opens it.
  onPad?: (pad: string | null) => void;
};

// The Hours mode, whole. It opens on one hour, the one the clock is in, as a pad of the
// lines put in it (FocusScreen): somewhere to stay while getting things done. From there:
// any other hour or day (its strip, its chevrons, its calendar), Today's lines with no hour
// and its schedule. The web app and the phone both mount this; it opens the hours' local
// rows on first use.
export function HoursApp({ scheme = null, renderLines, brand = null, screen = 'focus', split = false, now = 0, addDrag, at: hostAt = null, onAt, onPad }: Props) {
  const { ready: stores, failed } = useHoursStores();
  // The hour the focus screen is on; null follows the clock.
  const [ownAt, setOwnAt] = useState<Slot | null>(null);
  useEffect(() => setOwnAt(null), [now]);
  const at = onAt ? hostAt : ownAt;
  const setAt = onAt ?? setOwnAt;

  return (
    <SchemeContext.Provider value={scheme}>
    <BrandContext.Provider value={brand}>
      {!stores ? (
        <Notice title={failed ? 'Hours could not open its rows.' : 'Opening your hours.'} detail={failed} />
      ) : (
        <StoresProvider
          day={stores.day}
          flags={stores.flags}
          sync={stores.sync}
          chimes={stores.chimes}
          blocks={stores.blocks}>
          <LinesContext.Provider value={renderLines ?? null}>
          <AddDragContext.Provider value={addDrag ?? null}>
            {screen === 'blocks' ? (
              <TimeblockScreen {...(onPad ? { onPad } : {})} />
            ) : screen === 'focus' ? (
              <FocusScreen at={at} onGo={setAt} />
            ) : (
              <TodayScreen only={split ? screen : null} />
            )}
          </AddDragContext.Provider>
          </LinesContext.Provider>
        </StoresProvider>
      )}
    </BrandContext.Provider>
    </SchemeContext.Provider>
  );
}

// Hours' settings on their own, for a host that has them in its own menu (the phone, whose
// Hours has no menu of its own).
export function HoursSettingsApp({ scheme = null }: Pick<Props, 'scheme'>) {
  const stores = useHoursStores();
  return (
    <SchemeContext.Provider value={scheme}>
      {!stores.ready ? (
        <Notice title={stores.failed ? 'Hours could not open its rows.' : 'Opening your settings.'} detail={stores.failed} />
      ) : (
        <StoresProvider day={stores.ready.day} flags={stores.ready.flags} chimes={stores.ready.chimes}>
          <SettingsBody />
        </StoresProvider>
      )}
    </SchemeContext.Provider>
  );
}

function SettingsBody() {
  const start = useDay((s) => s.start);
  const setStart = useDay((s) => s.setStart);
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.settings}>
      <Settings start={start} onStart={(hour) => void setStart(hour)} />
    </ScrollView>
  );
}

function useHoursStores(): { ready: HoursStores | null; failed: string | null } {
  const [ready, setReady] = useState<HoursStores | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    openHours().then(
      (opened) => live && setReady(opened),
      (cause: unknown) => live && setFailed(cause instanceof Error ? cause.message : String(cause)),
    );
    return () => {
      live = false;
    };
  }, []);
  return { ready, failed };
}

function Notice({ title, detail }: { title: string; detail: string | null }) {
  const theme = useTheme();
  return (
    <View role={detail ? 'alert' : undefined} style={[styles.notice, { backgroundColor: theme.paper }]}>
      <Text style={[styles.text, { color: theme.ink }]}>{title}</Text>
      {detail && <Text style={[styles.text, { color: theme.inkSoft }]}>{detail}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  settings: { gap: 20, padding: 20 },
  notice: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  text: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, textAlign: 'center', maxWidth: 480 },
});
