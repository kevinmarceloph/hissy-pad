// The Diary on the phone (Kevin, 2026-12-29; the web's is apps/web/src/panels/Diary.tsx):
// free writing to think things through. The box at the end has the caret when the screen
// opens, and the keyboard's return locks the paragraph, which cannot be changed after that:
// it can be answered, commented on, put under a title, and its words linked to lines of the
// pads. Under each paragraph is its stream: the cards of the lines it names, then its
// comments. The rules are core's diary.ts and the store state's hours/diary.ts, as the
// web's. A phone has no selection to read in a locked paragraph, so words are tapped
// instead: "Link words", then the first and the last word.
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from 'zustand'
import {
  atMention, bulletOf, diaryAnswers, diaryGist, diaryGroups, diaryLogs, diaryNotes, diaryParas, diaryTotals, docDrawn, docEnter, docInList, docLines, docUndrawn, docWords, groupSpan, monthDays, noteFolded, noteLong, paraLines, paraLogs, paraRuns, paraWords, refLinks, runningTitle, wordSpan,
  type DiaryGroup, type DiaryLog, type DiaryRow, type DiaryWord, type DocStyle, type Rows,
} from '@hissypad/core'
import { dayDate, dayOf } from '@hissypad/core/hours'
import { dayNow, lineHit, search, slotWords, usePad, type SearchHit } from '@hissypad/state'
import { cmdDiaryItem, openHours, type DiaryState, type HoursStores } from '@hissypad/state/hours'
import { askText, menu } from './Menu'
import { HitFace } from './Search'
import { GUTTER, LINE, SHEET_TOP, SIZE, serif, type Theme } from '../theme'

const ANDROID = Platform.OS === 'android'
const PICK_MAX = 7

const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })
// What a shut stream says it holds. The web's `streamSays`.
const streamSays = (lines: number, notes: number, logs: number) => [lines > 0 && `${lines} ${lines === 1 ? 'line' : 'lines'}`, logs > 0 && `${logs} ${logs === 1 ? 'change' : 'changes'}`, notes > 0 && `${notes} ${notes === 1 ? 'comment' : 'comments'}`].filter(Boolean).join(', ')
// What was done to a line, in words. The web's `logSays`: change the two together.
function logSays(log: DiaryLog): string {
  switch (log.did) {
    case 'done': return 'Done'
    case 'cancelled': return 'Cancelled'
    case 'doing': return 'Doing'
    case 'open': return 'Open again'
    case 'slot': return log.to ? `Given ${slotWords(log.to)}` : 'Given a time'
    case 'unslot': return 'Not scheduled any more'
    case 'later': return log.to ? `Remind ${shortDay(log.to)}` : 'Given a reminder'
    case 'unlater': return 'Reminder taken off'
  }
}
// A style of the words, as a text style.
function runStyle(styles: readonly DocStyle[], theme: Theme): TextStyle | undefined {
  if (styles.length === 0) return undefined
  const lines = [styles.includes('underline') && 'underline', styles.includes('strike') && 'line-through'].filter(Boolean).join(' ')
  return {
    ...(styles.includes('bold') ? { fontWeight: '700' as const } : null),
    ...(styles.includes('italic') ? { fontStyle: 'italic' as const } : null),
    ...(lines ? { textDecorationLine: lines as TextStyle['textDecorationLine'] } : null),
    ...(styles.includes('highlight') ? { backgroundColor: theme.accentSoft } : null),
    ...(styles.includes('code') ? { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: SIZE - 2 } : null),
  }
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// The lines a picker offers for some words: live ones, of every pad, no pad's own row.
function linesFor(all: Rows, query: string): SearchHit[] {
  if (query.trim() === '') return []
  return search(all, query, null, PICK_MAX * 2).groups.flatMap((g) => g.hits).filter((h) => !h.isPad && !h.archived).slice(0, PICK_MAX)
}

// Words that were picked, in a locked paragraph (its id) or in the box (null).
type Picked = { id: string | null; from: number; to: number; words: string }

// A list of lines to pick one from: over the box for an "@", in the link picker.
function PickList({ hits, onPick, empty, theme }: { hits: SearchHit[]; onPick: (h: SearchHit) => void; empty: string; theme: Theme }) {
  if (hits.length === 0) return <Text style={[s.small, s.italic, { color: theme.inkMute }]}>{empty}</Text>
  return (
    <View accessibilityRole="list">
      {hits.map((h) => (
        <Pressable key={h.id} accessibilityRole="button" onPress={() => onPick(h)} style={({ pressed }) => [s.card, { borderColor: theme.rule, backgroundColor: pressed ? theme.accentSoft : theme.paperRaised }]}>
          <HitFace hit={h} theme={theme} />
        </Pressable>
      ))}
    </View>
  )
}

// The picker for words that were picked: find the line they are, starting from the words.
function LinkSheet({ picked, all, onPick, onClose, theme }: { picked: Picked | null; all: Rows; onPick: (line: string) => void; onClose: () => void; theme: Theme }) {
  const insets = useSafeAreaInsets()
  const [query, setQuery] = useState('')
  useEffect(() => { setQuery(picked ? diaryGist(picked.words, 60) : '') }, [picked])
  const hits = useMemo(() => (picked ? linesFor(all, query) : []), [picked, all, query])
  return (
    <Modal visible={picked !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP, backgroundColor: theme.paper }} />}
      <View style={[s.sheet, { backgroundColor: theme.paper }]}>
        <View style={s.sheetHead}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
            returnKeyType="search"
            placeholder="Find a line"
            placeholderTextColor={theme.inkMute}
            accessibilityLabel="Find a line to link to"
            style={[s.field, { color: theme.ink, backgroundColor: theme.paperRaised, borderColor: theme.rule }]}
          />
          <Pressable onPress={onClose} style={s.closeBtn} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={[s.link, { color: theme.inkSoft }]}>Close</Text>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24, gap: 8 }}>
          {picked && <Text style={[s.small, { color: theme.inkMute }]} numberOfLines={2}>“{diaryGist(picked.words, 120)}”</Text>}
          <PickList hits={hits} onPick={(h) => onPick(h.id)} empty={query.trim() === '' ? 'Type a few words of the line.' : 'No line has those words.'} theme={theme} />
        </ScrollView>
      </View>
    </Modal>
  )
}

// The card of a line a paragraph names, in its stream.
function LineCard({ all, id, onOpen, onUnlink, theme }: { all: Rows; id: string; onOpen: (id: string) => void; onUnlink?: () => void; theme: Theme }) {
  const hit = useMemo(() => lineHit(all, id), [all, id])
  if (!hit) return <View style={[s.card, { borderColor: theme.rule }]}><Text style={[s.small, s.italic, { color: theme.inkMute }]}>A line that is not on this device.</Text></View>
  return (
    <View style={[s.card, s.cardRow, { borderColor: theme.rule, backgroundColor: theme.paperRaised }]}>
      <Pressable style={s.grow} accessibilityRole="button" accessibilityHint="Goes to this line" onPress={() => onOpen(id)}>
        <HitFace hit={hit} theme={theme} />
      </Pressable>
      {onUnlink && (
        <Pressable onPress={onUnlink} hitSlop={10} accessibilityRole="button" accessibilityLabel="Take the link off" accessibilityHint="The line stays" style={s.off}>
          <Text style={[s.offText, { color: theme.inkMute }]}>×</Text>
        </Pressable>
      )}
    </View>
  )
}

// A comment. A long one is folded until it is asked for.
function Note({ note, editing, onEdit, onSave, theme }: { note: DiaryRow; editing: boolean; onEdit: () => void; onSave: (text: string) => void; theme: Theme }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(note.text)
  useEffect(() => { if (!editing) setText(note.text) }, [note.text, editing])
  if (editing) {
    return (
      <View style={[s.note, { borderLeftColor: theme.accent }]}>
        <TextInput
          autoFocus
          multiline
          scrollEnabled={false}
          value={ANDROID ? undefined : text}
          onChangeText={setText}
          onBlur={() => onSave(text)}
          placeholder="A comment on this paragraph"
          placeholderTextColor={theme.inkMute}
          accessibilityLabel="Comment"
          style={[s.noteText, s.input, { color: theme.ink }]}
        >
          {ANDROID ? <Text style={s.noteLine}>{text}</Text> : null}
        </TextInput>
        <Text style={[s.small, s.italic, { color: theme.inkMute }]}>Tap outside it to keep it. An empty comment is removed.</Text>
      </View>
    )
  }
  const long = noteLong(note.text)
  return (
    <View style={[s.note, { borderLeftColor: theme.rule }]}>
      <Text style={[s.noteText, { color: theme.inkSoft }]}>{long && !open ? noteFolded(note.text) : note.text}</Text>
      <View style={s.tools}>
        <Text style={[s.small, { color: theme.inkMute }]}>{dayDate(dayOf(new Date(note.at)))}, {clock(note.at)}</Text>
        {long && <Tool label={open ? 'Show less' : 'Show all'} onPress={() => setOpen(!open)} theme={theme} />}
        <Tool label="Edit" onPress={onEdit} theme={theme} />
      </View>
    </View>
  )
}

// One of the small text buttons under a paragraph.
function Tool({ label, said, onPress, theme, strong = false }: { label: string; said?: string; onPress: () => void; theme: Theme; strong?: boolean }) {
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }} accessibilityRole="button" accessibilityLabel={said ?? label}>
      <Text style={[s.small, s.under, { color: strong ? theme.link : theme.inkSoft }]}>{label}</Text>
    </Pressable>
  )
}

function DiaryPage({ stores, onLine, onSaid, theme }: { stores: HoursStores; onLine: (id: string) => void; onSaid: (text: string) => void; theme: Theme }) {
  const store = stores.diary
  const rows = useStore(store, (st: DiaryState) => st.rows)
  const draft = useStore(store, (st: DiaryState) => st.draft)
  const justLocked = useStore(store, (st: DiaryState) => st.justLocked)
  const all = usePad((st) => st.all)
  const start = useStore(stores.day, (st) => st.start)
  const act = store.getState()

  const paras = useMemo(() => diaryParas(rows, draft.reopened), [rows, draft.reopened])
  const groups = useMemo(() => diaryGroups(paras), [paras])
  const notes = useMemo(() => diaryNotes(rows), [rows])
  const logs = useMemo(() => diaryLogs(rows), [rows])
  const goal = useStore(store, (st: DiaryState) => st.goal)
  const today = dayNow().day
  const totals = useMemo(() => diaryTotals(paras, (at) => dayOf(new Date(at), start)), [paras, start])
  // The streams that are open: a paragraph's lines, changes and comments are shut until
  // they are asked for, so what is said about a paragraph adds nothing to the writing.
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())
  const show = (id: string, on: boolean) => setShown((was) => { const next = new Set(was); if (on) next.add(id); else next.delete(id); return next })
  const answers = useMemo(() => diaryAnswers(paras), [paras])
  const byId = useMemo(() => new Map(paras.map((p) => [p.id, p])), [paras])
  const running = useMemo(() => runningTitle(paras), [paras])

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null)
  const box = useRef<ComponentRef<typeof TextInput>>(null)
  const ys = useRef(new Map<string, number>())
  // The page follows the box while it is written in, until a finger scrolls it away.
  const stick = useRef(true)
  const [range, setRange] = useState<[number, number]>([0, 0])
  // Where the caret is put after an "@" was picked: for one render, then the input's own.
  const [caretTo, setCaretTo] = useState<number | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  // Words being tapped in a locked paragraph: its id, the first word and the last.
  const [tapping, setTapping] = useState<{ id: string; a: DiaryWord | null; b: DiaryWord | null } | null>(null)
  const [linking, setLinking] = useState<Picked | null>(null)
  const [flash, setFlash] = useState<string | null>(null)

  const mention = atMention(draft.text, range[1])
  const asked = mention ? mention.query : null
  const mentionHits = useMemo(() => (asked === null ? [] : linesFor(all, asked)), [all, asked])

  const toBox = () => {
    stick.current = true
    box.current?.focus()
    scroller.current?.scrollToEnd({ animated: true })
  }
  const go = (id: string) => {
    const y = ys.current.get(id)
    if (y === undefined) return
    stick.current = false
    scroller.current?.scrollTo({ y: Math.max(0, y - 80), animated: true })
    setFlash(id)
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600)
  }

  // A paragraph left in the box is closed by itself: asked as the screen opens, then now and then.
  useEffect(() => {
    const settle = () => { store.getState().settle(true) }
    settle()
    const timer = setInterval(settle, 20_000)
    return () => clearInterval(timer)
  }, [store])
  // Return locks the paragraph, but in a list it is the next item (numbers counted on), in an
  // empty item under another one level out, and in an empty first-level item the list's end.
  const lock = () => {
    stick.current = true
    const [from, to] = range
    if (from <= draft.text.length && docInList(draft, from)) {
      const next = docEnter({ text: draft.text, styles: {} }, from, to)
      if (next.lock.length === 0 && next.doc.text !== draft.text) { act.write(next.doc.text); setCaretTo(next.at); return }
      const line = docLines(draft.text).find((l) => l.from <= from && from <= l.to)
      if (line && !draft.text.slice(line.start, line.to).trim()) act.write(draft.text.slice(0, Math.max(0, line.from - 1)) + draft.text.slice(line.to))
    }
    act.lock(true)
  }
  const back = () => {
    if (act.reopen()) return true
    if (draft.about !== null) { act.replyTo(null); return true }
    return false
  }

  const pickMention = (h: SearchHit) => {
    if (!mention) return
    setCaretTo(act.mention(mention, h.parts.map((p) => p.text).join(''), h.id))
  }

  // Link the words that were picked, in a locked paragraph or in the box, to a line.
  const linkTo = (p: Picked, line: string) => {
    if (p.id === null) act.refDraft(p.from, p.to, line)
    else act.link(p.id, p.from, p.to, line)
    setLinking(null)
    setTapping(null)
  }
  const newItem = (p: Picked) => {
    const id = cmdDiaryItem(p.words)
    if (!id) return
    linkTo(p, id)
    onSaid('Added to the Inbox, and linked.')
  }

  // A paragraph's title: words start one, and the menu has the two ways to have none.
  const titleMenu = (p: DiaryRow, group: DiaryGroup) => {
    const ask = () => askText('Title', 'For this paragraph and the ones after it.', p.title ?? '', (text) => act.title(p.id, text))
    const under = group.title !== null && group.head !== p.id
    if (!p.title && !under && p.title !== '') return ask()
    menu('Title', undefined, [
      { text: p.title ? 'Change the title…' : 'A title from here…', onPress: ask },
      ...(under && p.title !== '' ? [{ text: 'No title from here', onPress: () => act.title(p.id, '') }] : []),
      ...(p.title !== null ? [{ text: p.title ? 'Take the title off' : 'Go on under the title before', onPress: () => act.title(p.id, null) }] : []),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }
  // What can be done with a locked paragraph, from a tap on its words.
  const paraMenu = (p: DiaryRow, group: DiaryGroup, notes: number, replies: readonly DiaryRow[], beside: number, open: boolean) => {
    menu(`${dayDate(dayOf(new Date(p.at), start))}, ${clock(p.at)}`, diaryGist(p.text, 80), [
      { text: 'Reply', onPress: () => { act.replyTo(p.id); toBox() } },
      { text: notes ? `Comment (${notes} so far)` : 'Comment', onPress: () => { stick.current = false; show(p.id, true); setEditing(act.addNote(p.id)) } },
      { text: 'Title…', onPress: () => titleMenu(p, group) },
      { text: 'Link words to a line', onPress: () => setTapping({ id: p.id, a: null, b: null }) },
      ...(beside > 0 ? [{ text: open ? 'Hide what is said about it' : 'Show what is said about it', onPress: () => show(p.id, !open) }] : []),
      ...replies.map((r, i) => ({ text: replies.length === 1 ? 'Go to its reply' : `Go to reply ${i + 1}`, onPress: () => go(r.id) })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }
  const draftTitle = () => askText('Title', 'For the paragraph being written and the ones after it.', draft.title ?? '', (text) => act.titleDraft(text))

  const draftSel: Picked | null = range[1] > range[0] && draft.text.slice(range[0], range[1]).trim() !== '' ? { id: null, from: range[0], to: range[1], words: draft.text.slice(range[0], range[1]) } : null
  const draftLines = useMemo(() => [...new Set(refLinks(draft.text, draft.refs).map((l) => l.line))], [draft.text, draft.refs])
  const replyTo = draft.about === null ? undefined : byId.get(draft.about)

  const para = (p: DiaryRow, prev: DiaryRow | undefined, group: DiaryGroup) => {
    const day = dayOf(new Date(p.at), start)
    const newDay = !prev || dayOf(new Date(prev.at), start) !== day
    const to = p.about === null ? undefined : byId.get(p.about)
    const said = notes.get(p.id) ?? []
    const replies = answers.get(p.id) ?? []
    const lines = paraLines(p)
    const done = paraLogs(p, logs)
    const beside = lines.length + said.length + done.length
    const open = shown.has(p.id)
    const tap = tapping?.id === p.id ? tapping : null
    const span = tap?.a ? wordSpan(tap.a, tap.b ?? tap.a) : null
    const picked: Picked | null = span ? { id: p.id, from: span.from, to: span.to, words: p.text.slice(span.from, span.to) } : null
    return (
      <View key={p.id} onLayout={(e) => void ys.current.set(p.id, e.nativeEvent.layout.y)} style={[s.para, flash === p.id && { borderLeftColor: theme.accent }]} accessibilityLabel={`Paragraph, ${clock(p.at)}`}>
        {newDay && <Text style={[s.day, { color: theme.inkMute, borderBottomColor: theme.rule }]}>{dayDate(day).toUpperCase()}  ·  {count(totals.get(day) ?? 0)}</Text>}
        {p.about !== null && (
          <Pressable disabled={!to} onPress={() => to && go(to.id)} accessibilityRole="button" accessibilityLabel={to ? `In reply to: ${diaryGist(to.text, 70)}` : 'In reply to a paragraph that is not here'}>
            <Text numberOfLines={1} style={[s.small, s.italic, { color: theme.inkMute }]}>↩ {to ? diaryGist(to.text, 70) : 'A paragraph that is not here'}</Text>
          </Pressable>
        )}
        {tap ? (
          // Words to tap: the first, then the last. The stretch between them is what is linked.
          <Text style={[s.text, { color: theme.inkSoft }]}>
            {paraWords(p.text).map((w) => {
              if (!w.word) return w.text
              const on = span !== null && w.from >= span.from && w.to <= span.to
              return (
                <Text
                  key={w.from}
                  onPress={() => setTapping(!tap.a || tap.b ? { id: p.id, a: w, b: null } : { id: p.id, a: tap.a, b: w })}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={on ? { backgroundColor: theme.accentSoft, color: theme.ink, textDecorationLine: 'underline' } : undefined}
                >
                  {w.text}
                </Text>
              )
            })}
          </Text>
        ) : (
          // Locked words are quiet on purpose: what is being written is what is to be read.
          <Pressable onPress={() => paraMenu(p, group, said.length, replies, beside, open)} accessibilityRole="button" accessibilityHint="Opens what can be done with this paragraph">
            {paraRuns(p).map((ln) => (
              <View key={ln.from} style={[s.line, ln.depth > 0 && { marginLeft: ln.depth * 20 }]}>
                {ln.kind === 'bullet' && <Text style={[s.text, s.sign, { color: theme.inkMute }]}>{bulletOf(ln.depth)}</Text>}
                {ln.kind === 'number' && <Text style={[s.text, s.sign, { color: theme.inkMute }]}>{ln.n}.</Text>}
                <Text style={[s.text, s.grow, { color: theme.inkMute }, ln.kind === 'heading' && { fontWeight: '700' }]}>
                  {ln.runs.map((run) => {
                    if (run.line === null) return <Text key={run.from} style={runStyle(run.styles, theme)}>{run.text}</Text>
                    const line = all[run.line]
                    return (
                      <Text key={run.from} accessibilityRole="link" onPress={() => onLine(run.line!)} style={[runStyle(run.styles, theme), { color: theme.inkSoft, textDecorationLine: line?.done ? 'underline line-through' : 'underline' }, !line && s.italic]}>
                        {run.text}
                      </Text>
                    )
                  })}
                </Text>
              </View>
            ))}
          </Pressable>
        )}
        {tap ? (
          <View style={s.tools}>
            {picked ? (
              <>
                <Tool label="Link to a line…" onPress={() => setLinking(picked)} theme={theme} strong />
                <Tool label="Make it an item" onPress={() => newItem(picked)} theme={theme} strong />
              </>
            ) : (
              <Text style={[s.small, s.italic, { color: theme.inkMute }]}>Tap the first word, then the last.</Text>
            )}
            <Tool label="Cancel" onPress={() => setTapping(null)} theme={theme} />
          </View>
        ) : (
          // No buttons under a paragraph (Kevin, 2026-12-29: they made it "look more like a
          // feed than a diary"): a tap on its words opens its menu, and all that is under it
          // is one quiet line when something was said about it or in answer to it.
          (beside > 0 || replies.length > 0) ? (
            <Pressable onPress={() => (beside > 0 ? show(p.id, !open) : go(replies[0]!.id))} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="button" accessibilityLabel={beside > 0 ? (open ? 'Hide what is said about this paragraph' : `Show ${streamSays(lines.length, said.length, done.length)}`) : 'Go to the reply'}>
              <Text style={[s.small, s.italic, { color: theme.inkMute }]}>{[beside > 0 && streamSays(lines.length, said.length, done.length), replies.length > 0 && (replies.length === 1 ? '1 reply' : `${replies.length} replies`)].filter(Boolean).join(' · ')}{beside > 0 ? (open ? '  ▴' : '  ▾') : ''}</Text>
            </Pressable>
          ) : null
        )}
        {beside > 0 && open && (
          <View style={s.stream} accessibilityLabel="Lines and comments">
            {lines.map((id) => (
              <LineCard key={id} all={all} id={id} onOpen={onLine} onUnlink={() => { for (const l of p.links) if (l.line === id) store.getState().unlink(p.id, l.from) }} theme={theme} />
            ))}
            {done.map((l) => (
              <Text key={l.id} style={[s.small, { color: theme.inkMute }]}>
                → <Text style={{ color: theme.inkSoft }}>{logSays(l)}</Text>{lines.length > 1 && all[l.line] ? `  ${diaryGist(all[l.line]!.text, 28)}` : ''}  {dayOf(new Date(l.at), start) === day ? clock(l.at) : `${shortDay(dayOf(new Date(l.at), start))}, ${clock(l.at)}`}
              </Text>
            ))}
            {said.map((n) => (
              <Note key={n.id} note={n} editing={editing === n.id} onEdit={() => { stick.current = false; setEditing(n.id) }} onSave={(text) => { act.setNote(n.id, text); setEditing((e) => (e === n.id ? null : e)) }} theme={theme} />
            ))}
          </View>
        )}
      </View>
    )
  }

  return (
    <>
      {/* The month, as the web's head has it: a square a day, filled as far as the day got
          toward the goal, a frame for a day that reached it and a bar under today. */}
      <View style={s.month}>
        <Pressable onPress={() => askText('Words a day', 'How many words a day you are after.', String(goal), (t) => { const n = Math.round(Number(t)); if (n > 0) act.setGoal(n) })} accessibilityRole="button" accessibilityLabel={`${count((totals.get(today) ?? 0) + docWords(draft.text))} today, of ${goal}. Change the goal`}>
          <Text style={[s.small, { color: theme.inkMute }]}>{count((totals.get(today) ?? 0) + docWords(draft.text))} today of <Text style={{ textDecorationLine: 'underline' }}>{goal.toLocaleString()}</Text></Text>
        </Pressable>
        <View style={s.days} accessibilityLabel={new Date(`${today}T12:00:00`).toLocaleDateString([], { month: 'long', year: 'numeric' })}>
          {monthDays(today).map((d) => {
            const n = (totals.get(d) ?? 0) + (d === today ? docWords(draft.text) : 0)
            const first = paras.find((p) => dayOf(new Date(p.at), start) === d)
            return (
              <Pressable key={d} style={s.sqHit} disabled={!first} onPress={() => first && go(first.id)} accessibilityLabel={`${shortDay(d)}: ${n === 0 ? 'nothing written' : count(n)}${n >= goal ? ', the goal' : ''}${d === today ? ', today' : ''}`}>
                <View style={[s.sq, { backgroundColor: d > today ? 'transparent' : theme.rule, borderColor: n >= goal ? theme.ink : d > today ? theme.rule : 'transparent' }]}>
                  <View style={{ height: `${Math.min(100, Math.round((n / goal) * 100))}%`, backgroundColor: n >= goal ? theme.accent : theme.inkSoft }} />
                </View>
                <View style={[s.sqToday, d === today && { backgroundColor: theme.ink }]} />
              </Pressable>
            )
          })}
        </View>
      </View>
      <ScrollView
        ref={scroller}
        style={s.root}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => { stick.current = false }}
        onContentSizeChange={() => { if (stick.current) scroller.current?.scrollToEnd({ animated: false }) }}
        onLayout={() => { if (stick.current) scroller.current?.scrollToEnd({ animated: false }) }}
      >
        {paras.length === 0 && draft.text === '' && (
          <Text style={[s.hint, { color: theme.inkMute }]}>Write what is on your mind. Return locks a paragraph: after that it can be answered and commented on, not changed, so the next thing to do is always to write on.</Text>
        )}
        {groups.map((g, gi) => {
          const span = groupSpan(g)
          const flat = groups.slice(0, gi).flatMap((x) => x.paras)
          return (
            <View key={g.paras[0]!.id} style={g.title !== null ? [s.group, { borderLeftColor: theme.rule }] : undefined} accessibilityLabel={g.title ?? undefined}>
              {g.title !== null && (
                <View style={s.titleRow}>
                  <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]}>{g.title}</Text>
                  <Text style={[s.small, { color: theme.inkMute }]}>{clock(span.from) === clock(span.to) ? clock(span.from) : `${clock(span.from)} to ${clock(span.to)}`}</Text>
                </View>
              )}
              {g.paras.map((p, i) => para(p, i > 0 ? g.paras[i - 1] : flat[flat.length - 1], g))}
            </View>
          )
        })}

        <View style={draft.title || (running && draft.title === null) ? [s.group, { borderLeftColor: theme.accent }] : undefined}>
          {draft.title ? (
            <View style={s.titleRow}>
              <Text accessibilityRole="header" onPress={draftTitle} style={[s.title, { color: theme.ink }]}>{draft.title}</Text>
              <Tool label="Take it off" onPress={() => act.titleDraft(null)} theme={theme} />
            </View>
          ) : null}
          <View style={s.para}>
            {draft.about !== null && (
              <View style={s.tools}>
                <Text numberOfLines={1} style={[s.small, s.italic, s.grow, { color: theme.inkMute }]}>↩ {replyTo ? diaryGist(replyTo.text, 70) : 'A paragraph that is not here'}</Text>
                <Tool label="×" said="Not a reply" onPress={() => act.replyTo(null)} theme={theme} />
              </View>
            )}
            <TextInput
              ref={box}
              autoFocus
              multiline
              scrollEnabled={false}
              autoCorrect
              // Return locks the paragraph, as Enter does on the web, or goes on with a list; a
              // new line in it is the button under the box. A bullet's sign is shown as its mark.
              submitBehavior="submit"
              onSubmitEditing={lock}
              value={ANDROID ? undefined : docDrawn(draft.text)}
              selection={caretTo === null ? undefined : { start: caretTo, end: caretTo }}
              onChangeText={(text) => { stick.current = true; act.write(docUndrawn(text)) }}
              onSelectionChange={(e) => { setRange([e.nativeEvent.selection.start, e.nativeEvent.selection.end]); if (caretTo !== null) setCaretTo(null) }}
              onKeyPress={(e) => { if (e.nativeEvent.key === 'Backspace' && draft.text === '') back() }}
              onFocus={() => { stick.current = true; setTimeout(() => { if (stick.current) scroller.current?.scrollToEnd({ animated: true }) }, 250) }}
              placeholder={paras.length === 0 ? 'Write…' : 'Go on…'}
              placeholderTextColor={theme.inkMute}
              accessibilityLabel="Write"
              accessibilityHint="Return locks the paragraph. @ names a line."
              style={[s.text, s.input, { color: theme.ink }]}
            >
              {ANDROID ? <Text style={s.textLine}>{docDrawn(draft.text)}</Text> : null}
            </TextInput>
            {mention && (
              <View style={s.stream}>
                <PickList hits={mentionHits} onPick={pickMention} empty={mention.query.trim() === '' ? 'Type a few words of a line to name it here.' : 'No line has those words.'} theme={theme} />
              </View>
            )}
            <View style={s.tools}>
              {draft.text !== '' && <Tool label="New line" said="A new line in this paragraph" onPress={() => { act.write(`${draft.text.slice(0, range[1])}\n${draft.text.slice(range[1])}`); setCaretTo(range[1] + 1) }} theme={theme} />}
              {draft.text === '' && justLocked !== null && draft.reopened === null && <Tool label="Take the last one back" onPress={() => void act.reopen()} theme={theme} />}
              {draftSel && (
                <>
                  <Tool label="Link to a line…" onPress={() => setLinking(draftSel)} theme={theme} strong />
                  <Tool label="Make it an item" onPress={() => newItem(draftSel)} theme={theme} strong />
                </>
              )}
              {!draft.title && <Tool label="Title" onPress={draftTitle} theme={theme} />}
              {running && draft.title === null && <Tool label="Close title" said={`Close the title ${running.title}`} onPress={() => act.titleDraft('')} theme={theme} />}
              {draft.title === '' && <Tool label="Keep the title" onPress={() => act.titleDraft(null)} theme={theme} />}
            </View>
            {draft.text === '' && paras.length > 0 && <Text style={[s.small, s.italic, { color: theme.inkMute }]}>Return locks it. @ names a line.</Text>}
            {draftLines.length > 0 && (
              <View style={s.stream} accessibilityLabel="Lines named so far">
                {draftLines.map((id) => <LineCard key={id} all={all} id={id} onOpen={onLine} theme={theme} />)}
              </View>
            )}
          </View>
        </View>
      </ScrollView>
      <LinkSheet picked={linking} all={all} onPick={(line) => linking && linkTo(linking, line)} onClose={() => setLinking(null)} theme={theme} />
    </>
  )
}

// The rows are the hours' (one local store, one sync): the screen waits for them to open.
// `onLine` goes to a line a paragraph names; `onSaid` says a short thing where the app says
// such things.
export function DiaryView({ theme, onClose, onLine, onSaid }: { theme: Theme; onClose: () => void; onLine: (id: string) => void; onSaid: (text: string) => void }) {
  const [stores, setStores] = useState<HoursStores | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let on = true
    openHours().then((st) => { if (on) setStores(st) }, () => { if (on) setFailed(true) })
    return () => { on = false }
  }, [])
  return (
    <View style={s.root}>
      <View style={s.head}>
        <Text accessibilityRole="header" style={[s.headTitle, { color: theme.ink }]}>Diary</Text>
        <Pressable onPress={onClose} style={s.back} hitSlop={{ top: 8, bottom: 8, left: 16, right: 8 }} accessibilityRole="button" accessibilityLabel="Close the diary">
          <Text style={[s.link, s.under, { color: theme.link }]}>Close</Text>
        </Pressable>
      </View>
      {failed ? (
        <Text style={[s.hint, s.pad, { color: theme.inkMute }]}>The diary could not be opened on this device.</Text>
      ) : !stores ? (
        <Text style={[s.hint, s.pad, { color: theme.inkMute }]}>Opening your diary…</Text>
      ) : (
        <DiaryPage stores={stores} onLine={onLine} onSaid={onSaid} theme={theme} />
      )}
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1 },
  grow: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingLeft: GUTTER + 8, paddingRight: 16, paddingTop: 2 },
  headTitle: { fontFamily: serif, fontStyle: 'italic', fontSize: 19 },
  back: { minHeight: 32, justifyContent: 'center' },
  link: { fontFamily: serif, fontSize: 15 },
  under: { textDecorationLine: 'underline' },
  italic: { fontStyle: 'italic' },
  pad: { paddingHorizontal: 20 },
  // Room under the box, so it is never against the keyboard or the nav.
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 120 },
  hint: { fontFamily: serif, fontStyle: 'italic', fontSize: 15, lineHeight: 21, marginTop: 12, marginBottom: 8 },
  day: { fontFamily: serif, fontSize: 12, letterSpacing: 0.8, marginTop: 14, marginBottom: 6, paddingBottom: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  // A title's paragraphs share a rule down their left: the group is one piece.
  group: { borderLeftWidth: 2, paddingLeft: 10, marginLeft: -12, marginTop: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 2 },
  title: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, fontWeight: '700', flexShrink: 1 },
  // The rule a paragraph flashes when it is gone to: there, clear, at all times.
  para: { paddingVertical: 6, gap: 4, borderLeftWidth: 2, borderLeftColor: 'transparent', paddingLeft: 6, marginLeft: -8 },
  text: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  line: { flexDirection: 'row', minHeight: LINE },
  sign: { width: 20, textAlign: 'center' },
  month: { paddingLeft: GUTTER + 8, paddingRight: 16, paddingBottom: 4, gap: 4 },
  days: { flexDirection: 'row', gap: 2 },
  sqHit: { flex: 1, paddingVertical: 4 },
  sq: { height: 10, borderRadius: 2, borderWidth: StyleSheet.hairlineWidth, justifyContent: 'flex-end', overflow: 'hidden' },
  sqToday: { height: 2, marginTop: 2 },
  textLine: { lineHeight: LINE },
  input: { padding: 0, margin: 0, textAlignVertical: 'top', minHeight: LINE },
  tools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 6, minHeight: 22 },
  small: { fontFamily: serif, fontSize: 13, lineHeight: 18 },
  stream: { gap: 6, marginTop: 4, marginLeft: 10 },
  card: { borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 2 },
  cardRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  off: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  offText: { fontFamily: serif, fontSize: 18, lineHeight: 22 },
  note: { borderLeftWidth: 2, paddingLeft: 10, gap: 2 },
  noteText: { fontFamily: serif, fontSize: 15, lineHeight: 21 },
  noteLine: { lineHeight: 21 },
  sheet: { flex: 1, paddingTop: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  field: { flex: 1, minHeight: 44, paddingHorizontal: 12, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth, fontFamily: serif, fontSize: 17 },
  closeBtn: { minHeight: 44, justifyContent: 'center' },
})
