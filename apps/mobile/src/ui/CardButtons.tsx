// A card's own round buttons: hour, Later, move. A row over the card at its right, never on
// it and not floating (Kevin, 2026-12-08 for the web's Sort, 2026-12-11 for every card, on
// the phone since 2026-12-13): Sort's card, the new item's and the current item of an open
// hour. Last, at the right end, Focus: the card's line and what is under it, alone on the
// screen (Kevin, 2026-12-16). The web's is `apps/web/src/pad/CardFab.tsx`.
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { dueWords, slotWords, type MoveFace } from '@hissypad/state'
import { useLineCategory } from '@hissypad/state/hours'
import { CategoryBadge } from '@hissypad/ui'
import { serif, type Theme } from '../theme'
import { LineIcon } from './LineIcons'
import { HoursIcon } from './TopIcons'

// What Move to…'s button holds: the icon of the pad the lines are of (the Inbox's tray for the
// Inbox, a pad with no look, or lines of several pads), then its name. The toolbar's floating
// button draws the same.
export function MoveFaceMark({ face, theme, color, max }: { face: MoveFace; theme: Theme; color: string; max: number }) {
  const c = useLineCategory(face.category)
  return (
    <>
      {c ? <CategoryBadge category={c} size={20} /> : <LineIcon icon="move" color={color} ground={theme.paperRaised} />}
      <Text numberOfLines={1} style={{ flexShrink: 1, maxWidth: max, fontFamily: serif, fontSize: 15, color }}>{face.label}</Text>
    </>
  )
}

export function CardButtons({ theme, slot, due, onHour, onBoomerang, onMove, onFocus, face, style }: {
  face?: MoveFace // where the card's line is now: Move to…'s icon and name; left out, the Inbox's icon alone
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
        <Pressable onPress={onMove} hitSlop={4} accessibilityRole="button" accessibilityLabel={face ? `${face.mixed ? 'In several pads' : `In ${face.label}`}. Move to another pad or a sub-pad` : 'Move to another pad or a sub-pad'} style={(p) => [round(p), face && s.named]}>
          {face ? <MoveFaceMark face={face} theme={theme} color={theme.inkSoft} max={96} /> : <LineIcon icon="move" color={theme.inkSoft} ground={theme.paperRaised} />}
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
  named: { width: undefined, flexDirection: 'row', gap: 6, paddingLeft: 10, paddingRight: 12 },
  round: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
})
