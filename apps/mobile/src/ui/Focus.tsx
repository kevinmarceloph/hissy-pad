// Focus (Kevin, 2026-12-16): a few lines and what is under them, alone on the screen, to
// buckle down on. Over the lines: what they are under (each line of it a tap that widens the
// focus to it) and the way out, at the right. The lines are the pad's own rows (the store
// shows them: state/focus.ts), so the toolbar and the floating buttons act on them. The
// bottom nav is away while this is up. The web's is `apps/web/src/panels/Focus.tsx`.
import { Fragment } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { closeFocus, cmdAddChildOf, cmdFocus, useFocusCrumbs, usePad } from '@hissypad/state'
import { serif, type Theme } from '../theme'
import { FloatingButtons } from './FloatingButtons'
import { LineIcon } from './LineIcons'
import { SubRows } from './SubRows'

export function FocusView({ theme }: { theme: Theme }) {
  const crumbs = useFocusCrumbs() ?? []
  // With one line focused, the space under its lines takes a tap for a new sub item.
  const only = usePad((st) => (st.focused?.length === 1 ? st.focused[0]! : null))
  const targeted = usePad((st) => st.editing !== null || st.selection.length > 0)
  return (
    <View style={s.root}>
      <View style={s.head}>
        <View style={s.trail} accessibilityLabel="Where these lines are">
          {crumbs.map((c, i) => (
            <Fragment key={c.key}>
              {i > 0 && <Text style={[s.crumb, { color: theme.rule }]}>›</Text>}
              {c.id !== null ? (
                <Pressable onPress={() => void cmdFocus([c.id!])} hitSlop={{ top: 10, bottom: 10 }} accessibilityRole="button" accessibilityLabel={c.label} accessibilityHint="Widens the focus to this line" style={s.crumbBtn}>
                  <Text numberOfLines={1} style={[s.crumb, { color: theme.inkMute, textDecorationLine: 'underline' }]}>{c.label}</Text>
                </Pressable>
              ) : (
                <Text numberOfLines={1} style={[s.crumb, s.crumbBtn, { color: theme.inkMute }]}>{c.label}</Text>
              )}
            </Fragment>
          ))}
        </View>
        <Pressable onPress={closeFocus} hitSlop={4} accessibilityRole="button" accessibilityLabel="Leave focus" style={({ pressed }) => [s.round, { backgroundColor: pressed ? theme.accentSoft : theme.paperRaised, borderColor: theme.rule }]}>
          <LineIcon icon="unfocus" color={theme.inkSoft} ground={theme.paperRaised} />
        </Pressable>
      </View>
      <ScrollView style={s.root} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <SubRows focus theme={theme} />
        {only !== null && <Pressable style={s.tail} onPress={() => cmdAddChildOf(only)} accessibilityLabel="Add a sub item at the end" />}
      </ScrollView>
      {targeted && <FloatingButtons theme={theme} />}
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingLeft: 20, paddingRight: 12, marginBottom: 8 },
  trail: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 },
  crumbBtn: { flexShrink: 1, maxWidth: 220 },
  crumb: { fontFamily: serif, fontSize: 14, lineHeight: 20 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 8, paddingBottom: 24 },
  tail: { height: 56 },
})
