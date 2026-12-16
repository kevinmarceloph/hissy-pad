// Settings, as a screen of its own (Kevin, 2026-11-28): the bottom nav's fifth cell. It has
// what the top bar's Search and hamburger had, and what Hours' own menu had (its settings),
// laid out to be read: Search first, then the lists to look at, then what is set up once,
// then the account. A new item is the nav's own + since 2026-12-09.
import type { ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { serif, type Theme } from '../theme'
import { cmdClearWelcome, usePad, useWelcome, welcomeLeft } from '@hissypad/state'
import { supabase } from '../supabase'
import { buildWords } from '../build'
import { Account } from './Account'
import { deleteAccountMenu, exportMenu, openPrivacy, openTerms } from './Data'
import { SearchIcon } from './TopIcons'

export interface MenuActions {
  onSearch(): void
  onDone(): void
  onDeleted(): void
  onSettings(): void
  onLog?: (() => void) | undefined // only where the debug log is on
  onTelegram?: (() => void) | undefined // only when signed in and the bot is made
}

export function MenuScreen({ theme, actions }: { theme: Theme; actions: MenuActions }) {
  const session = usePad((st) => st.session)
  // What is left of the welcome a first run was given: its row is here until it is cleared.
  useWelcome((st) => st.tick)
  const welcome = usePad((st) => welcomeLeft(st.all))
  const tile = (label: string, hint: string, icon: ReactNode, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} style={({ pressed }) => [s.tile, { backgroundColor: theme.paperRaised, borderColor: pressed ? theme.accent : theme.rule }]}>
      {icon}
      <Text style={[s.tileText, { color: theme.ink }]}>{label}</Text>
      <Text style={[s.says, { color: theme.inkMute }]} numberOfLines={2}>{hint}</Text>
    </Pressable>
  )
  const row = (label: string, says: string, onPress: () => void, last = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={says} onPress={onPress} style={({ pressed }) => [s.row, !last && { borderBottomColor: theme.rule, borderBottomWidth: StyleSheet.hairlineWidth }, pressed && { backgroundColor: theme.accentFaint }]}>
      <View style={s.rowText}>
        <Text style={[s.label, { color: theme.ink }]}>{label}</Text>
        <Text style={[s.says, { color: theme.inkMute }]} numberOfLines={1}>{says}</Text>
      </View>
      <View style={[s.chevron, { borderColor: theme.inkMute }]} />
    </Pressable>
  )
  const group = (title: string, children: ReactNode) => (
    <View style={s.group}>
      <Text accessibilityRole="header" style={[s.heading, { color: theme.inkMute }]}>{title.toUpperCase()}</Text>
      <View style={[s.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>{children}</View>
    </View>
  )
  return (
    <ScrollView style={s.root} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.tiles}>
        {tile('Search', 'A line in any pad or in the Archive', <SearchIcon color={theme.ink} />, actions.onSearch)}
      </View>
      {group('Look back', <>
        {row('Recently done', 'What was crossed out, newest first', actions.onDone, true)}
      </>)}
      {group('Set up', <>
        {welcome > 0 && row('Clear the welcome', 'Removes the sample lines you have not changed', () => void cmdClearWelcome())}
        {row('Hours settings', 'When a day starts, and the chimes', actions.onSettings)}
        {/* What Delete took: in no pad, not in the Archive, not in Search. Restored from here. */}
        {row('Deleted', 'Lines you deleted: restore one from here', actions.onDeleted, !actions.onLog)}
        {actions.onLog && row('Debug log', 'Every op, selection and sync step', actions.onLog, true)}
      </>)}
      {actions.onTelegram && group('Ask', <>
        {row('Telegram', 'A chat bot that answers about your lines', actions.onTelegram, true)}
      </>)}
      {group('Take out', <>
        {row('Export…', 'Every pad as plain text, or everything as JSON', exportMenu, true)}
      </>)}
      <View style={s.group}>
        <Text accessibilityRole="header" style={[s.heading, { color: theme.inkMute }]}>ACCOUNT</Text>
        <Account theme={theme} />
        {supabase && session && (
          <View style={[s.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
            {row('Delete account…', 'Removes your account and everything in it from the server', () => deleteAccountMenu(session.user.email ?? null), true)}
          </View>
        )}
      </View>
      <Text style={[s.says, s.foot, { color: theme.inkMute }]}>
        <Text onPress={openPrivacy} accessibilityRole="link">Privacy</Text> · <Text onPress={openTerms} accessibilityRole="link">Terms</Text>
      </Text>
      {/* Which build and update this is: selectable, to copy into a report. */}
      <Text selectable accessibilityLabel="Version" style={[s.says, s.foot, s.build, { color: theme.inkMute }]}>{buildWords().join('\n')}</Text>
    </ScrollView>
  )
}

const s = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 32, gap: 22 },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1, minHeight: 84, padding: 14, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2, gap: 6, alignItems: 'flex-start' },
  tileText: { fontFamily: serif, fontSize: 18, fontWeight: '700', marginTop: 4 },
  group: { gap: 8 },
  heading: { fontFamily: serif, fontSize: 12, letterSpacing: 0.8, paddingHorizontal: 4 },
  card: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  row: { minHeight: 58, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, gap: 12 },
  rowText: { flex: 1 },
  label: { fontFamily: serif, fontSize: 17 },
  says: { fontFamily: serif, fontSize: 13, lineHeight: 17 },
  foot: { textAlign: 'center' },
  build: { marginTop: -12 },
  chevron: { width: 8, height: 8, borderRightWidth: 1.5, borderTopWidth: 1.5, transform: [{ rotate: '45deg' }] },
})
