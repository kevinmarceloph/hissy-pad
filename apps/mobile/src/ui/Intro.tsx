// The intro card (state/welcome.ts, `INTRO`): what a first run sees before the welcome pad,
// the pitch in three lines and a Start button, as a sheet over the whole screen. Shown once,
// by the session that made the welcome; nothing is kept, since a first run happens once.
import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { INTRO, isFirstRun } from '@hissypad/state'
import { serif, type Theme, SHEET_TOP } from '../theme'

export function Intro({ theme }: { theme: Theme }) {
  const [open, setOpen] = useState(isFirstRun)
  if (!open) return null
  const close = () => setOpen(false)
  return (
    <Modal visible animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={[s.root, { backgroundColor: theme.paper }]}>
        {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP }} />}
        <ScrollView contentContainerStyle={s.content}>
          <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]}>{INTRO.title}</Text>
          <Text style={[s.says, { color: theme.inkSoft }]}>{INTRO.says}</Text>
          {INTRO.points.map(([name, says], i) => (
            <View key={name} style={[s.point, { borderTopColor: theme.rule }]}>
              <Text style={[s.number, { color: theme.accent }]}>{i + 1}</Text>
              <View style={s.pointText}>
                <Text style={[s.name, { color: theme.ink }]}>{name}</Text>
                <Text style={[s.says, { color: theme.inkSoft }]}>{says}</Text>
              </View>
            </View>
          ))}
          <Text style={[s.foot, { color: theme.inkMute }]}>{INTRO.foot}</Text>
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel={INTRO.start} onPress={close} style={({ pressed }) => [s.start, { backgroundColor: theme.ink, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[s.startText, { color: theme.paper }]}>{INTRO.start}</Text>
        </Pressable>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24, paddingBottom: 32 },
  content: { paddingTop: 48, paddingBottom: 24, gap: 14 },
  title: { fontFamily: serif, fontSize: 30, lineHeight: 36 },
  says: { fontFamily: serif, fontSize: 17, lineHeight: 26 },
  point: { flexDirection: 'row', gap: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  number: { fontFamily: serif, fontSize: 20, lineHeight: 26, fontWeight: '700', width: 16 },
  pointText: { flex: 1, gap: 2 },
  name: { fontFamily: serif, fontSize: 19, lineHeight: 26, fontWeight: '700' },
  foot: { fontFamily: serif, fontSize: 14, lineHeight: 20, marginTop: 8 },
  start: { minHeight: 52, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  startText: { fontFamily: serif, fontSize: 19, fontWeight: '700' },
})
