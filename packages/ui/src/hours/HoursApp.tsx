import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { openHours, type HoursStores } from '@hissypad/state/hours';

import { CategoriesScreen } from './CategoriesScreen';
import { todayShown, usePad } from '@hissypad/state';
import type { Slot } from '@hissypad/core/hours';

import { Settings } from './HoursSettings';
import { BrandContext } from './host';
import { FocusScreen, TodayScreen } from './FocusScreen';
import { LinesContext, type RenderLines } from './HostedLines';
import { StoresProvider, useDay } from './provider';
import { LINE, SchemeContext, serif, SIZE, useTheme } from './theme';

// Flags are hidden since 2026-11-27 (Kevin: kept for a later version): FlagsScreen and the
// flag store are still here, with no way in.
// 'focus' is home (Kevin, 2026-11-27, round 4): one hour. 'today' is Today, whole (since
// 2026-12-04; 'own' and 'scheduled', its two parts, were screens of their own before). The
// list of a day's hours (DayScreen) was deleted on 2026-12-03 (Kevin).
type Screen = 'focus' | 'today';

type Props = {
  // The host's own Light / Dark choice; null or absent follows the device.
  scheme?: 'light' | 'dark' | null;
  // The host's own pad editor for the lines of an open hour. Both apps hand one in;
  // without it (a screen under test) an open hour draws no lines.
  renderLines?: RenderLines;
  // The app's name, for the left of each screen's first row (host.tsx). The phone hands it
  // in; with it, the day's own menu is left out.
  brand?: ReactNode;
};

// The Hours mode, whole. It opens on one hour, the one the clock is in, as a pad of the
// lines put in it (FocusScreen): somewhere to stay while getting things done. From there:
// any other hour or day (its strip, its chevrons, its calendar), Today's lines with no hour
// and its schedule. The web app and the phone both mount this; it opens the hours' local
// rows on first use.
export function HoursApp({ scheme = null, renderLines, brand = null }: Props) {
  const { ready: stores, failed } = useHoursStores();
  // Today asked for from outside (a search hit in it, a widget): the store shows the day
  // and this goes to its screen, at mount and while mounted.
  const [screen, setScreen] = useState<Screen>(() => (todayShown() ? 'today' : 'focus'));
  useEffect(
    () =>
      usePad.subscribe((s, was) => {
        if (todayShown(s) && !todayShown(was)) setScreen('today');
      }),
    [],
  );
  // The hour the focus screen is on; null follows the clock.
  const [at, setAt] = useState<Slot | null>(null);

  const home = () => setScreen('focus');

  return (
    <SchemeContext.Provider value={scheme}>
    <BrandContext.Provider value={brand}>
      {!stores ? (
        <Notice title={failed ? 'Hours could not open its rows.' : 'Opening your hours.'} detail={failed} />
      ) : (
        <StoresProvider
          day={stores.day}
          categories={stores.categories}
          flags={stores.flags}
          sync={stores.sync}
          chimes={stores.chimes}>
          <LinesContext.Provider value={renderLines ?? null}>
            {screen === 'focus' ? (
              <FocusScreen at={at} onGo={setAt} onToday={() => setScreen('today')} />
            ) : (
              <TodayScreen onBack={home} />
            )}
          </LinesContext.Provider>
        </StoresProvider>
      )}
    </BrandContext.Provider>
    </SchemeContext.Provider>
  );
}

type CategoriesProps = Props & { onClose(): void };

// The category list on its own, for the top menu of both apps: categories are given to
// hours and to lines of the pad alike, so they are edited outside Hours.
export function CategoriesApp({ scheme = null, onClose }: CategoriesProps) {
  const stores = useHoursStores();
  return (
    <SchemeContext.Provider value={scheme}>
      {!stores.ready ? (
        <Notice title={stores.failed ? 'Hours could not open its rows.' : 'Opening your categories.'} detail={stores.failed} />
      ) : (
        <StoresProvider day={stores.ready.day} categories={stores.ready.categories} flags={stores.ready.flags}>
          <CategoriesScreen onBack={onClose} backLabel="Close" />
        </StoresProvider>
      )}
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
        <StoresProvider day={stores.ready.day} categories={stores.ready.categories} flags={stores.ready.flags} chimes={stores.ready.chimes}>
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
