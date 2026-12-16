// The one nudge to sign in (state/welcome.ts): a line over the bottom nav, once the person
// has typed lines worth keeping and is not signed in. Sign in goes to the menu, where the
// account is; either answer is this device's last word.
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { cmdDismissSyncNudge, syncNudgeDue, usePad, useWelcome } from '@hissypad/state'
import { serif, type Theme } from '../theme'
import { supabase } from '../supabase'

export function SyncNudge({ theme, onSignIn }: { theme: Theme; onSignIn(): void }) {
  const due = usePad((st) => syncNudgeDue(st, useWelcome.getState()))
  const open = useWelcome((st) => st.nudge)
  if (!supabase || !due || !open) return null
  const button = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8} style={s.button}>
      <Text style={[s.link, { color: theme.accent }]}>{label}</Text>
    </Pressable>
  )
  return (
    <View accessibilityRole="alert" style={[s.bar, { backgroundColor: theme.paperRaised, borderTopColor: theme.rule }]}>
      <Text style={[s.text, { color: theme.ink }]}>Your lines are saved on this device only. Sign in to have them on every device.</Text>
      <View style={s.buttons}>
        {button('Sign in', () => { cmdDismissSyncNudge(); onSignIn() })}
        {button('Not now', cmdDismissSyncNudge)}
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  bar: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth * 2, gap: 6 },
  text: { fontFamily: serif, fontSize: 15, lineHeight: 21 },
  buttons: { flexDirection: 'row', gap: 24 },
  button: { minHeight: 32, justifyContent: 'center' },
  link: { fontFamily: serif, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
})
