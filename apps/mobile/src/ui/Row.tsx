import { memo, useEffect, useRef, useState, type ComponentRef } from 'react'
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View, useColorScheme, type LayoutChangeEvent, type TextInputKeyPressEvent, type TextInputSelectionChangeEvent, type TextStyle } from 'react-native'
import type { CardPlace, NodeRow } from '@hissypad/core'
import { slotWords, archiveOnScreen, laterShown, padOf, padName } from '@hissypad/state'
import { apply, cmdAddChildOf, dayNow, heldTo, shownSlot, clickSelect, cmdClearFresh, edit, repeatMark, usePad, usePadCategoryOf, type Editing, cmdBackspaceAtStart, cmdTextChanged, cmdTick } from '@hissypad/state'
import { dueLabel, FOREVER, NOW, inlineSpans, linkHost, URL_RE, slotArchived, slotPast, toggleCollapsed, unread } from '@hissypad/core'
import { cmdSlotUnarchive, useLook } from '@hissypad/state/hours'
import { CancelledMark, CategoryBadge } from '@hissypad/ui'
import { PALETTES } from '@hissypad/ui/palette'
import { GUTTER, INDENT, INPUT_SHIFT, LINE, SIZE, mono, serif, type Theme } from '../theme'

// Android's TextInput ignores lineHeight in its own style (an edited line sat 20pt a
// line, not 26), but honors it on a Text child, so there the text goes in as a child.
const ANDROID = Platform.OS === 'android'

// How long after a line changes place a blur still counts as the move's doing.
const MOVE_BLUR_MS = 400
// How close a text change has to be to a Backspace for the key to count as a deletion.
const BACKSPACE_WINDOW_MS = 60

interface Props {
  row: NodeRow
  depth: number
  childCount: number // direct children
  foldCount: number // the ones the chip counts while folded: blank lines left out
  editing: Editing | null
  selected: boolean
  selectedChild: boolean // under a selected line, so it moves with it; fainter wash
  number: number | null
  dragging: boolean
  preview: boolean
  theme: Theme
  onLayout: (id: string, e: LayoutChangeEvent) => void
  onBulletLongPress: (id: string, x: number, y: number) => void
  // The hour these rows are drawn in (an open hour in Hours): a line's chip for that very
  // hour says nothing there and is left out.
  inSlot?: string | null
  // In an open hour: where the line sits in the first item's card.
  card?: CardPlace | null
}

import { LineIcon } from './LineIcons'

const BIG = 20
const BIG_LINE = 28

export const Row = memo(function Row({ row, depth, childCount, foldCount, editing, selected, selectedChild, number, dragging, preview, theme, onLayout, onBulletLongPress, inSlot = null, card = null }: Props) {
  // The card's own line: the current item of an open hour, drawn larger.
  const big = card === 'first' || card === 'only'
  const isEditing = editing?.id === row.id
  // In an open hour, an archived line of the hour is drawn among the others (core's slotShown).
  const archived = usePad((st) => { const slot = shownSlot(st); return slot !== null && slotArchived(st.all, slot).has(row.id) })
  // A recurring item: its template says its rule after its text, an instance carries the mark.
  const repeat = usePad((st) => (row.repeat || row.origin ? repeatMark(st.all, row.id) : ''))
  // A rule from a later build: the line is shown and not changed.
  const locked = row.repeat !== null && unread(row)
  // In the Archive, a line on top says the pad it was in.
  const source = usePad((st) => { const src = archiveOnScreen(st)?.sources.get(row.id); return src ? padName(st.all, src.padId) : null })
  // A reminder (core/boomerang.ts): a flag after the words that says when, and once its day
  // has come the words underlined, for as long as the reminder is on. In Later itself the
  // headings say the day, so a top-level line there says its pad in the flag's place.
  const inLater = usePad((st) => laterShown(st))
  const today = dayNow().day
  const due = row.due && row.due !== FOREVER ? row.due : null
  const back = due !== null && due <= today
  const going = usePad((st) => heldTo(st, row.id))
  const laterPad = usePad((st) => (laterShown(st) && row.parentId === null ? padName(st.all, padOf(st.all, row.id)) : null))
  const hasChildren = childCount > 0
  const folded = row.collapsed && hasChildren
  const category = useLook(row.id)
  // In its category's own pad a line shows no icon, only the bullet in the category's color.
  const padCategory = usePadCategoryOf(row.id)
  // A line with a category draws its bullet in the category's color: the dot, the ring, the
  // cross, the # and the number, and the pin (Kevin, 2026-11-27). Its icon beside the bullet
  // still carries the meaning.
  const scheme = useColorScheme()
  const catInk = category ? PALETTES[scheme === 'dark' ? 'dark' : 'light'][category.color] : null
  const ink = catInk ?? (isEditing ? theme.accent : theme.inkSoft)
  const doneInk = catInk ?? theme.inkMute
  const sel = useRef({ start: 0, end: 0 })
  // Moving the line (the toolbar's up arrow, say) makes the native list take its view out
  // and put it back, which blurs the input and would end editing and drop the keyboard.
  // A blur right after the line changed place is that, not the user leaving: take focus back.
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const place = useRef({ key: `${row.parentId}/${row.rank}`, movedAt: 0 })
  if (place.current.key !== `${row.parentId}/${row.rank}`) place.current = { key: `${row.parentId}/${row.rank}`, movedAt: Date.now() }
  // Local mirror of the text while editing, so each keystroke renders before the store.
  const [draft, setDraft] = useState(row.text)
  // The caret is placed declaratively: a one-shot controlled `selection` on mount (or when
  // the store asks again via rev), released as soon as the input reports a selection. No
  // imperative calls on a ref that may be mid-unmount.
  const [pendingSel, setPendingSel] = useState<{ start: number; end: number } | undefined>(undefined)
  useEffect(() => {
    if (!isEditing) setDraft(row.text)
  }, [row.text, isEditing])
  // Becoming the editing row re-seeds the draft during render, not in the effect above:
  // Backspace at the start of the line below changes this row's text and makes it the
  // editing row in one render, which the effect skips, so the input showed the old text
  // and the folded-in text was gone (and the next keystroke wrote that loss to the store).
  const [wasEditing, setWasEditing] = useState(isEditing)
  if (wasEditing !== isEditing) {
    setWasEditing(isEditing)
    if (isEditing) setDraft(row.text)
  }
  // Asked to place the caret again while it is being edited (editing.rev): if the store's
  // words are not the draft's, they were written from outside the input, so take them.
  // Keys typed right after Enter can reach the line before's input, and the store hands
  // them on to this one (cmdTextChanged).
  const rev = isEditing ? editing!.rev : null
  const [seenRev, setSeenRev] = useState(rev)
  if (seenRev !== rev) {
    setSeenRev(rev)
    if (rev !== null && wasEditing && draft !== row.text) setDraft(row.text)
  }
  useEffect(() => {
    if (!isEditing) return
    // Do not reset the draft here: it is seeded on mount and keystrokes may already have
    // landed by the time this effect runs.
    const pos = editing!.caret === 'end' ? row.text.length : Math.min(editing!.caret, row.text.length)
    // The caret we know of is where it is being put, not where the last edit left it (or the
    // 0 it starts at): onSelectionChange can come late, and a Backspace before it read as one
    // at the start of the line and merged the line into the one above.
    sel.current = { start: pos, end: pos }
    setPendingSel({ start: pos, end: pos })
    // Hand the selection back to the native input right after it has been applied; a
    // controlled selection left in place holds back typed text until the next event.
    const t = setTimeout(() => setPendingSel(undefined), 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, editing?.rev])

  // When the text last changed: a Backspace that deleted a character is not one at the start.
  const changedAt = useRef(0)
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (backTimer.current) clearTimeout(backTimer.current) }, [])

  function onChange(text: string) {
    changedAt.current = Date.now()
    setDraft(cmdTextChanged(row.id, text))
  }

  function onKeyPress(e: TextInputKeyPressEvent) {
    if (e.nativeEvent.key !== 'Backspace' || sel.current.start !== 0 || sel.current.end !== 0) return
    // The caret we track can be behind the real one, so a merge also needs the key to have
    // deleted nothing: no text change just before it (Android reports the change first) or
    // just after it (iOS reports the key first).
    const at = Date.now()
    if (at - changedAt.current < BACKSPACE_WINDOW_MS) return
    if (backTimer.current) clearTimeout(backTimer.current)
    backTimer.current = setTimeout(() => {
      backTimer.current = null
      if (changedAt.current >= at) return
      if (usePad.getState().editing?.id !== row.id) return
      cmdBackspaceAtStart(row.id)
    }, BACKSPACE_WINDOW_MS)
  }

  function onSelectionChange(e: TextInputSelectionChangeEvent) {
    const next = e.nativeEvent.selection
    // While the caret is being placed, a report of anywhere else is the input's own caret
    // from before the placement landed (0 on a fresh mount), not the user's.
    if (pendingSel && (next.start !== pendingSel.start || next.end !== pendingSel.end)) return
    sel.current = next
    if (pendingSel) setPendingSel(undefined)
  }

  // A numbered line shows its number whatever else it says it is (the flags never overlap).
  const divider = row.divider && number === null
  const bullet = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={selected ? 'Deselect line' : 'Select line'}
      hitSlop={{ top: 0, bottom: 0, left: 12, right: 4 }}
      onPress={() => clickSelect(row.id, { shift: false, meta: false })}
      onLongPress={(e) => onBulletLongPress(row.id, e.nativeEvent.pageX, e.nativeEvent.pageY)}
      delayLongPress={280}
      style={[s.bullet, big && s.bigBullet]}
    >
      {row.pinned && !row.done ? (
        // Pinned (More…, Pin to top): a pushpin in place of the bullet, ringed while doing.
        <View style={[s.pinBox, row.doing && [s.ring, { borderColor: ink }], folded && { backgroundColor: theme.rule, borderRadius: 8 }]}>
          <PinMark color={ink} />
        </View>
      ) : number !== null ? (
        <Text style={[s.num, { color: ink }, row.done && { color: doneInk, textDecorationLine: 'line-through' }, row.doing && [s.ringed, { borderColor: catInk ?? theme.inkSoft }]]}>{number}.</Text>
      ) : row.header ? (
        <Text style={[s.hash, { color: row.done ? doneInk : ink }, row.done && { textDecorationLine: 'line-through' }, row.doing && [s.ringed, { borderColor: catInk ?? theme.inkSoft }]]}>#</Text>
      ) : row.divider ? (
        // A section divider is not an item: no dot, but a faint one while its words are typed.
        <View style={[s.dot, { backgroundColor: isEditing ? theme.rule : 'transparent' }]} />
      ) : row.cancelled ? (
        // Cancelled (More…, Cancelled): a slashed ring in place of the cross.
        <CancelledMark color={doneInk} size={13} />
      ) : row.done && !row.checkbox ? (
        <Text style={[s.cross, { color: doneInk }]}>×</Text>
      ) : row.doing ? (
        // Doing: the dot inside a ring (a folded one fills the ring with the fold's grey).
        <View style={[s.ring, { borderColor: ink }, folded && { backgroundColor: theme.rule }]}>
          <View style={[s.dot, { backgroundColor: ink }]} />
        </View>
      ) : (
        <View
          style={[
            s.dot,
            // (A ticked checkbox keeps its dot: the box beside it carries the mark.)
            { backgroundColor: row.done ? doneInk : ink },
            // A blank line is a spacer with no dot, unless it has a category.
            row.text === '' && !catInk && { backgroundColor: isEditing ? theme.rule : 'transparent' },
            folded && { borderWidth: 5, borderColor: theme.rule, width: 16, height: 16, borderRadius: 8 },
          ]}
        />
      )}
    </Pressable>
  )

  return (
    <View
      onLayout={(e) => onLayout(row.id, e)}
      style={[s.row, { paddingLeft: depth * INDENT }, card && [s.card, { paddingLeft: 6 + depth * INDENT, backgroundColor: theme.paperRaised, borderColor: theme.rule }, big && s.cardTop, card === 'first' && s.cardHead, (card === 'last' || card === 'only') && s.cardEnd], selected && { backgroundColor: theme.accentSoft }, selectedChild && { backgroundColor: theme.accentFaint }, dragging && { opacity: 0.35 }, preview && { backgroundColor: theme.accentSoft, opacity: 0.75 }]}
    >
      {bullet}
      {category && category.id !== padCategory && (
        // The line's category (its pad's or sub-pad's look): its icon in a squircle of its color,
        // or its name where it has none. It works as the bullet does: a tap selects the line,
        // a press and hold drags it (the pad's pan over the left strip; the long press here
        // only keeps the release from also selecting).
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Category: ${category.label}`}
          onPress={() => clickSelect(row.id, { shift: false, meta: false })}
          onLongPress={(e) => onBulletLongPress(row.id, e.nativeEvent.pageX, e.nativeEvent.pageY)}
          delayLongPress={280}
          style={[s.category, row.done && { opacity: 0.55 }]}
        >
          <CategoryBadge category={category} wordWhenBare />
        </Pressable>
      )}
      {row.checkbox && number === null && (
        // A checkbox line: the bullet as any line has it, then a box that one tap ticks (the
        // line is done) or unticks.
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: row.done }}
          accessibilityLabel={row.cancelled ? 'Cancelled. Tap to untick.' : row.done ? 'Ticked. Tap to untick.' : 'Not ticked. Tap to tick.'}
          hitSlop={{ top: 0, bottom: 0, left: 4, right: 4 }}
          onPress={() => cmdTick(row.id)}
          style={[s.tick, big && s.bigBullet]}
        >
          <View style={[s.tickBox, { borderColor: row.done ? theme.inkMute : theme.inkSoft }]}>
            {row.done && <Text style={[s.tickMark, { color: theme.inkMute }]}>{row.cancelled ? '–' : '✓'}</Text>}
          </View>
        </Pressable>
      )}
      {isEditing ? (
        <TextInput
          autoFocus
          editable={!locked}
          selection={pendingSel}
          value={ANDROID ? undefined : draft}
          multiline
          scrollEnabled={false}
          autoCorrect
          onChangeText={onChange}
          onKeyPress={onKeyPress}
          onSelectionChange={onSelectionChange}
          ref={input}
          onBlur={() => {
            if (Date.now() - place.current.movedAt < MOVE_BLUR_MS && usePad.getState().editing?.id === row.id) {
              input.current?.focus()
              return
            }
            if (usePad.getState().editing?.id === row.id) usePad.setState({ editing: null })
          }}
          style={[s.text, s.input, big && s.bigText, { color: row.done ? theme.inkMute : theme.ink }, row.header && s.bold, row.done && { textDecorationLine: 'line-through', textDecorationColor: row.cancelled ? theme.inkMute : theme.accent }, divider && { color: theme.inkMute, textAlign: 'center' }]}
          accessibilityLabel={divider ? 'Divider text' : 'Line text'}
        >
          {ANDROID ? <Text style={[s.inputLine, big && s.bigLine]}>{draft}</Text> : null}
        </TextInput>
      ) : divider ? (
        // A section divider: a rule across the line, its words (if any) centered in it and gray.
        <Pressable style={[s.textWrap, s.divider]} onPress={() => edit(row.id, 'end')} accessibilityLabel={row.text.trim() ? `Divider: ${row.text.trim()}` : 'Divider'}>
          <View style={[s.dividerRule, { backgroundColor: theme.rule }]} />
          {row.text.trim() !== '' && (
            // The Settings headings' type (MenuScreen's heading): small, spaced capitals, all one height.
            <Text style={[s.dividerText, { color: theme.inkMute }]}>{row.text.trim().toUpperCase()}</Text>
          )}
          {row.text.trim() !== '' && <View style={[s.dividerRule, { backgroundColor: theme.rule }]} />}
        </Pressable>
      ) : (
        <Pressable
          style={s.textWrap}
          onPress={() => {
            if (row.fresh) cmdClearFresh(row.id)
            edit(row.id, 'end')
          }}
          accessibilityHint={row.fresh ? 'Came back from Later. Tap to edit, which clears the mark.' : undefined}
        >
          <Text style={[s.text, big && s.bigText, { color: row.done ? theme.inkMute : theme.ink }, row.header && s.bold, row.done && { textDecorationLine: 'line-through', textDecorationColor: row.cancelled ? theme.inkMute : theme.accent }]}>
            {row.text === '' ? ' ' : row.fresh || (back && !inLater) ? (
              // Back from a boomerang and not touched since (as Things marks what turned up in
              // Today): its words underlined in the accent, so the bullets' column stays the
              // tree's alone (Kevin, 2026-12-08; a dot before the text until then). A tap in
              // to edit, or any edit to the line, takes it off. Android draws the line in the
              // text's color: it takes no textDecorationColor.
              <Text style={{ textDecorationLine: row.done ? 'underline line-through' : 'underline', textDecorationColor: theme.accent }}>{marked(row.text, theme, row.done)}</Text>
            ) : marked(row.text, theme, row.done)}
            {row.slot && row.slot !== inSlot && (
              // The hour this line is in (Hours), in words, small, after the text.
              <Text style={[s.slot, { color: theme.inkSoft }, !row.done && slotPast(row.slot, new Date(), dayNow().start) && { color: theme.accent, fontWeight: '700' }]}>{'\u2002'}{slotWords(row.slot)}</Text>
            )}
            {due !== null && !(inLater && row.parentId === null) && (
              // The reminder's flag: bold once its day has come (the words carry it, not the color).
              <Text style={[s.slot, { color: theme.inkSoft }, back && { color: theme.ink, fontWeight: '700' }]} accessibilityLabel={back ? 'A reminder for now' : `A reminder for ${dueLabel(due, today)}`}>{'\u2002'}⚑ {dueLabel(back ? NOW : due, today)}</Text>
            )}
            {laterPad !== null && <Text style={[s.slot, { color: theme.inkMute }]} accessibilityLabel={`It is in ${laterPad}`}>{'\u2002'}{laterPad}</Text>}
            {repeat !== '' && <Text style={[s.slot, { color: theme.inkSoft }]}>{'\u2002'}{repeat}</Text>}
            {source !== null && <Text style={[s.slot, { color: theme.inkMute }]} accessibilityLabel={`It was in ${source}`}>{'\u2002'}{source}</Text>}
            {folded && (
              // Nested so it sits right after the last word, wrapping with it. A nested Text
              // takes a background but no padding or radius on iOS, hence the spaces.
              <Text
                accessibilityRole="button"
                accessibilityLabel={`Expand ${foldCount} ${foldCount === 1 ? 'line' : 'lines'}`}
                onPress={() => apply((rows, ctx) => toggleCollapsed(rows, ctx, row.id), { label: 'toggleFold' })}
                style={[s.chip, { backgroundColor: theme.accentSoft, color: row.done ? theme.inkMute : theme.inkSoft }]}
              >
                {'\u2002'}{foldCount > 0 ? `+${foldCount}` : '…'}{'\u2002'}
              </Text>
            )}
          </Text>
        </Pressable>
      )}
      {going !== null && (
        // A move that waits for the focus to leave (the store's holds): where the line went.
        <Text accessibilityLabel={`Moved to ${going}`} numberOfLines={1} style={[s.going, { color: theme.ink, borderColor: theme.inkMute }]}>→ {going}</Text>
      )}
      {big && !archived && (
        // An hour's current item, as a card: the toolbar's "add a sub item", small, at its right.
        <Pressable accessibilityRole="button" accessibilityLabel="Add a sub item to this card" hitSlop={8} onPress={() => cmdAddChildOf(row.id)} style={({ pressed }) => [s.cardSub, { opacity: pressed ? 0.5 : 1 }]}>
          <LineIcon icon="addChild" color={theme.inkSoft} ground={theme.paperRaised} />
        </Pressable>
      )}
      {archived && (
        // Archived, and still in its hour: the box at the right brings it back where it was
        // in its pad, as done or as open as it is (Kevin, 2026-11-27).
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Archived. Tap to unarchive."
          hitSlop={8}
          onPress={() => cmdSlotUnarchive(row.id)}
          style={({ pressed }) => [s.archived, { opacity: pressed ? 0.5 : 1 }]}
        >
          <ArchivedMark color={theme.inkSoft} />
        </Pressable>
      )}
    </View>
  )
})

// An archive box drawn with Views: a lid, a body, a slot for the label.
// A line's words as they read: **bold**, *italic*, __underline__, ~~strikethrough~~,
// ==highlight==, `code`, symbols left in; children for a Text. A link (not inside code) is
// a pill of a chain and its host (core's linkHost), as on the web: a tap on it opens the
// link, a tap anywhere else on the line still reaches the line's Pressable. A nested Text
// replaces the decoration it inherits, so a done line's strike is repeated. Sort's card
// and the Deleted screen draw their text with it too.
export function marked(text: string, theme: Theme, done = false) {
  return inlineSpans(text).flatMap((sp, i) => {
    const strike = sp.strike || done
    const line: TextStyle['textDecorationLine'] = sp.underline ? (strike ? 'underline line-through' : 'underline') : strike ? 'line-through' : undefined
    const plain = !sp.bold && !sp.italic && !line && !sp.highlight && !sp.code
    const style = [
      sp.bold && s.bold,
      sp.italic && s.italic,
      line && { textDecorationLine: line },
      sp.code && [s.code, { backgroundColor: theme.codeBg }],
      sp.highlight && { backgroundColor: theme.markHl },
    ]
    const piece = (t: string, key: string) => (plain ? t : <Text key={key} style={style}>{t}</Text>)
    if (sp.code) return [piece(sp.text, `${i}`)]
    const out: (string | React.JSX.Element)[] = []
    let last = 0
    for (const m of sp.text.matchAll(URL_RE)) {
      if (m.index > last) out.push(piece(sp.text.slice(last, m.index), `${i}.${last}`))
      out.push(<LinkPill key={`${i}.${m.index}`} url={m[0]} theme={theme} done={done} />)
      last = m.index + m[0].length
    }
    if (last < sp.text.length) out.push(piece(sp.text.slice(last), `${i}.${last}`))
    return out
  })
}

// A link inside a line's Text: an inline view, so it can have a rounded outline (a nested
// Text's background cannot be rounded on iOS). Neutral, like the web's: the chain and the
// shape say "link", not a color.
function LinkPill({ url, theme, done }: { url: string; theme: Theme; done: boolean }) {
  const host = linkHost(url)
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Link: ${host}`}
      accessibilityHint={url}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={() => void Linking.openURL(url).catch(() => {})}
      style={({ pressed }) => [s.pill, { borderColor: pressed ? theme.inkMute : theme.rule }]}
    >
      <LinkGlyph color={theme.inkMute} />
      <Text style={[s.pillText, { color: done ? theme.inkMute : theme.inkSoft }, done && { textDecorationLine: 'line-through', textDecorationColor: theme.accent }]}>{host}</Text>
    </Pressable>
  )
}

// Two links of a chain, drawn with Views like the toolbar's icons (no SVG module).
function LinkGlyph({ color }: { color: string }) {
  const link = { position: 'absolute', width: 7, height: 4.2, borderRadius: 2.1, borderWidth: 1.3, borderColor: color, transform: [{ rotate: '-45deg' }] } as const
  return (
    <View style={{ width: 11, height: 11 }}>
      <View style={[link, { left: 0.3, top: 5.1 }]} />
      <View style={[link, { left: 3.7, top: 1.7 }]} />
    </View>
  )
}

function ArchivedMark({ color }: { color: string }) {
  return (
    <View style={{ width: 16, alignItems: 'center' }}>
      <View style={{ width: 16, height: 5, borderWidth: 1.5, borderColor: color, borderRadius: 1.5 }} />
      <View style={{ width: 13, height: 9, borderWidth: 1.5, borderTopWidth: 0, borderColor: color, borderBottomLeftRadius: 1.5, borderBottomRightRadius: 1.5, alignItems: 'center' }}>
        <View style={{ width: 5, height: 1.5, marginTop: 2, borderRadius: 1, backgroundColor: color }} />
      </View>
    </View>
  )
}

// A pushpin drawn with Views (no icon font, no SVG module): a cap, a body that flares at
// the foot, and the needle, leaning like the web's.
export function PinMark({ color }: { color: string }) {
  return (
    <View style={s.pin}>
      <View style={[s.pinCap, { backgroundColor: color }]} />
      <View style={[s.pinBody, { backgroundColor: color }]} />
      <View style={[s.pinFoot, { backgroundColor: color }]} />
      <View style={[s.pinNeedle, { backgroundColor: color }]} />
    </View>
  )
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 4, paddingRight: 8 },
  // An open hour's first item, with what is under it, as a card.
  card: { borderLeftWidth: 1, borderRightWidth: 1, borderRadius: 0, paddingRight: 12 },
  cardTop: { borderTopWidth: 1, borderTopLeftRadius: 8, borderTopRightRadius: 8, paddingTop: 10, marginTop: 4 },
  // The card's own line over the lines under it: a rule between them.
  cardHead: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 8 },
  cardEnd: { borderBottomWidth: 1, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, paddingBottom: 10, marginBottom: 10 },
  // The card's own line, larger, as on Sort's card.
  bigText: { fontSize: BIG, lineHeight: BIG_LINE },
  bigLine: { lineHeight: BIG_LINE },
  bigBullet: { minHeight: BIG_LINE },
  cardSub: { width: 30, height: BIG_LINE, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  bullet: { width: GUTTER, minHeight: LINE, alignItems: 'center', justifyContent: 'center' },
  archived: { width: 28, height: LINE, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  tick: { minHeight: LINE, justifyContent: 'center', marginRight: 7 },
  tickBox: { width: 16, height: 16, borderRadius: 3, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  tickMark: { fontSize: 11, lineHeight: 13, fontWeight: '700' },
  pinBox: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center' },
  pin: { width: 12, height: 14, alignItems: 'center', transform: [{ rotate: '40deg' }] },
  pinCap: { width: 7, height: 2.5, borderRadius: 1 },
  pinBody: { width: 4, height: 3.5 },
  pinFoot: { width: 8, height: 2, borderRadius: 1 },
  pinNeedle: { width: 1.5, height: 6, borderRadius: 0.75 },
  ring: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  ringed: { borderWidth: 1.5, borderRadius: 11, paddingHorizontal: 4, lineHeight: LINE - 4, overflow: 'hidden' },
  cross: { fontFamily: serif, fontSize: SIZE + 2, lineHeight: LINE },
  hash: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, fontWeight: '700' },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: mono, fontSize: SIZE - 2 },
  num: { fontFamily: serif, fontSize: SIZE - 1, lineHeight: LINE, fontVariant: ['tabular-nums'] },
  textWrap: { flex: 1, minHeight: LINE },
  text: { flex: 1, fontFamily: serif, fontSize: SIZE, lineHeight: LINE, padding: 0, margin: 0, textAlignVertical: 'top' },
  input: { transform: [{ translateY: -INPUT_SHIFT }] },
  inputLine: { lineHeight: LINE },
  category: { marginTop: (LINE - 22) / 2, marginRight: 6 },
  going: { flexShrink: 0, maxWidth: 150, marginLeft: 6, marginTop: (LINE - 20) / 2, paddingHorizontal: 6, lineHeight: 18, fontSize: 12, fontWeight: '600', borderWidth: 1, borderStyle: 'dashed', borderRadius: 4, overflow: 'hidden' },
  divider: { flexDirection: 'row', alignItems: 'center' },
  dividerRule: { flexGrow: 1, flexShrink: 1, flexBasis: 16, minWidth: 16, height: StyleSheet.hairlineWidth * 2 },
  // As MenuScreen's heading (Kevin, 2026-12-11; the system's sans-serif in small caps cut by hand before).
  dividerText: { flexShrink: 1, fontFamily: serif, fontSize: 12, lineHeight: LINE, textAlign: 'center', paddingHorizontal: 10, letterSpacing: 0.8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 1, borderWidth: 1, borderRadius: 999, transform: [{ translateY: 3 }] },
  pillText: { fontFamily: serif, fontSize: SIZE - 4, lineHeight: SIZE + 1 },
  slot: { fontSize: SIZE - 5, fontWeight: '400', fontStyle: 'normal', textDecorationLine: 'none' },
  chip: { fontSize: SIZE - 5, fontWeight: '400', textDecorationLine: 'none', fontVariant: ['tabular-nums'] },
})
