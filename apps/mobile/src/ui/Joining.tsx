// All there is on screen from a sign-in until the account's rows are here (`joining` in the
// store, state/sync.ts): one quiet line, or why the first sync failed and two ways on.
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { forceSync, joiningCount, usePad } from '@hissypad/state'
import { supabase } from '../supabase'
import { signOutOthers } from '../widget'
import { clearShareToken } from '../capture'
import { serif, useTheme } from '../theme'

export function Joining() {
  const theme = useTheme()
  const sync = usePad((st) => st.sync)
  const pulled = usePad((st) => st.pulled)
  const failed = sync?.state === 'error'
  const link = [s.text, { color: theme.link, textDecorationLine: 'underline' as const }]
  return (
    <View style={s.fill} accessibilityLiveRegion="polite">
      {failed ? (
        <>
          <Text style={[s.text, { color: theme.inkMute }]}>Your pad could not be read: {sync.error ?? 'unknown error'}.</Text>
          <View style={s.ways}>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={forceSync}><Text style={link}>Try again</Text></Pressable>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => { signOutOthers(); void clearShareToken().finally(() => supabase?.auth.signOut()) }}><Text style={link}>Sign out</Text></Pressable>
          </View>
        </>
      ) : (
        <>
          <ActivityIndicator color={theme.inkMute} style={s.ring} />
          <Text style={[s.text, { color: theme.inkMute, fontStyle: 'italic' }]}>Getting your pad…</Text>
          {/* A line of its own that is there from the start, so the count moves nothing. */}
          <Text style={[s.text, s.count, { color: theme.inkMute }]}>{joiningCount(pulled)}</Text>
        </>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  text: { fontFamily: serif, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  ring: { marginBottom: 12 },
  count: { fontSize: 13, minHeight: 22, fontVariant: ['tabular-nums'] },
  ways: { flexDirection: 'row', gap: 24, marginTop: 12 },
})
