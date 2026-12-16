// All there is on screen while the server has said this build is too old to sync (`block`
// in state's floor.ts): what is needed, and one button. Nothing behind it can be reached,
// since this build would read the account's rows wrongly.
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { blockSaid, type Block } from '@hissypad/core'
import { clientBuild, refreshFloor, useGate } from '@hissypad/state'
import { serif, useTheme } from '../theme'

export function UpdateNeeded({ block }: { block: Block }) {
  const theme = useTheme()
  const updating = useGate((st) => st.updating)
  const said = blockSaid(block, clientBuild(), updating)
  return (
    <View style={s.fill} accessibilityLiveRegion="polite">
      {updating && <ActivityIndicator color={theme.inkMute} style={s.ring} />}
      <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]}>{said.title}</Text>
      <Text style={[s.text, { color: theme.inkMute }]}>{said.body}</Text>
      <Pressable accessibilityRole="button" hitSlop={10} onPress={() => void refreshFloor()}>
        <Text style={[s.text, s.way, { color: theme.link }]}>{said.action}</Text>
      </Pressable>
    </View>
  )
}

const s = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontFamily: serif, fontSize: 18, lineHeight: 26, fontWeight: '600', textAlign: 'center', marginBottom: 8 },
  text: { fontFamily: serif, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  ring: { marginBottom: 12 },
  way: { marginTop: 14, textDecorationLine: 'underline' },
})
