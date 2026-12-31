// The Pads mode's two screens (Kevin, 2026-12-10; a row of chips under the title until then):
// the list of pads, the whole screen (`PadList`: the Inbox first, each pad with its sub-pads
// under it, the hidden pads' entry, the Archive and a new pad, as the web's sidebar has them),
// and a pad's first row (`PadHead`: the way back to the list, the pad's name, then Search
// and Sort). The Inbox stays put: no rename, move, fold or delete. Any other pad's menu
// (rename, move, icon and color, count, hide, fold into another pad, archive) is behind a
// press and hold on it in the list, or a tap on its name over the pad. Names are asked for
// with askText (Menu.tsx): the system's prompt on iOS, our own on Android.
import { useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { askText, menu } from './Menu'
import { ALL_ITEMS, subScreen, archiveShown, cmdSortBegin, everythingShown, openArchive, openEverything, cmdDeletePad, cmdMovePad, cmdNewPad, cmdPadToLine, cmdRenamePad, cmdSetLook, cmdSetPadCount, cmdSetPadHidden, cmdSetPadType, padMoves, padSections, hiddenPadCount, setHiddenPadsShown, useHiddenPads, isPadItemOpen, openPad, openPadItem, openSubPad, padKey, tabList, padTopLines, placeList, usePad, type PadItem } from '@hissypad/state'
import { categoryPrefix, useLineCategory } from '@hissypad/state/hours'
import { CategoryBadge, SortMark } from '@hissypad/ui'
import { COLORS } from '@hissypad/core/hours'
import { PAD_TYPES, PAD_TYPE_NAME, padTypeOf } from '@hissypad/core'
import { serif, type Theme } from '../theme'
import { AllItemsIcon, AllPadsIcon, Brand, PlusIcon } from './TopIcons'
import { LineIcon } from './LineIcons'
import { Account } from './Account'

function ask(title: string, message: string | undefined, initial: string, onName: (name: string) => void) {
  askText(title, message, initial, onName)
}

// A new pad is asked its type first (Kevin, 2026-12-27: a Project, a List or a Habit, which
// the list is grouped by), then its name.
const newPad = () =>
  menu('New pad', 'The list of pads is grouped by type.', [
    ...PAD_TYPES.map((t) => ({ text: PAD_TYPE_NAME[t], onPress: () => ask(`New ${PAD_TYPE_NAME[t].toLowerCase()}`, 'A name for it', '', (n) => cmdNewPad(n, t)) })),
    { text: 'Cancel', style: 'cancel' as const },
  ])

// The pads of the list, which of them is open, and a pad's menu.
function usePads() {
  const all = usePad((s) => s.all)
  const padId = usePad((s) => s.padId)
  const dayId = usePad((s) => s.dayId)
  // The Archive stands where the pad does: no pad is the open one then.
  const inArchive = usePad(archiveShown)
  const later = usePad((s) => s.later)
  // All Items stands there too.
  const inEverything = usePad(everythingShown)
  const isOpen = (p: PadItem) => !inArchive && !inEverything && isPadItemOpen(p, { padId, dayId, later })
  // A hidden pad is left out until the list's "Hidden pads" shows them, or while it is open.
  const hiddenShown = useHiddenPads((h) => h.shown)
  const pads = useMemo(() => tabList(all, hiddenShown, padId), [all, dayId, hiddenShown, padId])

  // A pad's or a sub-pad's look: the icon is typed (one emoji, or a short code), the color is
  // picked by name. Each can be taken away.
  function look(id: string, name: string) {
    const r = usePad.getState().all[id]
    const colorName = COLORS.find((c) => c.key === r?.color)?.label
    menu(`Icon and color of “${name}”`, 'Its lines are drawn with them in an hour or a day.', [
      { text: r?.icon ? `Icon: ${r.icon}  Change…` : 'Icon…', onPress: () => ask('Icon', 'One emoji, or up to three letters.', r?.icon ?? '', (t) => cmdSetLook(id, { icon: t })) },
      ...(r?.icon ? [{ text: 'No icon', onPress: () => cmdSetLook(id, { icon: null }) }] : []),
      {
        text: colorName ? `Color: ${colorName}  Change…` : 'Color…',
        onPress: () => menu(`Color of “${name}”`, undefined, [
          { text: r?.color ? 'No color' : 'No color ✓', onPress: () => cmdSetLook(id, { color: null }) },
          ...COLORS.map((c) => ({ text: `${c.label}${r?.color === c.key ? ' ✓' : ''}`, onPress: () => cmdSetLook(id, { color: c.key }) })),
          { text: 'Cancel', style: 'cancel' as const },
        ]),
      },
      { text: 'Cancel', style: 'cancel' as const },
    ])
  }

  function manage(id: string, name: string) {
    const lines = padTopLines(all, id)
    const i = pads.findIndex((p) => p.id === id)
    // A pad moves among the pads of its type: the list is grouped by it.
    const can = padMoves(pads, id)
    const type = padTypeOf(all[id])
    menu(name, undefined, [
      ...(can.up ? [{ text: '↑ Move up', onPress: () => void cmdMovePad(id, -1) }] : []),
      ...(can.down ? [{ text: 'Move down ↓', onPress: () => void cmdMovePad(id, 1) }] : []),
      {
        text: `Type: ${PAD_TYPE_NAME[type]}  Change…`,
        onPress: () => menu(`Type of “${name}”`, 'The list of pads is grouped by type.', [
          ...PAD_TYPES.map((t) => ({ text: `${PAD_TYPE_NAME[t]}${t === type ? ' ✓' : ''}`, onPress: () => cmdSetPadType(id, t) })),
          { text: 'Cancel', style: 'cancel' as const },
        ]),
      },
      { text: 'Rename…', onPress: () => ask('Rename pad', undefined, name, (n) => cmdRenamePad(id, n)) },
      // The pad's own icon and color (the pad is the category, 2026-12-09), and its sub-pads'.
      { text: 'Icon and color…', onPress: () => look(id, name) },
      ...(pads[i]?.subs.length ? [{
        text: 'A sub-pad’s icon and color…',
        onPress: () => menu(`Sub-pads of “${name}”`, undefined, [
          ...pads[i]!.subs.map((sp) => ({ text: categoryPrefix(sp.category) + sp.name, onPress: () => look(sp.id, sp.name) })),
          { text: 'Cancel', style: 'cancel' as const },
        ]),
      }] : []),
      // The count of open lines beside this pad, on or off for this pad only.
      { text: all[id]?.countHidden ? 'Show the count beside this pad' : 'Hide the count beside this pad', onPress: () => cmdSetPadCount(id, all[id]?.countHidden === true) },
      // Out of the list of pads (Kevin, 2026-12-09: Sleep). Its lines still show in
      // Today, Hours and Later, and Move to… still offers it.
      { text: all[id]?.hidden ? 'Show this pad in the list of pads' : 'Hide this pad from the list of pads', onPress: () => cmdSetPadHidden(id, all[id]?.hidden !== true) },
      {
        // The opposite of Make pad: the pad becomes a line at the top of the pad picked.
        text: 'Fold into…',
        onPress: () =>
          menu(`Fold “${name}” into`, 'It becomes a line there, with its lines under it.', [
            ...placeList(all).filter((p) => p.padId !== id).map((p) => ({ text: categoryPrefix(p.category) + p.label, onPress: () => void cmdPadToLine(id, p) })),
            { text: 'Cancel', style: 'cancel' as const },
          ]),
      },
      {
        text: 'Archive pad',
        style: 'destructive',
        onPress: () =>
          menu(`Archive “${name}”?`, lines ? `Its ${lines} top-level ${lines === 1 ? 'line goes' : 'lines go'} too, with everything under them.` : 'It is empty.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Archive', style: 'destructive', onPress: () => cmdDeletePad(id) },
          ]),
      },
      { text: 'Cancel', style: 'cancel' },
    ])
  }

  return { all, pads, isOpen, inArchive, inEverything, hiddenShown, manage }
}

// The list of pads, the Pads mode's first screen. `onOpen` goes on to the pad just opened.
export function PadList({ theme, onOpen }: { theme: Theme; onOpen: () => void }) {
  const { all, pads, hiddenShown, manage } = usePads()
  const hidden = hiddenPadCount(all)
  const go = (open: () => void) => { open(); onOpen() }
  const grouped = padSections(pads)
  const padRow = (p: PadItem) => {
        const marks = p.subs.some((sp) => sp.category)
        return (
          <View key={padKey(p)}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={p.countShown && p.count > 0 ? `${p.name}, ${p.count} open` : p.name}
              accessibilityHint={p.id !== null && !p.fixed ? 'Press and hold to rename, move, fold in or archive' : undefined}
              onPress={() => go(() => openPadItem(p))}
              onLongPress={() => p.id !== null && !p.fixed && manage(p.id, p.name)}
              style={({ pressed }) => [s.item, pressed && { backgroundColor: theme.paperRaised }]}
            >
              <View style={s.glyph}>
                {p.fixed ? <LineIcon icon="move" color={theme.inkMute} ground={theme.paper} /> : <PadCategory id={p.category} size={22} />}
              </View>
              <Text style={[s.name, { color: theme.ink }]} numberOfLines={1}>{p.name}</Text>
              {p.countShown && p.count > 0 && <Text style={[s.count, { color: theme.inkMute }]}>{p.count}</Text>}
            </Pressable>
            {/* The sub-pads hang from a rule under the pad's icon. Each has the icon's place
                when any of them has an icon, so their names line up; none has it otherwise. */}
            {p.subs.length > 0 && (
              <View style={[s.subs, { borderLeftColor: theme.rule }]}>
                {p.subs.map((sp) => (
                  <Pressable
                    key={sp.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}: ${sp.name}`}
                    onPress={() => go(() => openSubPad(sp.id))}
                    style={({ pressed }) => [s.item, s.sub, pressed && { backgroundColor: theme.paperRaised }]}
                  >
                    {marks && <View style={s.glyph}><PadCategory id={sp.category} size={18} /></View>}
                    <Text style={[s.name, s.subName, { color: theme.inkSoft }]} numberOfLines={1}>{sp.name}</Text>
                    {p.countShown && sp.count > 0 && <Text style={[s.count, { color: theme.inkMute }]}>{sp.count}</Text>}
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )
  }
  return (
    <ScrollView style={s.list} contentContainerStyle={s.listInner} keyboardShouldPersistTaps="handled">
      {/* The Inbox, then the pads under their types' headings: Projects, Lists, Habits
          (Kevin, 2026-12-27). A type with no pad in the list has no heading. */}
      {grouped.fixed.map(padRow)}
      {grouped.sections.map((g) => (
        <View key={g.type}>
          <Text accessibilityRole="header" style={[s.type, { color: theme.inkMute }]}>{g.title}</Text>
          {g.pads.map(padRow)}
        </View>
      ))}
      {hidden > 0 && (
        <Pressable accessibilityRole="button" accessibilityState={{ selected: hiddenShown }} onPress={() => setHiddenPadsShown(!hiddenShown)} style={({ pressed }) => [s.item, pressed && { backgroundColor: theme.paperRaised }]}>
          <View style={s.glyph} />
          <Text style={[s.name, { color: theme.inkSoft }]} numberOfLines={1}>{hiddenShown ? 'Hide the hidden pads' : `Hidden pads (${hidden})`}</Text>
        </Pressable>
      )}
      {/* All Items (Kevin, 2026-12-24): every pad's lines on one screen, beside the Archive. */}
      <Pressable accessibilityRole="button" accessibilityLabel={ALL_ITEMS} accessibilityHint="Every pad's lines on one screen, pad after pad" onPress={() => go(() => openEverything())} style={({ pressed }) => [s.item, pressed && { backgroundColor: theme.paperRaised }]}>
        <View style={s.glyph}><AllItemsIcon color={theme.inkMute} /></View>
        <Text style={[s.name, { color: theme.ink }]}>{ALL_ITEMS}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Archive" accessibilityHint="Every archived line, the newest first" onPress={() => go(() => openArchive())} style={({ pressed }) => [s.item, pressed && { backgroundColor: theme.paperRaised }]}>
        <View style={s.glyph}><LineIcon icon="archive" color={theme.inkMute} ground={theme.paper} /></View>
        <Text style={[s.name, { color: theme.ink }]}>Archive</Text>
      </Pressable>
      {/* A new pad opens once it has its name (the pad screen follows the store there). */}
      <Pressable accessibilityRole="button" accessibilityLabel="New pad" onPress={newPad} style={({ pressed }) => [s.item, pressed && { backgroundColor: theme.paperRaised }]}>
        <View style={s.glyph}><PlusIcon color={theme.inkMute} /></View>
        <Text style={[s.name, { color: theme.inkMute }]}>New pad</Text>
      </Pressable>
      <Account theme={theme} statusOnly />
    </ScrollView>
  )
}

// A pad's first row: the app's name, which is Search (every pad), the pad's name (a tap on
// it is the pad's menu; the Inbox and the Archive have none), then Sort (this pad, one line
// at a time; the Archive has nothing to deal) and, last, the way back to the list of pads,
// an icon for all of them (Kevin, 2026-12-16: "Pads" with an arrow at the row's left, and
// Search among the tools, before).
export function PadHead({ theme, onBack, onSearch, onSort }: { theme: Theme; onBack: () => void; onSearch: () => void; onSort: () => void }) {
  const { pads, isOpen, inArchive, inEverything, manage } = usePads()
  const open = inArchive || inEverything ? null : pads.find(isOpen)
  const own = open && open.id !== null && !open.fixed ? open : null
  // A sub-pad on screen as itself (2026-12-31) is no item of the list: its own name, and a
  // tap on it is the way up, to the listed line over it or to its pad.
  const all = usePad((st) => st.all)
  const padId = usePad((st) => st.padId)
  const timed = usePad((st) => st.dayId !== null || st.later)
  const sub = useMemo(() => (inArchive || inEverything || timed ? null : subScreen(all, padId)), [all, padId, timed, inArchive, inEverything])
  const name = inArchive ? 'Archive' : inEverything ? ALL_ITEMS : sub ? sub.name : (open?.name ?? 'Pad')
  return (
    <View style={s.head}>
      <Brand theme={theme} onSearch={onSearch} />
      <View style={s.headGap} />
      <View style={[s.headRule, { backgroundColor: theme.rule }]} />
      <Pressable
        accessibilityRole={own || sub ? 'button' : 'header'}
        accessibilityLabel={name}
        accessibilityHint={sub ? `Up to ${sub.up.name}` : own ? 'Rename, move, fold in or archive this pad' : undefined}
        disabled={!own && !sub}
        onPress={() => (sub ? openPad(sub.up.id) : own && manage(own.id!, own.name))}
        style={s.headName}
      >
        {sub && <Text style={[s.headMore, { color: theme.inkMute }]}>‹ </Text>}
        {!inArchive && !inEverything && <PadCategory id={sub ? sub.category : (open?.category ?? null)} size={20} />}
        <Text style={[s.headText, { color: theme.ink }]} numberOfLines={1}>{name}</Text>
        {own && <Text style={[s.headMore, { color: theme.inkMute }]}>…</Text>}
      </Pressable>
      <View style={s.tools}>
        {!inArchive && (
          <Pressable accessibilityRole="button" accessibilityLabel={inEverything ? "Sort every pad's lines" : 'Sort this pad'} accessibilityHint="One line at a time" onPress={inEverything ? () => cmdSortBegin({ kind: 'everything' }) : onSort} style={s.tool}>
            <SortMark color={theme.inkSoft} />
          </Pressable>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="All pads" accessibilityHint="Back to the list of pads" onPress={onBack} style={s.tool}>
          <AllPadsIcon color={theme.inkSoft} />
        </Pressable>
      </View>
    </View>
  )
}

// A pad's category as a line's: its icon on its color (Kevin, 2026-11-27).
function PadCategory({ id, size }: { id: string | null; size: number }) {
  const c = useLineCategory(id)
  return c ? <CategoryBadge category={c} size={size} /> : null
}

const s = StyleSheet.create({
  list: { flex: 1 },
  listInner: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 24 },
  // A row a finger can press: 48pt for a pad, 40 for a sub-pad.
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 12, borderRadius: 6 },
  glyph: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontFamily: serif, fontSize: 18 },
  count: { fontFamily: serif, fontSize: 14, fontVariant: ['tabular-nums'] },
  // A type's heading over its pads: small and quiet, with air above it.
  type: { fontFamily: serif, fontSize: 14, fontStyle: 'italic', paddingHorizontal: 12, paddingTop: 14, paddingBottom: 4 },
  subs: { marginLeft: 24, paddingLeft: 6, marginBottom: 4, borderLeftWidth: StyleSheet.hairlineWidth * 2 },
  sub: { minHeight: 40 },
  subName: { fontSize: 16 },
  // The pad's first row fills the screen's first row (Pad.tsx's `top`).
  head: { flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  headGap: { width: 12 },
  headRule: { width: StyleSheet.hairlineWidth * 2, height: 20 },
  headName: { flex: 1, minWidth: 0, minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12 },
  headText: { flexShrink: 1, fontFamily: serif, fontSize: 18 },
  headMore: { fontFamily: serif, fontSize: 18, lineHeight: 18, marginTop: -6 },
  tools: { flexDirection: 'row', alignItems: 'center' },
  tool: { width: 40, height: 36, alignItems: 'center', justifyContent: 'center' },
})
