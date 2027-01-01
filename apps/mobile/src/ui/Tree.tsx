// The full tree (Kevin, 2027-01-01), a screen of its own behind a row of Settings, as the
// web's `panels/Tree.tsx`: the Inbox and every pad as the top-level lines of one outline,
// each with everything under it. It shows and goes, and writes nothing: a tap on a line
// opens it where it lives, a tap on a pad or the Inbox opens that, and the mark before one
// folds what is under it here. The list is the state package's `treeLines`.
import { memo, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { marked } from './Row'
import { FULL_TREE, TREE_INBOX, slotWords, treeLines, usePad, type TreeLine } from '@hissypad/state'
import type { PadId } from '@hissypad/core'
import { useLook } from '@hissypad/state/hours'
import { CategoryBadge } from '@hissypad/ui'
import { GUTTER, INDENT, LINE, SIZE, serif, type Theme } from '../theme'

const Line = memo(function Line({ line, folded, theme, onFold, onOpen }: { line: TreeLine; folded: boolean; theme: Theme; onFold: (id: string) => void; onOpen: (line: TreeLine) => void }) {
  const row = line.row
  const category = useLook(row ? row.id : null)
  const name = line.text.trim() || 'Empty line'
  return (
    <View style={[s.row, { paddingLeft: line.depth * INDENT }, line.top && s.top]}>
      {line.kids > 0 ? (
        <Pressable onPress={() => onFold(line.id)} hitSlop={{ left: 8, right: 4 }} style={s.fold} accessibilityRole="button" accessibilityLabel={folded ? `Show what is under ${name}` : `Fold ${name}`} accessibilityState={{ expanded: !folded }}>
          <Text style={[s.foldText, { color: theme.inkMute }]}>{folded ? '▸' : '▾'}</Text>
        </Pressable>
      ) : (
        <View style={s.fold}><Text style={[s.foldText, { color: theme.inkMute }]}>·</Text></View>
      )}
      <Pressable onPress={() => onOpen(line)} style={({ pressed }) => [s.open, pressed && { backgroundColor: theme.accentSoft }]} accessibilityRole="button" accessibilityLabel={name} accessibilityHint={line.top ? 'Opens it' : 'Opens this line where it is'}>
        {category && <CategoryBadge category={category} size={18} />}
        <Text style={[s.text, { color: row?.done ? theme.inkMute : theme.ink }, line.top && s.topText, row?.done && s.done]}>
          {line.top || line.text.trim() === '' ? name : marked(line.text, theme)}
          {line.sub && <Text style={[s.chip, { color: theme.inkMute }]}>{'\u2002'}pad</Text>}
          {row?.slot && !line.top && <Text style={[s.chip, { color: theme.inkMute }]}>{'\u2002'}{slotWords(row.slot)}</Text>}
          {folded && line.kids > 0 && <Text style={[s.chip, { color: theme.inkMute }]}>{'\u2002'}{line.kids}</Text>}
        </Text>
      </Pressable>
    </View>
  )
})

// `onLine` opens a line where it lives, `onPad` a pad (null the Inbox), `onClose` goes back.
export function TreeView({ onLine, onPad, onClose, theme, bottom }: { onLine: (id: string) => void; onPad: (pad: PadId) => void; onClose: () => void; theme: Theme; bottom: number }) {
  const all = usePad((st) => st.all)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  const lines = useMemo(() => treeLines(all, folded), [all, folded])
  const tops = useMemo(() => lines.filter((l) => l.top).map((l) => l.id), [lines])
  const fold = (id: string) => setFolded((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const open = (line: TreeLine) => (line.id === TREE_INBOX ? onPad(null) : line.top ? onPad(line.id) : onLine(line.id))
  const allFolded = tops.every((id) => folded.has(id))
  return (
    <View style={[s.root, { backgroundColor: theme.paper }]}>
      <View style={s.head}>
        <Text style={[s.title, { color: theme.ink }]} accessibilityRole="header">{FULL_TREE}</Text>
        <Pressable onPress={() => setFolded(allFolded ? new Set() : new Set(tops))} style={s.back} accessibilityRole="button">
          <Text style={[s.backText, { color: theme.link }]}>{allFolded ? 'Open all' : 'Fold all'}</Text>
        </Pressable>
        <Pressable onPress={onClose} style={s.back} accessibilityRole="button">
          <Text style={[s.backText, { color: theme.link }]}>Back</Text>
        </Pressable>
      </View>
      <ScrollView style={s.root} contentContainerStyle={[s.content, { paddingBottom: 96 + bottom }]}>
        {lines.map((l) => <Line key={l.id} line={l} folded={folded.has(l.id)} theme={theme} onFold={fold} onOpen={open} />)}
        <Text style={[s.note, { color: theme.inkMute }]}>The Inbox and every pad, with everything under them. Tap a line to open it where it is. Nothing is changed from here.</Text>
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 16, paddingLeft: GUTTER + 8, paddingRight: 16, paddingTop: 2 },
  title: { flex: 1, fontFamily: serif, fontStyle: 'italic', fontSize: 19 },
  back: { minHeight: 32, justifyContent: 'center' },
  backText: { fontFamily: serif, fontSize: 15, textDecorationLine: 'underline' },
  content: { paddingHorizontal: 8, paddingTop: 6 },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: 8 },
  top: { marginTop: 12 },
  fold: { width: GUTTER, minHeight: LINE, alignItems: 'center', justifyContent: 'center' },
  foldText: { fontFamily: serif, fontSize: 14 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 6, borderRadius: 4 },
  text: { flex: 1, fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  topText: { fontStyle: 'italic' },
  done: { textDecorationLine: 'line-through' },
  chip: { fontFamily: serif, fontSize: 13 },
  note: { fontFamily: serif, fontStyle: 'italic', fontSize: 14, lineHeight: 20, marginTop: 18, paddingHorizontal: GUTTER },
})
