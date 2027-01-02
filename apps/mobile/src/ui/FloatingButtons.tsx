// The round buttons floating at the bottom right of the pad, above the toolbar and the
// keyboard. While editing, Hour… and Later (LINE_ACTIONS marked `floats`) come first, as one
// pill of two sides (on a line that is scheduled or has a reminder, that side is filled and a
// third side, a ×, takes the schedule or the reminder off), then Move to…, whose pad's name
// is cut short so the row fits a 360pt phone (the Oppo) with the pill at its widest. With nothing targeted: + adds a line at the top when tapped, or where it is
// dropped when dragged onto the pad (like the + in Things). While a line is being edited
// (or lines are selected): a switch of three sides, each a button that puts it in that state
// (• open, a dot in a ring for doing, × crossed out; the side the line is on is filled), and a
// chevron ends editing and puts the keyboard away (or clears the selection).
import { useMemo } from 'react'
import { Dimensions, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native'
import { menu } from './Menu'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import * as Haptics from 'expo-haptics'
import { sharedState, type LineState } from '@hissypad/core'
import { CancelledMark } from '@hissypad/ui'
import { archiveShown, clearSelection, cmdAddAtTop, cmdMoveTo, cmdSetState, countOf, lineAbilities, lineCount, moveFace, moveList, targetsHomed, stopEditing, usePad, LINE_ACTIONS } from '@hissypad/state'
import { categoryPrefix } from '@hissypad/state/hours'
import { LineIcon } from './LineIcons'
import { MoveFaceMark } from './CardButtons'
import { serif, type Theme } from '../theme'

function Round({ label, onPress, theme, children, accent, named, counted }: { label: string; onPress: () => void; theme: Theme; children: React.ReactNode; accent?: boolean; named?: boolean; counted?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [s.round, named && s.named, counted && s.counted, { backgroundColor: pressed ? theme.accentSoft : theme.paperRaised, borderColor: accent ? theme.accent : theme.rule }]}
    >
      {children}
    </Pressable>
  )
}

export interface AddDrag {
  begin: (x: number, y: number) => void // screen coordinates
  move: (x: number, y: number) => void
  end: (commit: boolean) => void
}

export function FloatingButtons({ theme, onAdd, addDrag, dragging }: { theme: Theme; onAdd?: () => void; addDrag?: AddDrag; dragging?: boolean }) {
  const editing = usePad((s) => s.editing)
  const selection = usePad((s) => s.selection)
  const rows = usePad((s) => s.rows)
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const slotId = usePad((s) => s.slotId)
  const zoomId = usePad((s) => s.zoomId)
  const dayId = usePad((s) => s.dayId)
  const partId = usePad((s) => s.partId)
  const archive = usePad((s) => s.archive)
  // Everywhere the lines can go: the other pads, and every sub-pad (this pad's
  // included); in an open hour, a day or the Archive, every pad (`moveList`).
  const later = usePad((s) => s.later)
  const everything = usePad((s) => s.everything)
  // (A sub item with a pad of its own is offered the pad shown too: its way back to its line's.)
  const homed = usePad((s) => targetsHomed(s))
  const places = useMemo(() => moveList({ all, padId, slotId, zoomId, dayId, partId, archive, later }, homed), [all, padId, slotId, zoomId, dayId, partId, archive, later, everything, homed])
  const targets = selection.length > 0 ? selection : editing ? [editing.id] : []
  // Move to…'s button says where the lines are: their pad's icon and name.
  const face = moveFace(all, targets)
  // The lines a selection holds, the ones under them too; none for blank lines.
  const held = selection.length > 0 ? countOf(selection, rows) : 0
  const can = useMemo(() => lineAbilities(rows, targets), [rows, selection, editing?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const addAtTop = () => {
    void Haptics.selectionAsync().catch(() => {})
    cmdAddAtTop()
    onAdd?.()
  }
  // A tap adds at the top; a drag carries the + to the spot where the line should go.
  const plus = useMemo(() => {
    const tap = Gesture.Tap().runOnJS(true).onEnd((_e, ok) => {
      if (ok) addAtTop()
    })
    const pan = Gesture.Pan()
      .minDistance(8)
      .runOnJS(true)
      .onStart((e) => addDrag?.begin(e.absoluteX, e.absoluteY))
      .onUpdate((e) => addDrag?.move(e.absoluteX, e.absoluteY))
      .onEnd(() => addDrag?.end(true))
      .onFinalize((_e, ok) => {
        if (!ok) addDrag?.end(false)
      })
    return Gesture.Race(pan, tap)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addDrag])

  // Nothing is made from nothing in the Archive: no + there.
  const inArchive = usePad(archiveShown)
  if (targets.length === 0 && inArchive) return null
  if (targets.length === 0) {
    return (
      <View style={s.wrap} pointerEvents="box-none">
        <GestureDetector gesture={plus}>
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel="Add a line at the top"
            accessibilityHint="Drag it onto the pad to add the line there"
            onAccessibilityTap={addAtTop}
            style={[s.round, { backgroundColor: theme.paperRaised, borderColor: theme.accent, opacity: dragging ? 0.35 : 1 }]}
          >
            <Text style={[s.glyph, s.plus, { color: theme.accent }]}>+</Text>
          </View>
        </GestureDetector>
      </View>
    )
  }

  // Cancelled is a way of being done: the Done side lights for it, drawn as its mark, and a
  // tap on it makes the lines plainly done (More…, Cancelled sets it).
  const shared = sharedState(rows, targets)
  const cancelled = shared === 'cancelled'
  const state = cancelled ? 'done' : shared
  // The pads and sub-pads to move to (iOS stacks them).
  const moveTo = () => {
    void Haptics.selectionAsync().catch(() => {})
    menu('Move to', undefined, [
      ...places.map((p) => ({ text: categoryPrefix(p.category) + p.label, onPress: () => void cmdMoveTo(p) })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }
  const finish = () => {
    if (selection.length > 0) clearSelection()
    stopEditing()
    Keyboard.dismiss()
  }
  // The floating actions whose × is due: the lines have what they give.
  const cleared = FLOATING.filter((a) => a.clear?.when(can))
  return (
    <View style={s.wrap} pointerEvents="box-none">
      {/* Hour… and Later, the actions marked `floats` that have an icon, as one pill (Kevin,
          2026-12-31): a side each, which opens its picker and is filled while the lines have
          what it gives, and then a third side, a ×, that takes it off. A line is scheduled
          or in Later, never both, so the pill reads as a switch of the two. */}
      <View style={[s.round, s.when, cleared.length > 0 && s.whenOff, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
        {FLOATING.map((a) => {
          const on = !!a.clear?.when(can)
          return (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={a.name}
              accessibilityState={{ selected: on }}
              hitSlop={{ top: 6, bottom: 6 }}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                void a.run()
              }}
              style={({ pressed }) => [s.side, on && { backgroundColor: theme.accentSoft, borderColor: theme.accent }, pressed && !on && { backgroundColor: theme.accentFaint }]}
            >
              <LineIcon icon={a.icon!} color={theme.ink} ground={on ? theme.accentSoft : theme.paperRaised} />
            </Pressable>
          )
        })}
        {cleared.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={cleared.map((a) => a.clear!.name).join(', ')}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {})
              // (Lines from before 2026-12-11 can have both: the × takes off what is there.)
              for (const a of cleared) a.clear!.run()
            }}
            style={({ pressed }) => [s.side, pressed && { backgroundColor: theme.accentFaint }]}
          >
            <Text style={[s.glyph, s.mark, { color: theme.inkMute }]}>×</Text>
          </Pressable>
        )}
      </View>
      {places.length > 0 && (
        <Round named theme={theme} label={`${face.mixed ? 'In several pads' : `In ${face.label}`}. Move to another pad or a sub-pad`} onPress={() => moveTo()}>
          <MoveFaceMark face={face} theme={theme} color={theme.ink} max={NARROW ? 44 : 80} />
        </Round>
      )}
      {/* Three sides, each its own button: • (open), a dot in a ring (doing), × (crossed
          out; a slashed ring for cancelled lines). The side the lines are on is filled;
          none for a mixed set. */}
      <View accessibilityRole="radiogroup" accessibilityLabel="Line state" style={[s.round, s.switch, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
        {SIDES.map((side) => {
          const on = side === state
          const ink = on ? (side === 'done' ? theme.accent : theme.ink) : theme.inkMute
          return (
            <Pressable
              key={side}
              accessibilityRole="radio"
              accessibilityLabel={side === 'done' && cancelled ? 'Cancelled' : STATE_NAME[side]}
              accessibilityState={{ checked: on }}
              hitSlop={{ top: 6, bottom: 6 }}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {})
                cmdSetState(side)
              }}
              // A long press on the Done side asks which way the lines are done.
              {...(side === 'done' ? {
                accessibilityHint: 'Hold for Mark as Completed or Mark as Cancelled',
                delayLongPress: 400,
                onLongPress: () => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {})
                  menu('Mark as', undefined, [
                    { text: 'Mark as Completed', onPress: () => cmdSetState('done') },
                    { text: 'Mark as Cancelled', onPress: () => cmdSetState('cancelled') },
                    { text: 'Cancel', style: 'cancel' as const },
                  ])
                },
              } : null)}
              style={({ pressed }) => [s.side, on && { backgroundColor: theme.accentSoft, borderColor: theme.accent }, pressed && !on && { backgroundColor: theme.accentFaint }]}
            >
              {side === 'open' ? (
                <Text style={[s.glyph, s.mark, { color: ink }]}>•</Text>
              ) : side === 'doing' ? (
                <View style={[s.ring, { borderColor: ink }]}><View style={[s.dot, { backgroundColor: ink }]} /></View>
              ) : cancelled ? (
                <CancelledMark color={ink} size={14} />
              ) : (
                <Text style={[s.glyph, s.mark, { color: ink }]}>×</Text>
              )}
            </Pressable>
          )
        })}
      </View>
      {/* With lines selected the chevron says how many it lets go of (Kevin, 2027-01-02; on
          the toolbar's second row before): a fixed width, so the row still fits 360pt. */}
      <Round theme={theme} counted={held > 0} label={held > 0 ? `Clear selection, ${lineCount(held)}` : selection.length > 0 ? 'Clear selection' : 'Done editing'} onPress={finish}>
        {held > 0 && <Text numberOfLines={1} style={[s.held, { color: theme.ink }]}>{held}</Text>}
        {/* A chevron pointing down, drawn so it does not depend on a font having the glyph. */}
        <View style={[s.chevron, { borderColor: theme.ink }]} />
      </Round>
    </View>
  )
}

const FLOATING = LINE_ACTIONS.filter((a) => a.floats && a.icon)
const SIDES: LineState[] = ['open', 'doing', 'done']
const STATE_NAME: Record<LineState, string> = { open: 'Open', doing: 'Doing', done: 'Done', cancelled: 'Cancelled' }

// The row at its widest (the pill of three, Move to… with a long name, the switch, the
// chevron, 62pt with a selection's count on it) is 351pt on a narrow phone, which sits closer together and has a shorter name
// (under 380pt; the app is portrait only), and wider than a 390pt one. The row is as wide as
// the screen less its margins and Move to… is the one button that gives: its name is cut
// shorter still before anything is pushed off the left edge.
const NARROW = Dimensions.get('window').width < 380

const s = StyleSheet.create({
  wrap: { position: 'absolute', bottom: 12, left: NARROW ? 8 : 12, right: NARROW ? 8 : 12, zIndex: 5, flexDirection: 'row', justifyContent: 'flex-end', gap: NARROW ? 4 : 6 },
  round: {
    width: 44, height: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  named: { width: undefined, minWidth: 44, flexShrink: 1, flexDirection: 'row', gap: 6, paddingLeft: NARROW ? 8 : 10, paddingRight: NARROW ? 9 : 12 },
  counted: { width: 62, flexDirection: 'row', gap: 7, paddingLeft: 2 },
  held: { fontFamily: serif, fontSize: 16, lineHeight: 20, fontVariant: ['tabular-nums'], maxWidth: 30 },
  glyph: { fontFamily: serif, fontSize: 21, lineHeight: 26 },
  mark: { fontSize: 24, lineHeight: 26 },
  switch: { width: 104, flexDirection: 'row', padding: 3, gap: 2 },
  when: { width: 78, flexDirection: 'row', padding: 3, gap: 2 },
  whenOff: { width: 104 },
  ring: { width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  side: { flex: 1, alignSelf: 'stretch', borderRadius: 19, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  plus: { fontSize: 28, lineHeight: 30 },
  chevron: { width: 11, height: 11, borderRightWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }], marginTop: -5 },
})
