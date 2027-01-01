// Settings, as a screen of its own (Kevin, 2026-11-28): the bottom nav's fifth cell. It has
// what the top bar's hamburger had, and what Hours' own menu had (its settings), laid out to
// be read: the lists to look at, then what is set up once, then the account. A new item is
// the nav's own + since 2026-12-09, and Search the app's name over every screen since
// 2026-12-16 (a tile at the top here before).
import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { FONT, pickColors, pickFont, pickScheme, serif, type Theme } from '../theme'
import * as Updates from 'expo-updates'
import { checkWords, colorTheme, COLOR_THEMES, fontChoice, phoneFonts, NAV_NAME, NAV_SAYS, navBig, navRest, type BuildCheck, type NavItem } from '@hissypad/core'
import { cmdClearWelcome, cmdFullRefresh, cmdMoveNav, cmdSetNavBig, cmdToggleNav, useNavChoice, syncBrief, syncRowShown, usePad, useSyncPlan, useThemeChoice, useWelcome, welcomeLeft } from '@hissypad/state'
import { supabase } from '../supabase'
import { applyUpdate, buildWords, canCheck, checkBuild } from '../build'
import { Account } from './Account'
import { deleteAccountMenu, exportMenu, openPrivacy, openTerms } from './Data'
import { openSync } from './Sync'
import { openFeedback } from './Feedback'
import { openDevices } from './Devices'
import { menu } from './Menu'
import { NavIcon } from './TopIcons'

export interface MenuActions {
  // To a screen that is a button here and no cell of the nav, or the new item's card.
  onGo(item: NavItem): void
  onDone(): void
  onDeleted(): void
  onTree(): void
  onSettings(): void
  onLog?: (() => void) | undefined // only where the debug log is on
  onTelegram?: (() => void) | undefined // only when signed in and the bot is made
}

export function MenuScreen({ theme, actions }: { theme: Theme; actions: MenuActions }) {
  const session = usePad((st) => st.session)
  // What is left of the welcome a first run was given: its row is here until it is cleared.
  useWelcome((st) => st.tick)
  const welcome = usePad((st) => welcomeLeft(st.all))
  // The account's plan as it was last heard: a row once billing is open, none before.
  const plan = useSyncPlan((st) => st.status)
  // Refresh from the server: the whole account read again (state's cmdFullRefresh). The row
  // says where it is, since the phone has no toast: at work, then how it went.
  const [refresh, setRefresh] = useState<'idle' | 'working' | 'done' | 'failed'>('idle')
  const fullRefresh = () => {
    if (refresh === 'working') return
    setRefresh('working')
    void cmdFullRefresh().then((how) => setRefresh(how === 'failed' ? 'failed' : 'done'), () => setRefresh('failed'))
  }
  const refreshSays =
    refresh === 'working' ? 'Reading your whole account again…'
    : refresh === 'done' ? "Done: this phone has the server's copy of everything"
    : refresh === 'failed' ? 'Could not read everything. Try again when you are online'
    : 'For when this phone shows something another device does not. Nothing you typed is lost'
  // The theme: the colors change at once; the font is in every style, made as the app
  // starts, so a new one is kept and the app starts again.
  const choice = useThemeChoice()
  const tick = (on: boolean, name: string) => (on ? `${name} ✓` : name)
  const colorsMenu = () =>
    menu('Colors', 'Each has a light and a dark side', [
      ...COLOR_THEMES.map((t) => ({ text: tick(t.key === choice.colors, t.name), onPress: () => pickColors(t.key) })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  const fontMenu = () =>
    menu('Font', 'HissyPad starts again to change it', [
      ...phoneFonts().map((f) => ({
        text: tick(f.key === FONT, f.name),
        onPress: () => {
          if (pickFont(f.key)) void Updates.reloadAsync().catch(() => menu('Font', 'Close HissyPad and open it again to see it.', [{ text: 'OK' }]))
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  const schemeMenu = () =>
    menu('Light or dark', undefined, [
      { text: tick(choice.scheme === 'system', 'As the phone has it'), onPress: () => pickScheme('system') },
      { text: tick(choice.scheme === 'light', 'Light'), onPress: () => pickScheme('light') },
      { text: tick(choice.scheme === 'dark', 'Dark'), onPress: () => pickScheme('dark') },
      { text: 'Cancel', style: 'cancel' as const },
    ])
  const schemeSays = choice.scheme === 'system' ? 'As the phone has it' : choice.scheme === 'dark' ? 'Dark' : 'Light'
  const row = (label: string, says: string, onPress: () => void, last = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={says} onPress={onPress} style={({ pressed }) => [s.row, !last && { borderBottomColor: theme.rule, borderBottomWidth: StyleSheet.hairlineWidth }, pressed && { backgroundColor: theme.accentFaint }]}>
      <View style={s.rowText}>
        <Text style={[s.label, { color: theme.ink }]}>{label}</Text>
        <Text style={[s.says, { color: theme.inkMute }]} numberOfLines={1}>{says}</Text>
      </View>
      <View style={[s.chevron, { borderColor: theme.inkMute }]} />
    </Pressable>
  )
  // What is not in the bottom nav, each a half-width button at the top, two to a row
  // (Kevin, 2026-12-29); under "Bottom nav" each one is put in the nav or left here, the
  // cells are put in order, and one is picked as the big button.
  const inNav = useNavChoice((st) => st.items)
  const bigKept = useNavChoice((st) => st.big)
  const big = navBig(inNav, bigKept)
  const rest = navRest(inNav)
  const pairs = rest.reduce<NavItem[][]>((rows, item, n) => (n % 2 === 0 ? [...rows, [item]] : [...rows.slice(0, -1), [...rows[rows.length - 1]!, item]]), [])
  const bigMenu = () =>
    menu('Big button', 'The round one that stands out in the nav', [
      ...inNav.map((item) => ({ text: tick(item === big, NAV_NAME[item]), onPress: () => cmdSetNavBig(item) })),
      { text: tick(big === null, 'None'), onPress: () => cmdSetNavBig(null) },
      { text: 'Cancel', style: 'cancel' as const },
    ])
  const half = (item: NavItem) => (
    <Pressable key={item} accessibilityRole="button" accessibilityLabel={NAV_NAME[item]} accessibilityHint={NAV_SAYS[item]} onPress={() => actions.onGo(item)} style={({ pressed }) => [s.half, { backgroundColor: pressed ? theme.accentFaint : theme.paperRaised, borderColor: theme.rule }]}>
      <NavIcon item={item} color={theme.ink} />
      <Text numberOfLines={1} style={[s.label, s.halfLabel, { color: theme.ink }]}>{NAV_NAME[item]}</Text>
    </Pressable>
  )
  // A row of the Bottom nav group: the cells first, in the nav's own order (the first is
  // the leftmost), each with an arrow up and down, then the ones that are buttons here.
  const arrow = (item: NavItem, by: -1 | 1, off: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`Move ${NAV_NAME[item]} ${by < 0 ? 'earlier' : 'later'} in the nav`} accessibilityState={{ disabled: off }} disabled={off} onPress={() => cmdMoveNav(item, by)} hitSlop={{ top: 8, bottom: 8 }} style={({ pressed }) => [s.arrow, pressed && { backgroundColor: theme.accentFaint }, off && { opacity: 0.25 }]}>
      <View style={[s.chevron, { borderColor: theme.ink, transform: [{ rotate: by < 0 ? '-45deg' : '135deg' }, { translateX: by < 0 ? -1 : 1 }, { translateY: by < 0 ? 1 : -1 }] }]} />
    </Pressable>
  )
  const navRow = (item: NavItem, last: boolean) => {
    const at = inNav.indexOf(item)
    const on = at >= 0
    return (
      <View key={item} style={[s.row, s.navRow, !last && { borderBottomColor: theme.rule, borderBottomWidth: StyleSheet.hairlineWidth }]}>
        <NavIcon item={item} color={theme.inkSoft} />
        <View style={s.rowText}>
          <Text style={[s.label, { color: theme.ink }]} numberOfLines={1}>{NAV_NAME[item]}</Text>
          <Text style={[s.says, { color: theme.inkMute }]} numberOfLines={1}>{!on ? 'A button at the top of Settings' : item === big ? `Cell ${at + 1}, the big button` : `Cell ${at + 1} of the nav`}</Text>
        </View>
        {on && arrow(item, -1, at === 0)}
        {on && arrow(item, 1, at === inNav.length - 1)}
        <Pressable accessibilityRole="switch" accessibilityLabel={`${NAV_NAME[item]} in the bottom nav`} accessibilityState={{ checked: on }} onPress={() => cmdToggleNav(item)} hitSlop={8} style={s.boxTap}>
          <View style={[s.box, { borderColor: on ? theme.ink : theme.inkMute, backgroundColor: on ? theme.ink : 'transparent' }]}>
            {on && <Text style={[s.tick, { color: theme.paper }]}>✓</Text>}
          </View>
        </Pressable>
      </View>
    )
  }
  const group = (title: string, children: ReactNode) => (
    <View style={s.group}>
      <Text accessibilityRole="header" style={[s.heading, { color: theme.inkMute }]}>{title.toUpperCase()}</Text>
      <View style={[s.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>{children}</View>
    </View>
  )
  return (
    <ScrollView style={s.root} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {pairs.length > 0 && (
        <View style={s.halves}>
          {pairs.map((pair) => (
            <View key={pair[0]} style={s.pair}>
              {pair.map(half)}
              {pair.length === 1 && <View style={s.halfGap} />}
            </View>
          ))}
        </View>
      )}
      {group('Look back', <>
        {row('Recently done', 'What was crossed out, newest first', actions.onDone, true)}
      </>)}
      {group('Set up', <>
        {welcome > 0 && row('Clear the welcome', 'Removes the sample lines you have not changed', () => void cmdClearWelcome())}
        {row('Hours settings', 'When a day starts, and the chimes', actions.onSettings)}
        {/* What Delete took: in no pad, not in the Archive, not in Search. Restored from here. */}
        {row('Full tree', 'The Inbox and every pad as one outline', actions.onTree)}
        {row('Deleted', 'Lines you deleted: restore one from here', actions.onDeleted, !actions.onLog)}
        {actions.onLog && row('Debug log', 'Every op, selection and sync step', actions.onLog, true)}
      </>)}
      {group('Bottom nav', <>
        {[...inNav, ...rest].map((item) => navRow(item, false))}
        {row('Big button', big ? NAV_NAME[big] : 'None', bigMenu, true)}
      </>)}
      {group('Theme', <>
        {row('Colors', colorTheme(choice.colors).name, colorsMenu)}
        {row('Font', fontChoice(FONT).name, fontMenu)}
        {row('Light or dark', schemeSays, schemeMenu, true)}
      </>)}
      {actions.onTelegram && group('Ask', <>
        {row('Telegram', 'A chat bot that answers about your lines', actions.onTelegram, true)}
      </>)}
      {group('Help', <>
        {row('Feedback…', 'Tell Kevin what works and what does not', () => openFeedback(session !== null), true)}
      </>)}
      {group('Take out', <>
        {row('Export…', 'Every pad as plain text, or everything as JSON', exportMenu, true)}
      </>)}
      <View style={s.group}>
        <Text accessibilityRole="header" style={[s.heading, { color: theme.inkMute }]}>ACCOUNT</Text>
        <Account theme={theme} />
        {supabase && session && (
          <View style={[s.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
            {syncRowShown(plan) && row('Sync…', syncBrief(plan), () => void openSync())}
            {row('Refresh from the server', refreshSays, fullRefresh)}
            {row('Devices…', 'Where you are signed in. Name a device, or sign a lost one out', openDevices)}
            {row('Delete account…', 'Removes your account and everything in it from the server', () => deleteAccountMenu(session.user.email ?? null), true)}
          </View>
        )}
      </View>
      <Text style={[s.says, s.foot, { color: theme.inkMute }]}>
        <Text onPress={openPrivacy} accessibilityRole="link">Privacy</Text> · <Text onPress={openTerms} accessibilityRole="link">Terms</Text>
      </Text>
      <BuildLine theme={theme} />
    </ScrollView>
  )
}

// Which build and update this is (selectable, to copy into a report), and under it whether
// the channel has a newer update, with a link that fetches it and starts the app again
// (Kevin, 2026-12-23). It asks once when the screen opens.
function BuildLine({ theme }: { theme: Theme }) {
  const [check, setCheck] = useState<BuildCheck | null>(canCheck() ? 'checking' : null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!canCheck()) return
    let on = true
    void checkBuild().then((c) => { if (on) setCheck(c) })
    return () => { on = false }
  }, [])
  const words = check ? checkWords(check, 'restart') : null
  const act = () => {
    if (words?.does === 'check') {
      setCheck('checking')
      void checkBuild().then(setCheck)
    } else if (words?.does === 'update') {
      setBusy(true)
      void applyUpdate().then((ok) => { if (!ok) { setBusy(false); setCheck('failed') } })
    }
  }
  return (
    <View style={s.build}>
      <Text selectable accessibilityLabel="Version" style={[s.says, s.foot, { color: theme.inkMute }]}>{buildWords().join('\n')}</Text>
      {words && (
        <Text accessibilityLiveRegion="polite" style={[s.says, s.foot, { color: theme.inkMute }]}>
          {busy ? 'Fetching the update…' : words.says}
          {words.link && !busy && <Text> <Text onPress={act} accessibilityRole="link" style={[s.buildLink, { color: theme.link }]}>{words.link}</Text></Text>}
        </Text>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 32, gap: 22 },
  group: { gap: 8 },
  heading: { fontFamily: serif, fontSize: 12, letterSpacing: 0.8, paddingHorizontal: 4 },
  card: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  row: { minHeight: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, gap: 12 },
  rowText: { flex: 1 },
  halves: { gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  half: { flex: 1, minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2 },
  halfGap: { flex: 1 },
  navRow: { gap: 10, paddingRight: 8 },
  arrow: { width: 34, height: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  boxTap: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center' },
  halfLabel: { flexShrink: 1 },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  tick: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
  label: { fontFamily: serif, fontSize: 17 },
  says: { fontFamily: serif, fontSize: 13, lineHeight: 17 },
  foot: { textAlign: 'center' },
  build: { marginTop: -12 },
  buildLink: { textDecorationLine: 'underline' },
  chevron: { width: 8, height: 8, borderRightWidth: 1.5, borderTopWidth: 1.5, transform: [{ rotate: '45deg' }] },
})
