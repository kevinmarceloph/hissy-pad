// In Later, the lines that are out on a boomerang are rows of the pad, under Later's own
// lines and in groups by the day they come back (core/boomerang.ts keeps the groups). This
// is the heading drawn before the first row of each group; the first one also carries the
// section's name. The same as the web's (apps/web/src/pad/Boomerangs.tsx).
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { dueLabel, FOREVER, groupPad, SECTION_TITLE, type PadId, type SectionHead as Head } from '@hissypad/core'
import { cmdFoldEverything, cmdFoldLater, cmdFoldSection, cmdSortBegin, padName, sectionSortScope, usePad } from '@hissypad/state'
import { CategoryBadge, SortMark } from '@hissypad/ui'
import { dayOf } from '@hissypad/core/hours'
import { hoursIfOpen, useLineCategory } from '@hissypad/state/hours'
import { LineIcon } from './LineIcons'
import { GUTTER, LINE, serif, type Theme } from '../theme'

// A section of the day's view (core/schedule.ts: Hourly Items, Tonight, Leftovers, Future Dates,
// Recurring), drawn before the first of its lines. A tap folds it away or opens it; folded,
// the heading stays, with how many lines it holds. The fold follows the account. The same
// as the web's. Sort at its right deals the section's lines one card at a time (Kevin,
// 2026-12-16; Recurring has none).
export function SectionHead({ head, theme }: { head: Head; theme: Theme }) {
  const pad = head.group === undefined ? undefined : groupPad(head.group)
  if (pad !== undefined) return <PadGroupHead head={head} group={head.group!} padId={pad} theme={theme} />
  if (head.group !== undefined) return <GroupHead head={head} group={head.group} theme={theme} />
  const title = SECTION_TITLE[head.section]
  const scope = sectionSortScope(head)
  return (
    <View style={[s.wrap, s.first, s.group, { borderTopColor: theme.rule }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`}
        accessibilityState={{ expanded: !head.folded }}
        onPress={() => cmdFoldSection(head.section)}
        hitSlop={{ top: 8, bottom: 8 }}
        style={[s.head, s.grow]}>
        <Text style={[s.fold, { color: theme.inkSoft }]}>{head.folded ? '▸' : '▾'}</Text>
        {head.section === 'recurring' || head.section === 'tonight' ? <Text style={[s.title, { color: theme.inkSoft }]}>{head.section === 'tonight' ? '☾' : '↻'}</Text> : <LineIcon icon={head.section === 'away' ? 'boomerang' : 'hour'} color={theme.inkSoft} ground={theme.paper} />}
        <Text style={[s.title, { color: theme.inkSoft }]}>{title}</Text>
        <Text style={[s.count, { color: theme.inkMute }]}>{head.count}</Text>
      </Pressable>
      {scope && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Sort ${title}`} onPress={() => cmdSortBegin(scope)} hitSlop={10} style={({ pressed }) => [s.sort, { opacity: pressed ? 0.5 : 1 }]}>
          <SortMark color={theme.inkMute} />
        </Pressable>
      )}
    </View>
  )
}

// One of Later's own groups on Later's tab (Kevin, 2026-12-10): Now, or a day ahead, with how
// many lines it has. A tap folds it or opens it (a day ahead starts folded), and Sort at its
// right deals its lines one card at a time. The same as the web's.
function GroupHead({ head, group, theme }: { head: Head; group: string; theme: Theme }) {
  // The day this moment belongs to, by the hour a day starts at in Hours.
  const today = dayOf(new Date(), hoursIfOpen()?.day.getState().start ?? 0)
  const title = dueLabel(group, today)
  return (
    <View style={[s.wrap, s.first, s.group, { borderTopColor: theme.rule }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`}
        accessibilityState={{ expanded: !head.folded }}
        onPress={() => cmdFoldLater(group)}
        hitSlop={{ top: 8, bottom: 8 }}
        style={[s.head, s.grow]}>
        <Text style={[s.fold, { color: theme.inkSoft }]}>{head.folded ? '▸' : '▾'}</Text>
        <LineIcon icon="boomerang" color={theme.inkSoft} ground={theme.paper} />
        <Text style={[s.title, { color: theme.inkSoft }]}>{title}</Text>
        <Text style={[s.count, { color: theme.inkMute }]}>{head.count}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Sort ${title}`} onPress={() => cmdSortBegin({ kind: 'later', group })} hitSlop={10} style={({ pressed }) => [s.sort, { opacity: pressed ? 0.5 : 1 }]}>
        <SortMark color={theme.inkMute} />
      </Pressable>
    </View>
  )
}

// One pad's lines in All Items (Kevin, 2026-12-24): the pad's name with its icon and how many
// lines it has there. A tap folds it away or opens it. The same as the web's.
function PadGroupHead({ head, group, padId, theme }: { head: Head; group: string; padId: PadId; theme: Theme }) {
  const title = usePad((st) => padName(st.all, padId))
  const look = useLineCategory(padId)
  return (
    <View style={[s.wrap, s.first, s.group, { borderTopColor: theme.rule }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${head.count} ${head.count === 1 ? 'line' : 'lines'}`}
        accessibilityState={{ expanded: !head.folded }}
        onPress={() => cmdFoldEverything(group)}
        hitSlop={{ top: 8, bottom: 8 }}
        style={[s.head, s.grow]}>
        <Text style={[s.fold, { color: theme.inkSoft }]}>{head.folded ? '▸' : '▾'}</Text>
        {look && <CategoryBadge category={look} size={18} />}
        <Text style={[s.title, { color: theme.inkSoft }]}>{title}</Text>
        <Text style={[s.count, { color: theme.inkMute }]}>{head.count}</Text>
      </Pressable>
    </View>
  )
}

// In the Archive: the day a run of lines was archived on, before the first of them. The
// first one also carries the view's name. The same as the web's.
export function ArchiveHead({ label, first, theme }: { label: string; first: boolean; theme: Theme }) {
  return (
    <View style={[s.wrap, first && s.first, first && { borderTopColor: theme.rule }]}>
      {first && (
        <View style={s.head}>
          <LineIcon icon="archive" color={theme.inkSoft} ground={theme.paper} />
          <Text accessibilityRole="header" style={[s.title, { color: theme.inkSoft }]}>Archive</Text>
        </View>
      )}
      <Text accessibilityRole="header" style={[s.day, { color: theme.inkMute }]}>{label.toUpperCase()}</Text>
    </View>
  )
}

// The templates of the recurring items: a section of its own, under everything else in
// Today and in Hours' Schedule. The same as the web's.
export function RecurringHead({ theme }: { theme: Theme }) {
  return (
    <View style={[s.wrap, s.first, { borderTopColor: theme.rule }]}>
      <View style={s.head}>
        <Text accessibilityRole="header" style={[s.title, { color: theme.inkSoft }]}>↻ Recurring</Text>
      </View>
    </View>
  )
}

export function DueHead({ due, first, theme }: { due: string; first: boolean; theme: Theme }) {
  // The day this moment belongs to, by the hour a day starts at in Hours.
  const today = dayOf(new Date(), hoursIfOpen()?.day.getState().start ?? 0)
  if (due === FOREVER) return <RecurringHead theme={theme} />
  return (
    <View style={[s.wrap, first && s.first, first && { borderTopColor: theme.rule }]}>
      {first && (
        <View style={s.head}>
          <LineIcon icon="boomerang" color={theme.inkSoft} ground={theme.paper} />
          <Text accessibilityRole="header" style={[s.title, { color: theme.inkSoft }]}>Later</Text>
        </View>
      )}
      <Text accessibilityRole="header" style={[s.day, { color: theme.inkMute }]}>{dueLabel(due, today).toUpperCase()}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  wrap: { marginLeft: GUTTER, marginRight: 12 },
  add: { height: LINE + 6, justifyContent: 'center' },
  addMark: { width: GUTTER, textAlign: 'center', fontFamily: serif, fontSize: 17, opacity: 0.6 },
  first: { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  group: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  sort: { width: 32, height: 28, alignItems: 'center', justifyContent: 'center' },
  fold: { width: 16, textAlign: 'center', fontFamily: serif, fontSize: 13 },
  count: { fontFamily: serif, fontSize: 14, fontVariant: ['tabular-nums'] },
  title: { fontFamily: serif, fontSize: 17, fontStyle: 'italic' },
  day: { fontFamily: serif, fontSize: 12, letterSpacing: 0.8, marginTop: 14, marginBottom: 2 },
})
