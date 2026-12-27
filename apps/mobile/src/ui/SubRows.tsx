// The sub items of one line, as the pad's own rows: the store is zoomed into that line
// (`zoomTo`), so `rows` is what is under it and the pad's commands, toolbar and floating
// buttons work on it. Sort's card and the new item's sheet both draw this under the line.
// An open hour in Hours draws it too (`slot`): the store shows that hour (`openSlot`), so
// `rows` is the lines put in it and what is under them. And Today, whole, inside Hours
// (`today`): the store shows the day (`openToday`), and its sections fold away by their headings.
// And Later, the Today screen's other tab (`later`, `openLater`): a heading over each day's
// reminders, then the sections Future Dates and Recurring.
// And the focused lines (`focus`: the store shows them, each with what is under it).
// No drag here: the toolbar's arrows move a line.
import { Fragment, useMemo } from 'react'
import { View } from 'react-native'
import { buildIndex, childrenOf, countLines, descendantIds, flatten, focusCards, homeNumbers, hourCard, listNumbers, slotArchived, slotShown } from '@hissypad/core'
import { cmdFocus, cmdMoveLineTo, cmdPickBoomerang, dayHeads, focusShown, laterShown, moveFace, moveList, todayShown, usePad, visibleIds } from '@hissypad/state'
import { categoryPrefix, cmdPickSlot } from '@hissypad/state/hours'
import { menu } from './Menu'
import { CardButtons } from './CardButtons'
import type { Theme } from '../theme'
import { Row } from './Row'
import { SectionHead } from './Boomerangs'

const noop = () => {}
const cardTools = { marginTop: 4, marginBottom: 6 }

// `id` is the line whose sub items these are, or null when it is not made yet; `slot` is
// the hour whose lines these are instead. (A new sub item is the caller's: the small button
// on the card's own line.)
export function SubRows({ id = null, slot = null, today = false, later = false, focus = false, theme }: { id?: string | null; slot?: string | null; today?: boolean; later?: boolean; focus?: boolean; theme: Theme }) {
  const rows = usePad((st) => st.rows)
  const zoomed = usePad((st) => (focus ? focusShown(st) : later ? laterShown(st) : today ? todayShown(st) : slot !== null ? st.slotId === slot : id !== null && st.zoomId === id && !focusShown(st)))
  const editing = usePad((st) => st.editing)
  const selection = usePad((st) => st.selection)
  const subs = zoomed ? rows : null
  // In an hour the lines are lifted out of their lists: their numbers are the ones they have at home.
  // (The table as the hour reads it: its archived lines alive, so they keep their numbers too.)
  // (The same in Later, whose lines are lifted out of their pads.)
  const home = usePad((st) => (slot !== null && st.slotId === slot ? slotShown(st.all, slot).table : later && laterShown(st) ? st.all : null))
  // (A day's view leaves out the rows of its folded sections: visibleIds.)
  const folded = usePad((st) => st.folded)
  // (The line under the hand stays on screen in a folded section until it is let go of.)
  // (Later's groups fold too, each by itself: a day ahead starts folded.)
  const turned = usePad((st) => (st.later ? st.laterTurned : null))
  const held = (today || later) && (folded.length > 0 || turned !== null) ? `${editing?.id ?? ''}|${selection.join(' ')}` : ''
  const { index, visible, numbers } = useMemo(() => {
    const index = buildIndex(subs ?? {})
    const depthOf = new Map(flatten(index, true).map((r) => [r.id, r.depth]))
    const ids = subs ? visibleIds({ ...usePad.getState(), rows: subs }) : []
    return { index, visible: ids.map((v) => ({ id: v, depth: depthOf.get(v) ?? 0 })), numbers: home ? homeNumbers(home) : listNumbers(index) }
  }, [subs, home, folded, turned, held])
  // In Today: its sections' headings, each before the row it goes over, or after the last
  // row (a folded section with nothing shown under it).
  const sections = useMemo(() => ((today || later) && subs ? dayHeads({ ...usePad.getState(), rows: subs }) : null), [today, later, subs, folded, turned, held])
  // In Later: a heading before each group of reminders, Now and then each day ahead.
  // In an open hour: the current item (the first line not done) and what is under it, as a card.
  const table = usePad((st) => st.all)
  // In a focus: every focused line and what is under it, a card each, with no round buttons over them.
  const card = useMemo(() => (focus && subs ? focusCards(visible) : slot !== null && subs ? hourCard(visible, subs, slotArchived(table, slot)) : null), [focus, slot, subs, visible, table])
  const selectedSet = useMemo(() => new Set(selection), [selection])
  const selectedChildSet = useMemo(() => {
    const out = new Set<string>()
    for (const sel of selection) for (const d of descendantIds(index, sel)) if (!selectedSet.has(d)) out.add(d)
    return out
  }, [selection, selectedSet, index])

  return (
    <View>
      {subs && visible.map(({ id: sub, depth }) => (
        <Fragment key={sub}>
        {sections?.get(sub)?.map((h) => <SectionHead key={h.group === undefined ? h.section : `group:${h.group}`} head={h} theme={theme} />)}
        {/* Over the hour's card, at its right: the round buttons Sort's and the new item's have. */}
        {/* Away while a line is typed in: the toolbar's pill has the same three then, and the
            list scrolls for the keyboard, which left the row cut in half over the card. */}
        {editing === null && slot !== null && (card?.get(sub) === 'first' || card?.get(sub) === 'only') && (
          <CardButtons
            theme={theme}
            slot={subs[sub]!.slot}
            due={subs[sub]!.due}
            onHour={() => cmdPickSlot([sub])}
            onBoomerang={() => cmdPickBoomerang([sub])}
            face={moveFace(usePad.getState().all, [sub])}
            onMove={() => menu('Move to', undefined, [
              ...moveList().map((p) => ({ text: categoryPrefix(p.category) + p.label, onPress: () => void cmdMoveLineTo(sub, p) })),
              { text: 'Cancel', style: 'cancel' as const },
            ])}
            onFocus={() => void cmdFocus([sub])}
            style={cardTools}
          />
        )}
        <Row
          row={subs[sub]!}
          depth={depth}
          childCount={childrenOf(index, sub).length}
          foldCount={countLines(childrenOf(index, sub))}
          editing={editing}
          selected={selectedSet.has(sub)}
          selectedChild={selectedChildSet.has(sub)}
          number={numbers.get(sub) ?? null}
          dragging={false}
          preview={false}
          theme={theme}
          onLayout={noop}
          onBulletLongPress={noop}
          card={card?.get(sub) ?? null}
        />
        </Fragment>
      ))}
      {sections?.get(null)?.map((h) => <SectionHead key={h.group === undefined ? h.section : `group:${h.group}`} head={h} theme={theme} />)}
    </View>
  )
}
