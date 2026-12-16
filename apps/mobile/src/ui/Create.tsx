// A new item, on Sort's card without the swipe, in a sheet: the + beside Search opens it,
// and so do the widget's + and the Add control (hissypad://add?pad=…, which used to ask
// for one line in a sheet of its own). The line is typed at the top; the pad or sub-pad it
// goes to, its hour and the way to it in its pad are on the card's top row. Under the line
// the sub items are the pad itself, zoomed into the new line (state/create.ts): the same
// rows, toolbar and floating buttons as the pad's. Return in the line or Add keeps it;
// Cancel takes it all back, and so does a line left without a word.
//
// widget.ts calls openCreate from outside React; the sheet is mounted once, in Pad.tsx.
// A + tapped from the home screen arrives while the app is still coming to the front,
// where autoFocus inside a modal fires before the sheet is up: the keyboard showed with
// no field behind it and the typing went nowhere. So the sheet opens once the app is
// active, each ask gets a modal of its own, and the field is focused in onShow.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { AppState, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { menu } from './Menu'
import { isLive, MAIN_PLACE, type Place } from '@hissypad/core'
import { slotWords } from '@hissypad/state'
import { useLinkFields } from './useLinkFields'
import {
  cmdAppendAtEnd, cmdCreateBegin, cmdCreateEnd, cmdCreateItem, cmdCreateMove, cmdCreateOpen, cmdCreateSetText, createDefaultPlace, createPlaceOf, placeFromKey, placeList, placeName, usePad,
  WIDGET_HOUR, WIDGET_INBOX, WIDGET_MAIN, WIDGET_TODAY, widgetHourKey,
} from '@hissypad/state'
import { categoryPrefix, cmdPickSlot, useLook } from '@hissypad/state/hours'
import { useKeyboardHeight } from '../keyboard'
import { serif, type Theme, SHEET_TOP } from '../theme'
import { FloatingButtons } from './FloatingButtons'
import { card, CardField, CardLine } from './Sort'
import { SubRows } from './SubRows'
import { CardButtons } from './CardButtons'
import { Toolbar } from './Toolbar'
import { PadIcon } from './TopIcons'
import { cmdFocus, cmdPickBoomerang, dueWords, captureDefaultsSet, cmdCapturedCardBegin, cmdCaptureDefaultsReset, placeKey, rememberCapture, setCaptureDefaults, useCaptureDefaults } from '@hissypad/state'

// `pad` is a widget pad key ('main', 'inbox' or a pad's row id), or null for the pad shown.
// `depth` is the undo stack's length as the sheet opens (cmdCreateBegin), for Cancel.
// `edit` is a line that is there already (one just captured, openCard): the sheet opens on
// it, under "Captured", and Cancel takes back what was changed here, not the line.
type Ask = { pad: string | null; seq: number; depth: number; edit?: string }
let seq = 0
let current: Ask | null = null
const listeners = new Set<(a: Ask | null) => void>()

function set(a: Ask | null) {
  current = a
  listeners.forEach((l) => l(a))
}

export function openCreate(pad: string | null = null) {
  const mine = ++seq
  const open = () => set({ pad, seq: mine, depth: cmdCreateBegin(pad === WIDGET_HOUR ? widgetHourKey() : pad === WIDGET_TODAY) })
  if (AppState.currentState === 'active') return open()
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return
    sub.remove()
    if (mine === seq) open()
  })
}

// The card of a line that is there already: the one a share just added (capture.ts).
// False when the line is not here.
export function openCard(id: string): boolean {
  const mine = ++seq
  const open = () => {
    const depth = cmdCapturedCardBegin(id)
    if (depth !== null) set({ pad: null, seq: mine, depth, edit: id })
  }
  if (!isLive(usePad.getState().all[id])) return false
  if (AppState.currentState === 'active') {
    open()
    return true
  }
  const sub = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return
    sub.remove()
    if (mine === seq) open()
  })
  return true
}

function useAsk(): Ask | null {
  const [ask, setAsk] = useState<Ask | null>(current)
  useEffect(() => {
    listeners.add(setAsk)
    setAsk(current)
    return () => { listeners.delete(setAsk) }
  }, [])
  return ask
}

// True while the sheet is up: the pad behind it draws no rows and no toolbar then, since
// the sheet draws the same ones (two fields for one line would fight over the keyboard).
export function useCreating(): boolean {
  return useAsk() !== null
}

const oneLine = (t: string) => t.replace(/\r?\n/g, ' ')

// `children` are the pad's hour and Later pickers, drawn inside the sheet while it is
// up so they open over it. `onOpen` runs after the pad icon: the app shows the pad.
export function CreateSheet({ theme, onOpen, children }: { theme: Theme; onOpen: () => void; children?: ReactNode }) {
  const ask = useAsk()
  if (!ask) return null
  return <Sheet key={ask.seq} ask={ask} theme={theme} onOpen={onOpen}>{children}</Sheet>
}

function Sheet({ ask, theme, onOpen, children }: { ask: Ask; theme: Theme; onOpen: () => void; children?: ReactNode }) {
  const kb = useKeyboardHeight()
  const all = usePad((st) => st.all)
  const rows = usePad((st) => st.rows)
  const zoomed = usePad((st) => st.zoomId !== null)
  const editing = usePad((st) => st.editing)
  const selection = usePad((st) => st.selection)
  const depth = ask.depth
  const [place, setPlace] = useState<Place>(() => {
    if (ask.edit) return createPlaceOf(usePad.getState().all, ask.edit)
    if (ask.pad === null) return createDefaultPlace()
    if (ask.pad === WIDGET_MAIN || ask.pad === WIDGET_INBOX || ask.pad === WIDGET_TODAY || ask.pad === WIDGET_HOUR) return MAIN_PLACE
    return placeFromKey(usePad.getState().all, ask.pad) ?? MAIN_PLACE
  })
  // The line's id, in a ref as well as in state: keystrokes can arrive faster than a render,
  // and each one must find the line the first one made instead of making another.
  const [id, setIdState] = useState<string | null>(ask.edit ?? null)
  const idRef = useRef<string | null>(ask.edit ?? null)
  const setId = (next: string | null) => {
    idRef.current = next
    setIdState(next)
  }
  const liveId = () => (idRef.current !== null && isLive(usePad.getState().all[idRef.current]) ? idRef.current : null)
  const [draft, setDraft] = useState('')
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const ended = useRef(false)
  // What the last captured card left, as this one opened: its link's box starts from it.
  const remembered = useRef(useCaptureDefaults.getState())
  const row = id !== null && isLive(all[id]) ? all[id] : null

  // An undo (a shake) can take the line away again: the card goes back to a blank one.
  useEffect(() => {
    if (id !== null && !row) {
      setId(null)
      setDraft('')
    }
  }, [id, row])

  // Whether the line has sub items: the pad's rows while the store is zoomed into it.
  const hasSubs = zoomed && row !== null && Object.keys(rows).length > 0

  // The line, made now if it was not yet (the hour or a sub item before a word is typed).
  function ensure(): string {
    const have = liveId()
    if (have) return have
    const made = cmdCreateItem(place, draft)
    setId(made)
    return made
  }

  function finish(keep: boolean) {
    if (ended.current) return
    ended.current = true
    Keyboard.dismiss()
    // Cancel on a captured line's card takes back what it remembered here, too.
    if (ask.edit && !keep) setCaptureDefaults(remembered.current)
    cmdCreateEnd(depth, liveId(), keep)
    set(null)
  }

  // The card's full-screen button: the item is kept, the sheet closes, and the line is focused.
  function focus() {
    if (ended.current) return
    const have = liveId() ?? (draft.trim() !== '' ? ensure() : null)
    if (!have) return
    ended.current = true
    Keyboard.dismiss()
    const kept = cmdCreateEnd(depth, have, true)
    set(null)
    if (kept) cmdFocus([kept])
  }

  function seeInPad() {
    if (ended.current || !row) return
    ended.current = true
    Keyboard.dismiss()
    if (cmdCreateOpen(depth, row.id)) onOpen()
    set(null)
  }

  function onText(value: string) {
    const text = oneLine(value)
    const have = liveId()
    if (have) cmdCreateSetText(have, text)
    else if (text.trim() === '') setDraft(text)
    else setId(cmdCreateItem(place, text))
  }

  // Every pad and sub-pad (iOS stacks them).
  function pickPlace() {
    menu(ask.edit ? 'Move to' : 'Add to', undefined, [
      ...placeList(all).map((p) => ({
        text: categoryPrefix(p.category) + p.label,
        onPress: () => {
          setPlace({ padId: p.padId, subId: p.subId })
          if (row) cmdCreateMove(row.id, p)
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }

  const text = row ? row.text : draft
  // A captured line that ends in a link: its name and its link are two fields, and the box
  // beside the link leaves it out. The line is still the two together.
  const link = useLinkFields(row ? row.text : null, ask.edit !== undefined, (line) => { const have = liveId(); if (have) cmdCreateSetText(have, line) }, remembered.current.link)
  // A captured line's card remembers what it is set to (state/captureDefaults.ts): its pad,
  // its time and whether its link is kept, each as it changes. The next card opens with them.
  const defaults = useCaptureDefaults()
  const choice = ask.edit && row ? `${placeKey(createPlaceOf(all, row.id))}|${row.slot ?? ''}|${row.due ?? ''}|${link ? link.include : ''}` : null
  const chosen = useRef(choice)
  useEffect(() => {
    if (choice === null || choice === chosen.current || !row) return
    chosen.current = choice
    rememberCapture(row.id, link ? link.include : null)
  }, [choice])
  function resetDefaults() {
    cmdCaptureDefaultsReset(row?.id ?? null)
    setPlace(MAIN_PLACE)
    if (link && !link.include) link.setInclude(true)
  }
  const slot = row?.slot ?? null
  const due = row?.due ?? null
  const category = useLook(row?.id)
  const can = text.trim() !== '' || hasSubs
  const where = placeName(all, place)

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => finish(true)} onShow={() => input.current?.focus()}>
      {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP, backgroundColor: theme.paper }} />}
      <View style={[s.root, { backgroundColor: theme.paper, paddingBottom: kb }]}>
        {/* As Sort's: the title, then the way out as a link, and the card's round buttons at
            the right, over the card. What keeps the card (Add) is under it. */}
        <View style={s.head}>
          <Text numberOfLines={1} style={[s.title, { color: theme.ink }]}>{ask.edit ? 'Captured' : 'New item'}</Text>
          <Pressable onPress={() => finish(false)} style={s.btn} hitSlop={12} accessibilityRole="button" accessibilityLabel="Cancel" accessibilityHint={ask.edit ? 'Takes back what was changed here: the line stays' : 'Takes it back: nothing is added'}>
            <Text style={[s.btnText, { color: theme.inkSoft, textDecorationLine: 'underline' }]}>Cancel</Text>
          </Pressable>
          <CardButtons theme={theme} slot={slot} due={due} onHour={() => cmdPickSlot([ensure()])} onBoomerang={() => cmdPickBoomerang([ensure()])} onMove={pickPlace} {...(ask.edit ? {} : { onFocus: focus })} style={s.tools} />
        </View>
        <View style={s.scroll}>
        <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          <View style={[card.card, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
            <View style={card.top}>
              <Pressable onPress={pickPlace} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Goes to ${where}, change`} style={({ pressed }) => [s.place, { opacity: pressed ? 0.5 : 1 }]}>
                <Text numberOfLines={1} style={[s.placeText, { color: theme.inkMute }]}>
                  In <Text style={{ color: theme.ink, textDecorationLine: 'underline', textDecorationStyle: 'dotted', textDecorationColor: theme.inkMute }}>{where}</Text> ▾
                </Text>
              </Pressable>
              {slot && <Text style={[card.slot, { color: theme.inkSoft, borderColor: theme.rule }]}>{slotWords(slot)}</Text>}
              {due && <Text style={[card.slot, { color: theme.inkSoft, borderColor: theme.rule }]}>Later: {dueWords(due)}</Text>}
              <Pressable
                onPress={seeInPad}
                disabled={!row || !can}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="See it in the pad"
                accessibilityHint="Adds it and goes to it in its pad"
                style={({ pressed }) => [card.hour, { opacity: !row || !can ? 0.4 : pressed ? 0.5 : 1 }]}
              >
                <PadIcon color={theme.inkSoft} />
              </Pressable>
            </View>
            <CardLine category={category} theme={theme} onSub={() => { ensure(); cmdAppendAtEnd() }}>
              <CardField
                ref={input}
                value={link ? link.name : text}
                onChangeText={(value) => (link ? link.setName(oneLine(value)) : onText(value))}
                multiline
                scrollEnabled={false}
                autoCapitalize="sentences"
                submitBehavior="blurAndSubmit"
                returnKeyType="done"
                enablesReturnKeyAutomatically
                // Return passes the field's own text: the last keystrokes (or the word
                // autocorrect fixes on return) can reach the field a moment before the store.
                onSubmitEditing={(e) => {
                  const last = oneLine(e.nativeEvent.text)
                  if (link) {
                    if (last !== link.name) link.setName(last)
                    if (last.trim() !== '' || (link.include && link.url.trim() !== '') || hasSubs) finish(true)
                    return
                  }
                  if (last !== text) onText(last)
                  if (last.trim() !== '' || hasSubs) finish(true)
                }}
                placeholder={link ? 'A name for the link' : 'A new line'}
                placeholderTextColor={theme.inkMute}
                accessibilityLabel={link ? 'Name' : 'Line text'}
                style={[card.text, card.lineText, { color: theme.ink }]}
              />
            </CardLine>
            {link && (
              <View style={s.link}>
                <Pressable
                  onPress={() => link.setInclude(!link.include)}
                  hitSlop={10}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: link.include }}
                  accessibilityLabel="Keep the link on the line"
                  style={[s.linkBox, { borderColor: link.include ? theme.accent : theme.inkMute, backgroundColor: link.include ? theme.accent : 'transparent' }]}
                >
                  {link.include && <Text style={[s.linkTick, { color: theme.paper }]}>✓</Text>}
                </Pressable>
                <TextInput
                  value={link.url}
                  onChangeText={link.setUrl}
                  editable={link.include}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="https://"
                  placeholderTextColor={theme.inkMute}
                  accessibilityLabel="Link"
                  style={[s.linkField, { borderColor: theme.rule, color: link.include ? theme.ink : theme.inkMute, textDecorationLine: link.include ? 'none' : 'line-through' }]}
                />
              </View>
            )}
            {/* The sub items, under a rule; a line with none has neither. */}
            {hasSubs && (
              <View style={[card.subs, { borderTopColor: theme.rule }]}>
                <SubRows id={row?.id ?? null} theme={theme} />
              </View>
            )}
          </View>
          <View style={s.actions}>
            {ask.edit && captureDefaultsSet(defaults) && (
              <Pressable onPress={resetDefaults} hitSlop={8} accessibilityRole="button" accessibilityLabel="Reset to defaults" accessibilityHint="The next captured line opens as this one is set. Reset puts this one and the next back in the Inbox, with no time and with the link" style={[s.btn, s.reset]}>
                <Text style={[s.btnText, { fontSize: 14, color: theme.inkSoft, textDecorationLine: 'underline' }]}>Reset to defaults</Text>
              </Pressable>
            )}
            <Pressable onPress={() => finish(true)} disabled={!can} accessibilityRole="button" accessibilityLabel={ask.edit ? 'Done' : 'Add'} accessibilityState={{ disabled: !can }} style={({ pressed }) => [s.add, { backgroundColor: theme.ink, opacity: !can ? 0.45 : pressed ? 0.7 : 1 }]}>
              <Text style={[s.addText, { color: theme.paper }]}>{ask.edit ? 'Done' : 'Add'}</Text>
            </Pressable>
          </View>
        </ScrollView>
        {/* The pad's own floating buttons and toolbar, for the sub item being typed or the
            ones selected. With nothing targeted neither shows: this sheet has its own +. */}
        {(editing || selection.length > 0) && <FloatingButtons theme={theme} />}
        </View>
        <Toolbar theme={theme} />
        {children}
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, paddingTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingBottom: 8, paddingHorizontal: 16 },
  tools: { flex: 1 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 14 },
  add: { minHeight: 44, paddingHorizontal: 20, borderRadius: 4, alignItems: 'center', justifyContent: 'center' },
  title: { flexShrink: 1, fontFamily: serif, fontSize: 19 },
  btn: { minHeight: 44, justifyContent: 'center' },
  reset: { marginRight: 'auto' },
  btnText: { fontFamily: serif, fontSize: 16 },
  addText: { fontFamily: serif, fontSize: 16 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 96 },
  place: { flexShrink: 1, marginRight: 'auto' },
  placeText: { fontFamily: serif, fontSize: 14 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  linkBox: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  linkTick: { fontSize: 14, lineHeight: 16, fontWeight: '700' },
  linkField: { flex: 1, minHeight: 40, paddingHorizontal: 10, paddingVertical: 6, borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 6, fontFamily: serif, fontSize: 15 },
})
