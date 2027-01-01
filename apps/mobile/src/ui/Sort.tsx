// Sort on the phone: the open pad's top-level lines one card at a time, opened from the
// button at the pad's top right (Close, or the nav's Pad cell, goes back to the pad). Swipe the
// card left for Later (or the pad picked at the bottom: picking one sends the card there
// too), right for Today, up for Today and crossed out, down to cycle it to the bottom of the
// pad to come round again; the buttons do the same. Skip leaves a card; Archive deletes it. The card's text is a live field, and its sub items are the pad's own rows: the store zooms
// into the card's line, so the toolbar and the floating buttons work on them (SubRows.tsx). Same queue, targets and commands as
// the web (state/sort.ts); only the gesture is drawn here, with PanResponder and Animated
// so it ships as a JS-only update. The pad icon on the card goes to the line in the pad.
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react'
import { Animated, Dimensions, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { menu } from './Menu'
import * as Haptics from 'expo-haptics'
import { cmdPickSortSetting, slotWords, sortSettingLabel, useBoomerangDistance, useSortSlot } from '@hissypad/state'
import { categoryPrefix, cmdPickSlot, useLineCategory, useLook } from '@hissypad/state/hours'
import { CategoryBadge } from '@hissypad/ui'
import {
  cmdAppendAtEnd, cmdOpenHit, cmdSortSetText, cmdTake, sortCanTake, sortCardUnder, sortTaking, TAKE, loadSortTargets, sortRows, sortScope, sortScopeName, placeList, sortSessionBack, sortSessionCard, sortSessionInto, sortSessionOut, sortSubCount, sortOuterName, sortSessionProgress,
  sortSessionSend, sortSessionStart, sortSummary, sortTarget, swipeDir, SWIPE_DISTANCE, usePad, useSort, visibleIds, zoomTo,
  type SortSide, type SortDir, type SortSession,
} from '@hissypad/state'
import { useKeyboardHeight } from '../keyboard'
import { useShakeAction } from '../shake'
import { serif, type Theme } from '../theme'
import { FloatingButtons } from './FloatingButtons'
import { SubRows } from './SubRows'
import { CardButtons } from './CardButtons'
import { marked } from './Row'
import { HoursIcon, PadIcon } from './TopIcons'
import { CrossIcon, LineIcon } from './LineIcons'
import { cmdFocus, cmdPickBoomerang, cmdSortMoveTo, focusShown, moveFace } from '@hissypad/state'
import { cmdSortSource, sortMixing, sortSourceChoices, sortSourceName, toggleSourcePad, useSortSource, EVERYWHERE, type SortSource } from '@hissypad/state'

const SLOP = 10 // px before a touch on the card becomes a drag

// A card's fields are one line each: multiline only so they wrap. Return closes the field
// (blurAndSubmit) and a pasted line break becomes a space.
const oneLine = (t: string) => t.replace(/\r?\n/g, ' ')

// A field on the card. On iOS a TextInput refuses to hand its touch over by default
// (rejectResponderTermination), so a swipe begun on the card's text never reached the card.
// With it off the field still takes a tap (focus, cursor where the finger landed) and the
// card's pan takes the touch once it turns into a drag.
export function CardField({ row: _row, ref, ...props }: ComponentProps<typeof TextInput> & { row?: boolean; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  return <TextInput ref={ref} rejectResponderTermination={false} {...props} />
}

// Sort's card text: drawn with its marks (as a line of the pad draws them) until it is
// tapped, then the field. A swipe begun on it takes the touch from the Pressable, so no tap.
function CardText({ value, onChange, theme }: { value: string; onChange: (text: string) => void; theme: Theme }) {
  const [editing, setEditing] = useState(false)
  if (!editing) {
    return (
      <Pressable style={s.lineText} onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel={`Line text: ${value || 'Empty line'}. Tap to edit.`}>
        <Text style={[s.text, { color: value === '' ? theme.inkMute : theme.ink }, value === '' && { fontStyle: 'italic' }]}>
          {value === '' ? 'Empty line' : marked(value, theme)}
        </Text>
      </Pressable>
    )
  }
  return (
    <CardField
      value={value}
      onChangeText={(t) => onChange(oneLine(t))}
      onBlur={() => setEditing(false)}
      autoFocus
      multiline
      scrollEnabled={false}
      submitBehavior="blurAndSubmit"
      returnKeyType="done"
      placeholder="Empty line"
      placeholderTextColor={theme.inkMute}
      accessibilityLabel="Line text"
      style={[s.text, s.lineText, { color: theme.ink }]}
    />
  )
}

// The card's line: its pad's mark in front of the text, as on a line of the pad.
// `onSub`: the small button at the right of the line that adds a sub item (the toolbar's own
// icon; Kevin, 2026-12-01: in place of the "Add a sub item" row, so a card with none is short).
export function CardLine({ category, onSub, theme, children }: { category: ReturnType<typeof useLineCategory>; onSub?: () => void; theme?: Theme; children: ReactNode }) {
  return (
    <View style={s.line}>
      {category && (
        <View accessible accessibilityRole="image" accessibilityLabel={`Category: ${category.label}`} style={s.badge}>
          <CategoryBadge category={category} size={24} wordWhenBare />
        </View>
      )}
      {children}
      {onSub && theme && (
        <Pressable onPress={onSub} hitSlop={8} accessibilityRole="button" accessibilityLabel="Add a sub item" style={({ pressed }) => [s.sub, { opacity: pressed ? 0.5 : 1 }]}>
          <LineIcon icon="addChild" color={theme.inkSoft} ground={theme.paperRaised} />
        </Pressable>
      )}
    </View>
  )
}

// Drawn in place of the pad, with no pad chips: the title says which pad is sorted (the one
// it was opened from), and Close (`onClose`) is the way out.
// `paused`: something else has the store's zoom (the new item's sheet is up, or the card's
// line is focused: its full-screen button), so the card
// draws no sub items and leaves the zoom alone until it is back.
// `brand`: the app's name, for the left of the first row.
export function SortView({ theme, onOpen, onClose, paused = false, brand = null }: { theme: Theme; onOpen?: () => void; onClose?: () => void; paused?: boolean; brand?: ReactNode }) {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const zoomId = usePad((s) => s.zoomId)
  const hasSubs = usePad((s) => s.zoomId !== null && Object.keys(s.rows).length > 0)
  const targeted = usePad((s) => s.editing !== null || s.selection.length > 0)
  // The keyboard and the line toolbar take most of the screen: while either is up the card
  // has the room and the buttons under it wait.
  const compact = useKeyboardHeight() > 0 || targeted
  // The pad being sorted. The store's own `rows` is what is under the card while it is zoomed into.
  // (Or today's lines, or one of Later's groups: what Sort was opened on, sortScope.)
  const rows = useMemo(() => sortRows({ all, padId }), [all, padId])
  const choice = useSort()

  const [session, setSession] = useState(() => sortSessionStart())
  const pan = useRef(new Animated.ValueXY()).current
  const busy = useRef(false)

  // The Sort view of the nav (Kevin, 2026-12-31): it deals its own source, lines of every pad
  // or of the pads ticked, in order or at random, and has no pad to close back to.
  const mixing = sortMixing()
  const source = useSortSource()
  // The source dealt from the start: as it was changed, or again as it is (another shuffle).
  function deal(next?: SortSource) {
    cmdSortSource(next)
    setSession(sortSessionStart())
  }
  // The targets and the source are the device's, read as Sort opens. A source that was not
  // in hand yet is dealt once it is.
  useEffect(() => {
    let here = true
    void loadSortTargets().then((changed) => { if (here && changed && sortMixing()) deal() })
    return () => { here = false }
  }, [])
  // The pads to deal from, as a list of choices: a tap ticks one or unticks it and deals.
  const pickSource = () => menu('What Sort deals', 'Lines of every pad, or only of the pads ticked.', [
    { text: `${source.pads === null ? '✓ ' : ''}${EVERYWHERE}`, onPress: () => deal(toggleSourcePad(source, null)) },
    ...sortSourceChoices(all, source).map((p) => ({ text: `${p.on ? '✓ ' : ''}${p.name}`, onPress: () => deal(toggleSourcePad(source, p.key)) })),
    { text: 'Cancel', style: 'cancel' as const },
  ])

  const { queue, sent } = session
  const { id } = sortSessionCard(session, rows)
  const progress = sortSessionProgress(session, rows)
  const row = id ? rows[id]! : null
  const category = useLook(row?.id)

  // The card on screen is zoomed into, so the pad's rows and toolbar edit what is under it.
  // A send or Back leaves the zoom (state/sort.ts); the next card takes it here.
  useEffect(() => {
    if (!paused && id && zoomId !== id) zoomTo(id)
  }, [id, zoomId, paused])
  useEffect(() => () => {
    if (usePad.getState().zoomId !== null && !focusShown()) zoomTo(null)
  }, [])
  // The sides' settings (the day on the left, the hour on the right): the targets follow them.
  useSortSlot((st) => st.slot)
  useBoomerangDistance((st) => st.days)
  const left = sortTarget(all, 'left', choice.left)
  const right = sortTarget(all, 'right', choice.right)

  // `run` makes the move and returns the session after it: a plain send unless a left pad
  // was just picked.
  function commit(run: () => SortSession) {
    if (!id) return
    setSession(run())
  }

  // Fly the card off its edge, then deal the next one from the middle.
  function send(dir: SortDir, run = () => sortSessionSend(session, dir)) {
    if (!id || busy.current) return
    busy.current = true
    Keyboard.dismiss()
    void Haptics.selectionAsync().catch(() => {})
    const { width, height } = Dimensions.get('window')
    const to = dir === 'left' ? { x: -width * 1.2, y: 0 } : dir === 'right' ? { x: width * 1.2, y: 0 } : dir === 'up' ? { x: 0, y: -height * 0.8 } : dir === 'cycle' ? { x: 0, y: height * 0.8 } : { x: 0, y: 0 }
    Animated.timing(pan, { toValue: to, duration: 180, useNativeDriver: true }).start(() => {
      commit(run)
      pan.setValue({ x: 0, y: 0 })
      busy.current = false
    })
  }

  // Take 5 (Kevin, 2026-12-23): five of the pad's lines at random, in place of what was dealt.
  function take() {
    cmdTake()
    setSession(sortSessionStart())
  }

  // The card's sub items (Kevin, 2026-12-24): Sort deals the lines under the card, then
  // comes back to it. `outer` names what it comes back to, null when it is in no card.
  const subs = sortSubCount(id, all)
  const outer = sortOuterName(all, padId)
  function into() {
    if (busy.current) return
    Keyboard.dismiss()
    setSession(sortSessionInto(session))
  }
  function out() {
    if (busy.current) return
    Keyboard.dismiss()
    setSession(sortSessionOut(session))
  }

  function back() {
    if (busy.current) return
    setSession(sortSessionBack(session))
  }

  // A shake is Back while a card has been sent; before that it undoes like anywhere else.
  useShakeAction(() => (sent.length ? { title: 'Take back the last card?', button: 'Back', run: back } : null), !paused)

  // The responder is made once; it reaches the current card through this ref.
  // The sub items' list: how tall it is and how tall its lines are, and the way to the line
  // being typed when it is the last one (the list does not follow the caret by itself).
  const subList = useRef<ComponentRef<typeof ScrollView>>(null)
  const subsTall = useRef({ box: 0, all: 0 })
  const subsFit = () => { subsOver.current = subsTall.current.all > subsTall.current.box + 1 }
  const showTyped = () => {
    const state = usePad.getState()
    const ids = visibleIds(state)
    if (state.editing !== null && state.editing.id === ids[ids.length - 1]) subList.current?.scrollToEnd({ animated: true })
  }
  // The keyboard takes room from the list as it comes up: the last line, typed in, stays in it.
  useEffect(() => {
    if (!compact) return
    const t = setTimeout(showTyped, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact])
  const sendRef = useRef(send)
  sendRef.current = send
  // A finger that starts on the sub items, when there are more of them than fit, and goes up
  // or down is scrolling the list: the card leaves that touch alone until it ends (Kevin,
  // 2027-01-01: every drag there dealt the card, so a long list could not be scrolled).
  const inSubs = useRef(false)
  const subsOver = useRef(false)
  const scrolling = useRef(false)
  const responder = useRef(
    PanResponder.create({
      // The card claims the touch as it starts: the screen's root is a Pressable (it puts the
      // keyboard away), and once an ancestor holds a touch React Native never offers it to the
      // views inside on move, so a move-only claim never fired. A touch that starts on a field
      // is held by the field, which gives it up to the capture below once it is a drag.
      onStartShouldSetPanResponder: () => !busy.current,
      onMoveShouldSetPanResponderCapture: (_e, g) => {
        if (busy.current || scrolling.current || Math.hypot(g.dx, g.dy) <= SLOP) return false
        if (inSubs.current && subsOver.current && Math.abs(g.dy) >= Math.abs(g.dx)) { scrolling.current = true; return false }
        return true
      },
      onPanResponderGrant: () => Keyboard.dismiss(),
      onPanResponderMove: (_e, g) => pan.setValue({ x: g.dx, y: g.dy }),
      onPanResponderRelease: (_e, g) => {
        const dir = swipeDir(g.dx, g.dy)
        if (dir) sendRef.current(dir)
        else Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true, bounciness: 6 }).start()
      },
      onPanResponderTerminate: () => {
        Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true }).start()
      },
      onPanResponderTerminationRequest: () => false,
    }),
  ).current

  const rotate = pan.x.interpolate({ inputRange: [-300, 300], outputRange: ['-12deg', '12deg'], extrapolate: 'clamp' })
  const stampLeft = pan.x.interpolate({ inputRange: [-SWIPE_DISTANCE, 0], outputRange: [1, 0], extrapolate: 'clamp' })
  const stampRight = pan.x.interpolate({ inputRange: [0, SWIPE_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' })
  const stampUp = pan.y.interpolate({ inputRange: [-SWIPE_DISTANCE, -SWIPE_DISTANCE / 3], outputRange: [1, 0], extrapolate: 'clamp' })
  const stampDown = pan.y.interpolate({ inputRange: [SWIPE_DISTANCE / 3, SWIPE_DISTANCE], outputRange: [0, 1], extrapolate: 'clamp' })
  const summary = sortSummary(session)
  const under = id ? sortCardUnder(id, all) : ''

  const stamp = (label: string, opacity: Animated.AnimatedInterpolation<number>, style: object) => (
    <Animated.View pointerEvents="none" style={[s.stamp, style, { borderColor: theme.accent, backgroundColor: theme.paperRaised, opacity }]}>
      <Text style={[s.stampText, { color: theme.accent }]}>{label.toUpperCase()}</Text>
    </Animated.View>
  )
  // A side's setting, as a text link over the side's button: the day a card is out until
  // on the left, the hours it is put in on the right. It opens Later's picker or the hour
  // picker, as for a line.
  const gear = (side: SortSide) => {
    const target = side === 'left' ? left : right
    const setting = sortSettingLabel(target)
    return (
      <View style={s.gear}>
        <Pressable onPress={() => cmdPickSortSetting(side)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${side === 'left' ? 'Left' : 'Right'} swipe: ${target.name}, ${setting}. Change it`} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, maxWidth: '100%' })}>
          <Text numberOfLines={1} style={[s.gearText, { color: theme.inkSoft, textDecorationLine: 'underline', textDecorationStyle: 'dotted', textDecorationColor: theme.inkMute }]}>{setting}</Text>
        </Pressable>
      </View>
    )
  }
  const action = (label: string, a11y: string, onPress: () => void, disabled: boolean, icon?: ReactNode, after = '') => (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.action, { borderColor: pressed ? theme.accent : theme.rule, backgroundColor: theme.paperRaised, opacity: disabled ? 0.45 : 1 }]}>
      <View style={s.actionRow}>
        {label !== '' && <Text style={[s.actionText, { color: theme.ink }]}>{label}</Text>}
        {icon}
        <Text style={[s.actionText, s.actionName, { color: theme.ink }]} numberOfLines={1}>{after}</Text>
      </View>
    </Pressable>
  )
  // Where Move to can send the card: with nowhere to go (the Inbox alone, sorted as itself)
  // the round button is left out, not a menu of Cancel alone.
  const places = placeList(all).filter((p) => sortScope().kind !== 'pad' || sortTaking() || p.subId !== null || p.padId !== padId)
  // Each way's icon: a boomerang for Later, a clock for today, the pad icon for a pad.
  const sideIcon = (act: typeof left.act) =>
    act === 'boomerang' ? <LineIcon icon="boomerang" color={theme.inkSoft} ground={theme.paperRaised} /> : act === 'today' ? <HoursIcon color={theme.inkSoft} /> : <PadIcon color={theme.inkSoft} />

  return (
      <Pressable style={[s.root, { backgroundColor: theme.paper }]} onPress={Keyboard.dismiss} accessible={false}>
        {/* The first row: the app's name, and at its right the card's round buttons, over the
            card. Under it the title, then Close as a link (as on the web). */}
        <View style={s.head}>
          {brand}
          {!paused && id && row && (
            <CardButtons
              theme={theme}
              slot={row.slot}
              due={row.due}
              onHour={() => cmdPickSlot([id])}
              onBoomerang={() => cmdPickBoomerang([id])}
              face={moveFace(all, [id])}
              {...(places.length > 0 && {
                onMove: () => menu('Move to', undefined, [
                  ...places.map((p) => ({ text: categoryPrefix(p.category) + p.label, onPress: () => void cmdSortMoveTo(id, p) })),
                  { text: 'Cancel', style: 'cancel' as const },
                ]),
              })}
              onFocus={() => void cmdFocus([id])}
              style={s.tools}
            />
          )}
        </View>
        <View style={s.titleRow}>
          {/* No pad chips in Sort, and no pad to pick: it deals the pad it was opened from. */}
          {mixing ? (
            <>
              <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]} numberOfLines={1}>Sort</Text>
              <Pressable onPress={pickSource} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Sorting ${sortSourceName(all, source)}`} accessibilityHint="Picks the pads Sort deals from" style={({ pressed }) => [s.backBtn, s.upBtn, { opacity: pressed ? 0.5 : 1 }]}>
                <Text style={[s.back, { color: theme.inkSoft, fontStyle: 'italic' }]} numberOfLines={1}>{sortSourceName(all, source)}</Text>
              </Pressable>
              <Pressable onPress={() => deal({ ...source, random: !source.random })} hitSlop={8} accessibilityRole="switch" accessibilityState={{ checked: source.random }} accessibilityLabel="Random" accessibilityHint="Deals the lines in a random order, the ones inside folders too" style={({ pressed }) => [s.backBtn, { opacity: pressed ? 0.5 : 1 }]}>
                <Text style={[s.back, { color: theme.inkSoft }]}>{source.random ? '☑ Random' : '☐ Random'}</Text>
              </Pressable>
            </>
          ) : (
          <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]} numberOfLines={1}>
            Sort <Text style={{ fontStyle: 'italic' }}>{sortScopeName(all, padId)}</Text>
          </Text>
          )}
          {sortCanTake() && !sortTaking() && (
            <Pressable onPress={take} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Take ${TAKE}`} accessibilityHint={`Sort ${TAKE} lines of this pad, picked at random`} style={({ pressed }) => [s.backBtn, { opacity: pressed ? 0.5 : 1 }]}>
              <Text style={[s.back, { color: theme.inkSoft }]}>Take {TAKE}</Text>
            </Pressable>
          )}
          {outer !== null && (
            <Pressable onPress={out} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Up to ${outer}`} accessibilityHint="Leaves this card's sub items and goes on where Sort was" style={({ pressed }) => [s.backBtn, s.upBtn, { opacity: pressed ? 0.5 : 1 }]}>
              <Text style={[s.back, { color: theme.inkSoft }]} numberOfLines={1}>Up to {outer}</Text>
            </Pressable>
          )}
          {onClose && !mixing && (
            <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close Sort" accessibilityHint="Back to the pad" style={({ pressed }) => [s.backBtn, { opacity: pressed ? 0.5 : 1 }]}>
              <Text style={[s.back, { color: theme.inkSoft }]}>Close</Text>
            </Pressable>
          )}
        </View>

        <View style={[s.stage, !paused && targeted && s.stageTargeted]}>
          {id && row ? (
            <Animated.View
              key={id}
              {...responder.panHandlers}
              style={[s.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule, transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] }]}
            >
              {stamp(left.name, stampLeft, s.stampLeft)}
              {stamp(right.name, stampRight, s.stampRight)}
              {stamp('Done', stampUp, s.stampUp)}
              {stamp('Cycle', stampDown, s.stampDown)}
              <View style={s.top}>
                <Text style={[s.count, { color: theme.inkMute }]} numberOfLines={1}>{progress.at} of {progress.total}{under !== '' && ` · ${under}`}</Text>
                {row.slot && <Text style={[s.slot, { color: theme.inkSoft, borderColor: theme.rule }]}>{slotWords(row.slot)}</Text>}
                <Pressable
                  onPress={() => { if (cmdOpenHit(id)) onOpen?.() }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="See it in the pad"
                  style={({ pressed }) => [s.hour, { opacity: pressed ? 0.5 : 1 }]}
                >
                  <PadIcon color={theme.inkSoft} />
                </Pressable>
              </View>
              <CardLine category={category} theme={theme} onSub={() => { if (usePad.getState().zoomId !== id) zoomTo(id); cmdAppendAtEnd() }}>
                <CardText key={id} value={row.text} onChange={(t) => cmdSortSetText(id, t)} theme={theme} />
              </CardLine>
              {/* The sub items, under a rule; a line with none has neither. */}
              {!paused && hasSubs && (
                <View
                  style={[s.subs, { borderTopColor: theme.rule }]}
                  onTouchStart={() => { inSubs.current = true; scrolling.current = false }}
                  onTouchEnd={() => { inSubs.current = false; scrolling.current = false }}
                  onTouchCancel={() => { inSubs.current = false; scrolling.current = false }}
                >
                  <ScrollView
                    ref={subList}
                    style={s.subScroll}
                    keyboardShouldPersistTaps="handled"
                    onLayout={(e) => { subsTall.current.box = e.nativeEvent.layout.height; subsFit() }}
                    onContentSizeChange={(_w, h) => {
                      // A line added at the end while typing: bring it up into the list's window.
                      const grew = h > subsTall.current.all
                      subsTall.current.all = h
                      subsFit()
                      if (grew) showTyped()
                    }}
                  >
                    <SubRows id={id} theme={theme} />
                  </ScrollView>
                </View>
              )}
              {/* Step into the card: its sub items one card at a time, then back to it. */}
              {!paused && subs > 0 && (
                <Pressable onPress={into} hitSlop={8} accessibilityRole="button" accessibilityHint="Sorts the lines under this card one at a time, then comes back to it" style={({ pressed }) => [s.into, { opacity: pressed ? 0.5 : 1 }]}>
                  <Text style={[s.back, { color: theme.inkSoft }]}>Sort {subs === 1 ? 'its sub item' : `its ${subs} sub items`}</Text>
                </Pressable>
              )}
            </Animated.View>
          ) : (
            <View style={s.empty} accessibilityRole="summary">
              <Text style={[s.emptyTitle, { color: theme.inkSoft }]}>{queue.length === 0 ? (outer !== null ? 'Nothing to sort under this line.' : mixing ? (source.pads === null ? 'Nothing to sort in any pad.' : 'Nothing to sort in the pads picked.') : 'Nothing to sort in this pad.') : 'All sorted.'}</Text>
              {summary !== '' && <Text style={[s.lede, { color: theme.inkMute, marginTop: 4 }]}>{summary}</Text>}
              {sortTaking() && queue.length > 0 && (
                <Pressable onPress={take} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Take ${TAKE} more`} style={({ pressed }) => [s.backBtn, { opacity: pressed ? 0.5 : 1 }]}>
                  <Text style={[s.back, { color: theme.inkSoft }]}>Take {TAKE} more</Text>
                </Pressable>
              )}
              {mixing && outer === null && queue.length > 0 && (
                <Pressable onPress={() => deal()} hitSlop={8} accessibilityRole="button" style={({ pressed }) => [s.backBtn, { opacity: pressed ? 0.5 : 1 }]}>
                  <Text style={[s.back, { color: theme.inkSoft }]}>{source.random ? 'Shuffle and deal again' : 'Deal again'}</Text>
                </Pressable>
              )}
              {outer !== null && (
                <Pressable onPress={out} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Up to ${outer}`} style={({ pressed }) => [s.backBtn, { opacity: pressed ? 0.5 : 1 }]}>
                  <Text style={[s.back, { color: theme.inkSoft }]}>Up to {outer}</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>

        {!compact && (
          <>
          {/* Each side: its setting over its button, both one row high; up over down between them. */}
          <View style={s.actions}>
            <View style={s.updown}>
              {gear('left')}
              {action('←', `Left: ${left.name}`, () => send('left'), !id, sideIcon(left.act), left.name)}
            </View>
            <View style={s.updown}>
              {action('↑', `Up: ${right.name}, done`, () => send('up'), !id, <CrossIcon color={theme.inkSoft} />, 'Done')}
              {action('↓', 'Down: cycle, to the bottom of the pad to come round again', () => send('cycle'), !id, <LineIcon icon="bottom" color={theme.inkSoft} ground={theme.paperRaised} />, 'Cycle')}
            </View>
            <View style={s.updown}>
              {gear('right')}
              {action('', `Right: ${right.name}`, () => send('right'), !id, sideIcon(right.act), `${right.name} →`)}
            </View>
          </View>
          <View style={s.minor}>
            <Pressable onPress={back} disabled={sent.length === 0} accessibilityRole="button" style={s.minorBtn}>
              <Text style={[s.minorText, { color: sent.length ? theme.inkSoft : theme.inkMute, opacity: sent.length ? 1 : 0.5 }]}>Back</Text>
            </Pressable>
            <Pressable onPress={() => send('skip')} disabled={!id} accessibilityRole="button" style={s.minorBtn}>
              <Text style={[s.minorText, { color: id ? theme.inkSoft : theme.inkMute, opacity: id ? 1 : 0.5 }]}>Skip</Text>
            </Pressable>
            <Pressable onPress={() => send('archive')} disabled={!id} accessibilityRole="button" accessibilityHint="Deletes it; the Archive keeps it" style={s.minorBtn}>
              <Text style={[s.minorText, { color: id ? theme.inkSoft : theme.inkMute, opacity: id ? 1 : 0.5 }]}>Archive</Text>
            </Pressable>
          </View>
          </>
        )}
        {/* The pad's floating buttons, for the sub item being typed or the ones selected. */}
        {!paused && targeted && <FloatingButtons theme={theme} />}
      </Pressable>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 16, paddingBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 4 },
  tools: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingHorizontal: 4, marginBottom: 8 },
  title: { flexShrink: 1, fontFamily: serif, fontSize: 19 },
  backBtn: { minHeight: 44, justifyContent: 'center' },
  upBtn: { flexShrink: 1 },
  into: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 4, marginBottom: -10 },
  back: { fontFamily: serif, fontSize: 16, textDecorationLine: 'underline' },
  lede: { fontFamily: serif, fontSize: 15, marginTop: 2 }, // the summary under "All sorted."
  stage: { flex: 1 },
  // The floating buttons are over the stage's foot while a sub item is typed in or selected.
  stageTargeted: { paddingBottom: 56 },
  // Never taller than the room the stage has over the keyboard and the toolbar: the sub items
  // give way and scroll.
  card: {
    maxHeight: '100%',
    paddingHorizontal: 18, paddingTop: 14, paddingBottom: 14, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000', shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 4,
  },
  top: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8, rowGap: 10, marginBottom: 6 },
  count: { fontFamily: serif, fontSize: 13, marginRight: 'auto', flexShrink: 1 },
  slot: { fontFamily: serif, fontSize: 12, paddingHorizontal: 5, borderWidth: StyleSheet.hairlineWidth, borderRadius: 3, overflow: 'hidden' },
  hour: { padding: 4, margin: -4 },
  text: { fontFamily: serif, fontSize: 21, lineHeight: 29, padding: 0 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  lineText: { flex: 1 },
  badge: { marginTop: (29 - 24) / 2 },
  sub: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  subs: { marginTop: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, flexShrink: 1 },
  stamp: { position: 'absolute', top: 10, zIndex: 1, paddingHorizontal: 8, paddingVertical: 1, borderWidth: 1.5, borderRadius: 4 },
  stampLeft: { right: 12, transform: [{ rotate: '6deg' }] },
  stampRight: { left: 12, transform: [{ rotate: '-6deg' }] },
  stampUp: { alignSelf: 'center' },
  stampDown: { alignSelf: 'center', top: undefined, bottom: 10 },
  subScroll: { maxHeight: 220, flexGrow: 0, flexShrink: 1 },
  stampText: { fontFamily: serif, fontSize: 14, letterSpacing: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: serif, fontSize: 20 },
  actions: { flexDirection: 'row', alignItems: 'stretch', gap: 6, marginTop: 12 },
  updown: { flex: 1, gap: 6 },
  gear: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  gearText: { fontSize: 14 },
  action: { flex: 1, minHeight: 48, paddingHorizontal: 6, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: serif, fontSize: 16 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
  actionName: { flexShrink: 1 },
  minor: { flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 4 },
  minorBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  minorText: { fontFamily: serif, fontSize: 16 },
})

// The card's look, shared with the new item's sheet (Create.tsx): the same card, no swipe.
export const card = { card: s.card, top: s.top, slot: s.slot, hour: s.hour, text: s.text, lineText: s.lineText, subs: s.subs }
