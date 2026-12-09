// The one-time move from categories to pads (Kevin, 2026-12-09; PLAN.md under "Pads and
// categories become one"): every category in use becomes a pad's or a sub-pad's look, and
// the lines that carry a category somewhere else move to where that look is. It plans the
// whole change for one account as a new table and a report; scripts/merge-categories.mjs
// prints the report and writes the rows only when told to.
//
// The rule, for any account:
//   1. A category one pad already carries: that pad's row takes its icon and color.
//   2. A category in use with no pad: a new pad, named by the category's label, with its
//      look, after the existing pads, in the categories' own order.
//   3. A top-level Inbox line with a category moves to the top of that category's place,
//      in the order it had. A plain one gets a reminder for now, so what was in front of
//      the user in the Inbox is in Later's Now. One with a day or an hour keeps it, one
//      with a reminder keeps its day, a template keeps its rule and takes its open
//      instances along.
//   4. A top-level line of a pad (or of a sub-pad) whose category is another place's moves
//      there, with no reminder.
//   5. A line under another line stays. An archived line stays. A sub-pad's header stays.
// `map` holds an account's exceptions. Nothing here reads a clock: `today` is Hours' day
// and `moment` the one stamp every changed row gets, so each device pulls it as a unit.
import type { NodeRow, OpCtx, Rows } from './types'
import { buildIndex, childrenOf, flatten, isLive } from './tree'
import { insertAt, moveNodes, setKind } from './ops'
import { createPad, isPadNode, isSubPad, lineToPad, listPads, moveToPlace, type Place } from './pads'
import { hasLook, lookRow, setHidden, setLook } from './padlook'
import { boomerang } from './boomerang'
import { changedRows } from './sync/store'

export interface OldCategory {
  id: string
  label: string
  icon: string
  color: string
  archived?: boolean
  position?: number
}

export interface MergeMap {
  // By the pad's name as it is now. `rename` first; everything else here names pads by
  // their new names. `keep`: none of its lines move out. `look`: the label of the category
  // whose icon and color the pad takes, or false for none.
  pads?: Record<string, { rename?: string; keep?: boolean; look?: string | false }>
  // A line that becomes a pad of its own, with what is under it: `line` is its words, `pad`
  // the pad it is in now (after the renames; "Inbox" for the root). `look` as above.
  promote?: { pad: string; line: string; name?: string; look?: string }[]
  // By the category's label: where its lines go. `pad` is a pad's name (made when there is
  // none; the label when left out), `sub` a sub-pad of it (made when there is none), which
  // then carries the look. `hidden` leaves the pad out of the list of pads.
  // `from`: a top-level line of that pad that becomes the sub-pad, renamed to `sub`, with
  // what is under it (when there is no sub-pad of that name yet).
  categories?: Record<string, { pad?: string; sub?: string; from?: string; hidden?: boolean; icon?: string; color?: string; look?: false }>
  // One line, by its words: sent to a place whatever its category, or left where it is.
  lines?: { text: string; to?: { pad: string; sub?: string }; stay?: boolean; remind?: boolean }[]
}

export type MoveKind = 'plain' | 'scheduled' | 'later' | 'template' | 'instance' | 'misplaced' | 'named'
export interface MergeMove { id: string; text: string; from: string; to: string; kind: MoveKind; remind: boolean }
export interface MergeReport {
  categories: { label: string; icon: string; lines: number; to: string }[]   // every category, and where its lines go
  renamed: string[]
  padsMade: string[]
  subsMade: string[]
  looks: string[]      // "Cook: 🍳 cobalt"
  hidden: string[]
  moves: MergeMove[]
  stayed: { nested: number; archived: number; kept: number; headers: number; noPlace: number }
  inbox: Record<MoveKind, number>
  warnings: string[]
  changed: number
}

const INBOX = 'Inbox'
const bare = (text: string) => text.replace(/^#+\s*/, '').replace(/\s*\n\s*/g, ' ').trim()
const same = (a: string, b: string) => bare(a).toLowerCase() === bare(b).toLowerCase()
// A line named in a mapping: its words, or its words after a dash in front ("— Website"), or
// the start of them before a dash ("WC" for "WC — Housework"). The exact ones win.
const front = (t: string) => bare(t).replace(/^[^\p{L}\p{N}]+/u, '')
function pick<T extends { text: string }>(rows: readonly T[], want: string): T[] {
  const exact = rows.filter((r) => same(r.text, want))
  if (exact.length) return exact
  const w = bare(want).toLowerCase()
  return rows.filter((r) => { const t = front(r.text).toLowerCase(); return t === w || new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+[—–-]`).test(t) })
}

export function planMerge(all: Rows, categories: readonly OldCategory[], map: MergeMap, ctx: OpCtx, today: string, moment: string): { rows: Rows; report: MergeReport } {
  const report: MergeReport = {
    categories: [], renamed: [], padsMade: [], subsMade: [], looks: [], hidden: [], moves: [],
    stayed: { nested: 0, archived: 0, kept: 0, headers: 0, noPlace: 0 },
    inbox: { plain: 0, scheduled: 0, later: 0, template: 0, instance: 0, misplaced: 0, named: 0 },
    warnings: [], changed: 0,
  }
  const warn = (w: string) => { report.warnings.push(w) }
  let out = all
  const byLabel = new Map<string, OldCategory>()
  for (const c of categories) if (!byLabel.has(c.label.toLowerCase())) byLabel.set(c.label.toLowerCase(), c)
  const categoryNamed = (label: string) => byLabel.get(label.toLowerCase())

  const findPad = (name: string): string | null | undefined => (same(name, INBOX) ? null : listPads(out).find((p) => same(p.text, name))?.id)
  const padLabel = (padId: string | null) => (padId === null ? INBOX : bare(out[padId]?.text ?? '?'))
  const placeLabel = (p: Place) => (p.subId ? `${padLabel(p.padId)} → ${bare(out[p.subId]?.text ?? '?')}` : padLabel(p.padId))
  const giveLook = (id: string, c: { icon?: string; color?: string }, force = false) => {
    if (!force && hasLook(out[id])) return
    const next = setLook(out, ctx, id, { icon: c.icon || null, color: c.color || null })
    if (next === out) return
    out = next
    report.looks.push(`${isPadNode(out[id]) ? padLabel(id) : placeLabel({ padId: out[id]!.parentId, subId: id })}: ${[c.icon, c.color].filter(Boolean).join(' ')}`)
  }
  const makePad = (name: string): string => {
    const made = createPad(out, ctx, name)
    out = made.rows
    report.padsMade.push(name)
    return made.padId
  }
  const findSub = (padId: string | null, name: string) => childrenOf(buildIndex(out), padId).find((r) => r.header && !r.pad && same(r.text, name))?.id
  const makeSub = (padId: string | null, name: string): string => {
    const last = childrenOf(buildIndex(out), padId).at(-1)
    const res = insertAt(out, ctx, { parentId: padId, afterId: last?.id ?? null }, name)
    out = setKind(res.rows, ctx, [res.newId], 'header')
    report.subsMade.push(`${padLabel(padId)} → ${name}`)
    return res.newId
  }

  // ---- the pads' own exceptions: renames, lines that become pads, looks by name ------------
  for (const [name, m] of Object.entries(map.pads ?? {})) {
    if (!m.rename) continue
    const id = findPad(name)
    if (!id) { warn(`No pad named "${name}" to rename.`); continue }
    out = { ...out, [id]: { ...out[id]!, text: m.rename, updatedAt: ctx.now() } }
    report.renamed.push(`${name} → ${m.rename}`)
  }
  const padRule = (padId: string | null) => {
    for (const [name, m] of Object.entries(map.pads ?? {})) if (findPad(m.rename ?? name) === padId) return m
    return undefined
  }
  for (const p of map.promote ?? []) {
    const padId = findPad(p.pad)
    if (padId === undefined) { warn(`No pad named "${p.pad}" to take "${p.line}" from.`); continue }
    const index = buildIndex(out)
    const hits = pick(flatten(index, false, padId).map((f) => out[f.id]!).filter((r) => isLive(r) && !r.pad), p.line)
    if (hits.length !== 1) { warn(`${hits.length === 0 ? 'No line' : `${hits.length} lines`} "${p.line}" in ${p.pad}: no pad made of it.`); continue }
    const made = lineToPad(out, ctx, hits[0]!.id)
    if (!made) { warn(`"${p.line}" could not become a pad.`); continue }
    out = made.rows
    if (p.name) out = { ...out, [hits[0]!.id]: { ...out[hits[0]!.id]!, text: p.name, updatedAt: ctx.now() } }
    report.padsMade.push(`${p.name ?? made.name} (from the line "${p.line}" in ${p.pad})`)
    const c = p.look ? categoryNamed(p.look) : undefined
    if (p.look && !c) warn(`No category "${p.look}" for the look of ${p.name ?? made.name}.`)
    if (c) giveLook(hits[0]!.id, c, true)
  }
  for (const [name, m] of Object.entries(map.pads ?? {})) {
    if (m.look === undefined || m.look === false) continue
    const id = findPad(m.rename ?? name)
    const c = categoryNamed(m.look)
    if (!id || !c) { warn(`The look of "${m.rename ?? name}" from "${m.look}": ${!id ? 'no such pad' : 'no such category'}.`); continue }
    giveLook(id, c, true)
  }

  // ---- each category's place ------------------------------------------------------------
  const used = new Set<string>()
  for (const id in out) {
    const r = out[id]!
    if (isLive(r) && r.category) used.add(r.category)
  }
  const placeOfCategory = new Map<string, Place>()
  const sorted = [...categories].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  for (const c of sorted) {
    const m = Object.entries(map.categories ?? {}).find(([label]) => label.toLowerCase() === c.label.toLowerCase())?.[1]
    if (m) {
      const name = m.pad ?? c.label
      let padId = findPad(name)
      if (padId === undefined) padId = makePad(name)
      let subId: string | null = null
      if (m.sub) {
        subId = findSub(padId, m.sub) ?? null
        if (!subId && m.from) {
          const hits = pick(childrenOf(buildIndex(out), padId).filter((r) => isLive(r) && !r.pad && !r.divider), m.from)
          if (hits.length === 1) {
            const id = hits[0]!.id
            if (!out[id]!.header) out = setKind(out, ctx, [id], 'header')
            out = { ...out, [id]: { ...out[id]!, text: m.sub, updatedAt: ctx.now() } }
            report.renamed.push(`${padLabel(padId)} → ${bare(hits[0]!.text)}  becomes the sub-pad  ${m.sub}`)
            subId = id
          } else warn(`${hits.length === 0 ? 'No line' : `${hits.length} lines`} "${m.from}" at the top of ${name}: the sub-pad ${m.sub} is made new.`)
        }
        subId ??= makeSub(padId, m.sub)
      }
      const carrier = subId ?? padId
      if (carrier !== null && m.look !== false) giveLook(carrier, { icon: m.icon ?? c.icon, color: m.color ?? c.color }, m.icon !== undefined || m.color !== undefined)
      if (m.hidden && padId !== null && !out[padId]!.hidden) {
        out = setHidden(out, ctx, padId, true)
        report.hidden.push(padLabel(padId))
      }
      placeOfCategory.set(c.id, { padId, subId })
      continue
    }
    if (!used.has(c.id)) continue
    const carrying = listPads(out).filter((p) => p.category === c.id)
    if (carrying.length > 1) warn(`${carrying.length} pads carry the category "${c.label}": its lines go to the first, ${bare(carrying[0]!.text)}.`)
    let padId = carrying[0]?.id ?? findPad(c.label)
    if (padId === null) { warn(`The category "${c.label}" is named like the Inbox: its lines stay.`); continue }
    if (padId === undefined) padId = makePad(c.label)
    for (const p of carrying.length ? carrying : [out[padId]!]) if (padRule(p.id)?.look !== false) giveLook(p.id, c)
    placeOfCategory.set(c.id, { padId, subId: null })
  }
  for (const label of Object.keys(map.categories ?? {})) if (!categoryNamed(label)) warn(`The mapping names a category "${label}" that the account does not have.`)

  const lineCount = new Map<string, number>()
  for (const id in out) { const r = out[id]!; if (isLive(r) && r.category && !(r.pad && r.parentId === null)) lineCount.set(r.category, (lineCount.get(r.category) ?? 0) + 1) }
  for (const c of sorted) report.categories.push({ label: c.label, icon: c.icon, lines: lineCount.get(c.id) ?? 0, to: placeOfCategory.has(c.id) ? placeLabel(placeOfCategory.get(c.id)!) : c.archived ? '(archived, unused)' : '(unused: nothing made)' })

  // ---- the lines that move ----------------------------------------------------------------
  const index = buildIndex(out)
  const order = flatten(index, false).map((f) => f.id)
  const home = (id: string): string | null => {
    let cur = out[id]
    for (let n = 0; cur && cur.parentId !== null && n < 64; n++) cur = out[cur.parentId]
    return cur && isPadNode(cur) ? cur.id : null
  }
  const topLevel = (r: NodeRow) => r.parentId === null || isPadNode(out[r.parentId]) || isSubPad(out, out[r.parentId])
  const named = (r: NodeRow) => (map.lines ?? []).find((l) => same(l.text, r.text))
  const seenNamed = new Set<string>()
  const plan = new Map<string, { place: Place; kind: MoveKind; remind: boolean }>()
  const templates: string[] = []
  for (const id of order) {
    const r = out[id]!
    if (r.pad && r.parentId === null) continue
    const rule = named(r)
    if (rule) seenNamed.add(rule.text)
    if (!r.category && !rule?.to) continue
    if (!isLive(r)) { report.stayed.archived++; continue }
    if (rule?.stay) { report.stayed.kept++; continue }
    let place: Place | undefined
    if (rule?.to) {
      const padId = findPad(rule.to.pad)
      if (padId === undefined) { warn(`"${r.text}": no pad named "${rule.to.pad}".`); continue }
      const subId = rule.to.sub ? findSub(padId, rule.to.sub) : null
      if (rule.to.sub && !subId) { warn(`"${r.text}": no sub-pad "${rule.to.sub}" in ${rule.to.pad}.`); continue }
      place = { padId, subId: subId ?? null }
    } else {
      if (!topLevel(r)) { report.stayed.nested++; continue }
      if (r.header || r.divider) { report.stayed.headers++; continue }
      place = placeOfCategory.get(r.category!)
      if (!place) { report.stayed.noPlace++; continue }
      if (padRule(home(id))?.keep) { report.stayed.kept++; continue }
    }
    const target = place.subId ?? place.padId
    // Already where its category is.
    if ((lookRow(out, id)?.id ?? null) === target || r.parentId === target) continue
    const inInbox = r.parentId === null
    const kind: MoveKind = rule?.to ? 'named' : !inInbox ? 'misplaced' : r.repeat ? 'template' : r.origin && isLive(out[r.origin]) && out[r.origin]!.repeat ? 'instance' : r.due ? 'later' : r.slot ? 'scheduled' : 'plain'
    plan.set(id, { place, kind, remind: rule?.remind ?? kind === 'plain' })
    if (kind === 'template') templates.push(id)
  }
  // A template's open instances go where it goes.
  for (const t of templates) {
    for (const id of order) {
      const r = out[id]!
      if (r.origin !== t || !isLive(r) || r.done || !topLevel(r)) continue
      plan.set(id, { place: plan.get(t)!.place, kind: 'instance', remind: false })
    }
  }
  for (const l of map.lines ?? []) if (!seenNamed.has(l.text)) warn(`The mapping names a line "${l.text}" that is not there.`)

  const groups = new Map<string, { place: Place; ids: string[] }>()
  for (const id of order) {
    const p = plan.get(id)
    if (!p) continue
    const key = `${p.place.padId ?? ''}/${p.place.subId ?? ''}`
    if (!groups.has(key)) groups.set(key, { place: p.place, ids: [] })
    groups.get(key)!.ids.push(id)
    const r = out[id]!
    report.moves.push({ id, text: r.text, from: r.parentId === null ? INBOX : placeLabel(isSubPad(out, out[r.parentId]) ? { padId: out[r.parentId]!.parentId, subId: r.parentId } : { padId: home(id), subId: null }), to: placeLabel(p.place), kind: p.kind, remind: p.remind })
    if (r.parentId === null) report.inbox[p.kind]++
  }
  for (const g of groups.values()) {
    const before = out
    out = g.place.subId === null && g.place.padId === null
      ? moveNodes(out, ctx, g.ids, { parentId: null, afterId: null })
      : moveToPlace(out, ctx, g.ids, g.place)
    if (out === before) warn(`${g.ids.length} lines could not be moved to ${placeLabel(g.place)}.`)
  }
  const remind = [...plan].filter(([, p]) => p.remind).map(([id]) => id)
  if (remind.length) out = boomerang(out, ctx, remind, today, today)

  // ---- one stamp for everything that changed -------------------------------------------------
  const changed = changedRows(all, out)
  if (changed.length) {
    const stamped: Record<string, NodeRow> = { ...out }
    for (const r of changed) stamped[r.id] = { ...r, updatedAt: moment }
    out = stamped
  }
  report.changed = changed.length
  return { rows: out, report }
}

// The check after the plan: every line that was in the Inbox is still somewhere the user
// will see it. A live top-level Inbox line of before has to be, after, a line of the Inbox
// still, or one with a reminder (Later), a day or an hour (Today), or a rule (Today's
// Recurring), or an instance beside its template. Returns the lines that are none of those.
export function lostFromInbox(before: Rows, after: Rows): NodeRow[] {
  const lost: NodeRow[] = []
  for (const id in before) {
    const b = before[id]!
    if (!isLive(b) || b.parentId !== null || b.pad) continue
    const a = after[id]
    if (!a || !isLive(a)) { lost.push(b); continue }
    if (a.parentId === null || a.pad || a.due || a.slot || a.repeat || a.origin) continue
    lost.push(a)
  }
  return lost
}
