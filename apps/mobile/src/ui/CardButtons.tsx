// A card's own round buttons: hour, Later, move. A row over the card at its right, never on
// it and not floating (Kevin, 2026-12-08 for the web's Sort, 2026-12-11 for every card, on
// the phone since 2026-12-13): Sort's card, the new item's and the current item of an open
// hour. Last, at the right end, Focus: the card's line and what is under it, alone on the
// screen (Kevin, 2026-12-16). The web's is `apps/web/src/pad/CardFab.tsx`.
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { dueWords, slotWords } from '@hissypad/state'
import type { Theme } from '../theme'
import { LineIcon } from './LineIcons'
import { HoursIcon } from './TopIcons'

export function CardButtons({ theme, slot, due, onHour, onBoomerang, onMove, onFocus, style }: {
  theme: Theme
  slot: string | null | undefined
  due: string | null | undefined
  onHour: () => void
  onBoomerang: () => void
  onMove?: () => void // opens the list of places; left out when there is nowhere to move to
  onFocus?: () => void
  style?: StyleProp<ViewStyle>
}) {
  const round = ({ pressed }: { pressed: boolean }) => [s.round, { backgroundColor: pressed ? theme.accentSoft : theme.paperRaised, borderColor: theme.rule }]
  return (
    <View style={[s.row, style]}>
      <Pressable onPress={onHour} hitSlop={4} accessibilityRole="button" accessibilityLabel={slot ? `Hour: ${slotWords(slot)}, change` : 'Put in an hour'} style={round}>
        <HoursIcon color={theme.inkSoft} />
      </Pressable>
      <Pressable onPress={onBoomerang} hitSlop={4} accessibilityRole="button" accessibilityLabel={due ? `In Later until ${dueWords(due)}, change` : 'Later: remind me now or on a later day'} style={round}>
        <LineIcon icon="boomerang" color={theme.inkSoft} ground={theme.paperRaised} />
      </Pressable>
      {onMove && (
        <Pressable onPress={onMove} hitSlop={4} accessibilityRole="button" accessibilityLabel="Move to another pad or a sub-pad" style={round}>
          <LineIcon icon="move" color={theme.inkSoft} ground={theme.paperRaised} />
        </Pressable>
      )}
      {onFocus && (
        <Pressable onPress={onFocus} hitSlop={4} accessibilityRole="button" accessibilityLabel="Focus" accessibilityHint="Shows this line and what is under it alone on the screen" style={round}>
          <LineIcon icon="focus" color={theme.inkSoft} ground={theme.paperRaised} />
        </Pressable>
      )}
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
})
