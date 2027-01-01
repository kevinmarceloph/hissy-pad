import { describe, expect, it } from 'vitest'
import { pad, shape, idOf, testCtx } from './testing'
import { buildIndex, countLines } from './tree'
import { toggleDone } from './ops'
import { todayKey } from './slot'
import { createPad, FIXED_PADS, ROW_PADS, fixedPadOf, isFixedName, isLegacyName, isLegacyPad, settleFixedPads, freshStart, isScreen, padOver, setListed, padToLine, MAIN_PLACE, isPlace, isSubPad, listSubPads, moveToPlace, placeOf, listPads, padCounts, padLines, movePad, moveToPad, resolveSides, scopePad, sendTo, sideRows, unscopeRow } from './pads'
import { dedent, duplicate, insertAt, kindByPrefix, remove, setKind, setText } from './ops'
import { changedRows } from './sync/store'
import type { NodeRow } from './types'
import { insertOutline, parseOutline } from './paste'

// A table with a main pad (A, B with children) and a second pad "Work" (W1, W2 with a child).
function table() {
  const ctx = testCtx()
  let rows = pad('A\nB\n  B1\n  B2\nC', ctx)
  const made = createPad(rows, ctx, 'Work')
  rows = made.rows
  const w = made.padId
  rows = insertAt(rows, ctx, { parentId: w, afterId: null }, 'W1').rows
  const w2 = insertAt(rows, ctx, { parentId: w, afterId: idOf(rows, 'W1') }, 'W2')
  rows = insertAt(w2.rows, ctx, { parentId: w2.newId, afterId: null }, 'W2a').rows
  return { rows, ctx, w }
}

describe('pads', () => {
  it('a pad is a root row with the flag; listPads finds them in order', () => {
    const { rows, w } = table()
    expect(shape(rows)).toBe('A\nB\n  B1\n  B2\nC\n@Work\n  W1\n  W2\n    W2a')
    expect(listPads(rows).map((r) => r.id)).toEqual([w])
  })

  it('scopePad(main) hides the pads; scopePad(pad) lifts its children to the root', () => {
    const { rows, w } = table()
    expect(shape(scopePad(rows, null))).toBe('A\nB\n  B1\n  B2\nC')
    expect(shape(scopePad(rows, w))).toBe('W1\nW2\n  W2a')
    expect(scopePad(rows, 'nope')).toEqual({})
  })

  it('a scoped view keeps row identity, so a diff sees only what an op touched', () => {
    const { rows, ctx, w } = table()
    const s1 = scopePad(rows, w)
    const s2 = scopePad(rows, w)
    expect(s1[idOf(rows, 'W1')]).toBe(s2[idOf(rows, 'W1')])
    const next = setText(s1, ctx, idOf(rows, 'W2a'), 'W2a!')
    expect(changedRows(s1, next).map((r) => r.text)).toEqual(['W2a!'])
  })

  it('ops run inside a pad: dedent stops at the pad root, and unscopeRow restores the parent', () => {
    const { rows, ctx, w } = table()
    const scoped = scopePad(rows, w)
    const a = idOf(rows, 'W2a')
    const out = dedent(scoped, ctx, [a])
    expect(shape(out)).toBe('W1\nW2\nW2a')
    expect(out[a]!.parentId).toBeNull()
    expect(unscopeRow(out[a]!, w).parentId).toBe(w)
    // A second dedent has nowhere to go: the pad root is the top.
    expect(dedent(out, ctx, [a])).toBe(out)
  })

  it('moveToPad puts the lines at the top of the other pad, main included', () => {
    const { rows, ctx, w } = table()
    let out = moveToPad(rows, ctx, [idOf(rows, 'B'), idOf(rows, 'B1')], w)
    expect(shape(scopePad(out, null))).toBe('A\nC')
    expect(shape(scopePad(out, w))).toBe('B\n  B1\n  B2\nW1\nW2\n  W2a')
    out = moveToPad(out, ctx, [idOf(out, 'W2')], null)
    expect(shape(scopePad(out, null))).toBe('W2\n  W2a\nA\nC')
    expect(moveToPad(out, ctx, [idOf(out, 'A')], 'nope')).toBe(out)
  })

  it('a deleted pad leaves nothing behind in main; its lines are tombstoned with it', () => {
    const { rows, ctx, w } = table()
    const out = remove(rows, ctx, [w])
    expect(listPads(out)).toEqual([])
    expect(shape(scopePad(out, null))).toBe('A\nB\n  B1\n  B2\nC')
    expect(out[idOf(rows, 'W2a')]!.deletedAt).not.toBeNull()
  })
})

describe('reordering pads', () => {
  it('movePad swaps a pad with its neighbour, touches only that pad, and stops at the ends', () => {
    const t = table()
    let rows = t.rows
    const b = createPad(rows, t.ctx, 'Ideas')
    const c = createPad(b.rows, t.ctx, 'Trip')
    rows = insertAt(c.rows, t.ctx, { parentId: null, afterId: null }, 'late main line').rows
    const names = (r: typeof rows) => listPads(r).map((p) => p.text)
    expect(names(rows)).toEqual(['Work', 'Ideas', 'Trip'])
    const left = movePad(rows, t.ctx, c.padId, -1)
    expect(names(left)).toEqual(['Work', 'Trip', 'Ideas'])
    expect(changedRows(rows, left).map((r) => r.text)).toEqual(['Trip'])
    const first = movePad(left, t.ctx, c.padId, -1)
    expect(names(first)).toEqual(['Trip', 'Work', 'Ideas'])
    expect(movePad(first, t.ctx, c.padId, -1)).toBe(first)
    const right = movePad(first, t.ctx, c.padId, 1)
    expect(names(right)).toEqual(['Work', 'Trip', 'Ideas'])
    expect(movePad(rows, t.ctx, c.padId, 1)).toBe(rows)
    // The pads' lines and the main pad are as they were.
    expect(shape(scopePad(first, t.w))).toBe(shape(scopePad(rows, t.w)))
    expect(shape(scopePad(first, null))).toBe(shape(scopePad(rows, null)))
  })
})

describe('counts', () => {
  it('a pad counts its open top-level lines; blank and crossed-out lines are not counted', () => {
    const t = table()
    expect([...padCounts(t.rows)]).toEqual([[null, 3], [t.w, 2]])
    let rows = insertAt(t.rows, t.ctx, { parentId: null, afterId: null }, '  ').rows // a spacer
    const holder = insertAt(rows, t.ctx, { parentId: t.w, afterId: null }, '')        // blank, but something under it
    rows = insertAt(holder.rows, t.ctx, { parentId: holder.newId, afterId: null }, 'kept').rows
    rows = toggleDone(rows, t.ctx, [idOf(rows, 'A')])
    expect([...padCounts(rows)]).toEqual([[null, 2], [t.w, 3]])
    expect(padLines(buildIndex(rows), null).map((r) => r.text)).toEqual(['A', 'B', 'C']) // crossed out still listed here
    expect(countLines(Object.values(rows))).toBe(Object.values(rows).length - 2)
  })

  it('a pinned line is not counted, in the Inbox or in a pad', () => {
    const t = table()
    const before = [...padCounts(t.rows)]
    const b = idOf(t.rows, 'B')
    const w = buildIndex(t.rows).children.get(t.w)![0]!.id
    const rows = { ...t.rows, [b]: { ...t.rows[b]!, pinned: true }, [w]: { ...t.rows[w]!, pinned: true } }
    expect([...padCounts(rows)]).toEqual(before.map(([id, n]) => [id, n - 1]))
  })
})

describe('sub-pads', () => {
  // Rows as a build from before left them: B (main) and
  // W2 (Work) are headers at the top of their pads; B2 is a nested header.
  function withSubs() {
    const t = table()
    const id = (s: string) => idOf(t.rows, s)
    const head = (rows: typeof t.rows, s: string) => ({ ...rows, [id(s)]: { ...rows[id(s)]!, header: true } })
    return { ...t, id, rows: head(head(head(t.rows, 'B'), 'W2'), 'B2') }
  }
  it('with nothing said, a header at the top level of a pad is a sub-pad; a nested header is not', () => {
    const t = withSubs()
    expect(listSubPads(t.rows, null).map((r) => r.text)).toEqual(['B'])
    expect(listSubPads(t.rows, t.w).map((r) => r.text)).toEqual(['W2'])
    expect(isSubPad(t.rows, t.rows[t.id('B2')])).toBe(false)
    expect(placeOf(t.rows, t.id('B'))).toEqual({ padId: null, subId: t.id('B') })
    expect(placeOf(t.rows, t.id('W2'))).toEqual({ padId: t.w, subId: t.id('W2') })
    expect(placeOf(t.rows, t.w)).toEqual({ padId: t.w, subId: null })
    expect(placeOf(t.rows, t.id('A'))).toBeNull()
    expect(isPlace(t.rows, { padId: null, subId: t.id('W2') })).toBe(false) // the wrong pad
    expect(isPlace(t.rows, { padId: t.w, subId: t.id('W1') })).toBe(false)  // not a header
  })
  it('lines move to the top of a sub-pad, across pads or within one; never into itself', () => {
    const t = withSubs()
    let out = moveToPlace(t.rows, t.ctx, [t.id('A'), t.id('C')], { padId: t.w, subId: t.id('W2') })
    expect(shape(scopePad(out, t.w))).toBe('W1\n#W2\n  A\n  C\n  W2a')
    expect(shape(scopePad(out, null))).toBe('#B\n  B1\n  #B2')
    out = moveToPlace(out, t.ctx, [t.id('W1'), t.id('W2')], { padId: t.w, subId: t.id('W2') })
    expect(shape(scopePad(out, t.w))).toBe('#W2\n  W1\n  A\n  C\n  W2a')
    expect(moveToPlace(out, t.ctx, [t.id('A')], { padId: t.w, subId: t.id('A') })).toBe(out)
  })
  it('a pad folds into a sub-pad of another pad, not into one of its own', () => {
    const t = withSubs()
    const out = padToLine(t.rows, t.ctx, t.w, { padId: null, subId: t.id('B') })!
    expect(shape(scopePad(out, null))).toBe('A\n#B\n  Work\n    W1\n    #W2\n      W2a\n  B1\n  #B2\nC')
    expect(padToLine(t.rows, t.ctx, t.w, { padId: t.w, subId: t.id('W2') })).toBeNull()
  })
})

describe('a line is listed where it is', () => {
  it('any line, whatever its depth and its type: one row written, nothing moved, a place under the pad over it', () => {
    const t = table()
    const [b2, w2a, a] = [idOf(t.rows, 'B2'), idOf(t.rows, 'W2a'), idOf(t.rows, 'A')]
    let rows = setListed(t.rows, t.ctx, w2a, true)
    expect(changedRows(t.rows, rows).map((r) => r.id)).toEqual([w2a])
    expect(rows[w2a]).toMatchObject({ listed: true, pad: false, header: false, parentId: idOf(t.rows, 'W2') })
    expect(shape(rows)).toBe(shape(t.rows))
    expect(placeOf(rows, w2a)).toEqual({ padId: t.w, subId: w2a })
    expect(isPlace(rows, { padId: t.w, subId: w2a })).toBe(true)
    expect(isPlace(rows, { padId: null, subId: w2a })).toBe(false)
    expect(padOver(rows, rows[w2a])).toBe(t.w)
    expect(padOver(rows, rows[t.w])).toBeNull()
    rows = setListed(setListed(rows, t.ctx, b2, true), t.ctx, a, true)
    // A pad's sub-pads are in the order of its lines, whatever their depth.
    expect(listSubPads(rows, null).map((r) => r.text)).toEqual(['A', 'B2'])
    expect(listSubPads(rows, t.w).map((r) => r.text)).toEqual(['W2a'])
    expect(listPads(rows).map((p) => p.text)).toEqual(['Work'])
    // Lines are moved to it, and it is taken off again.
    const moved = moveToPlace(rows, t.ctx, [idOf(rows, 'C')], { padId: null, subId: b2 })
    expect(shape(scopePad(moved, null))).toBe('A\nB\n  B1\n  B2\n    C')
    expect(setListed(rows, t.ctx, a, true)).toBe(rows)
    const off = setListed(rows, t.ctx, a, false)
    expect(off[a]!.listed).toBe(false)
    expect(listSubPads(off, null).map((r) => r.text)).toEqual(['B2'])
  })
  it('a header is only a type of line: one made now says it is not listed, one from before is until it says so', () => {
    const t = table()
    const [a, c] = [idOf(t.rows, 'A'), idOf(t.rows, 'C')]
    // A line says nothing until it is made a header, which says false.
    expect(t.rows[a]!.listed).toBeNull()
    const rows = setKind(t.rows, t.ctx, [a], 'header')
    expect(rows[a]).toMatchObject({ header: true, listed: false })
    expect(isSubPad(rows, rows[a])).toBe(false)
    // A pasted header says the same.
    const pasted = insertOutline(t.rows, t.ctx, parseOutline('# H\nplain'), { parentId: null, afterId: null }).rows
    expect([pasted[idOf(pasted, 'H')]!.listed, pasted[idOf(pasted, 'plain')]!.listed]).toEqual([false, null])
    // Typing "# " is the same.
    const typed = { ...t.rows, [c]: { ...t.rows[c]!, listed: null, text: '# C' } }
    expect(kindByPrefix(typed, t.ctx, [c], t.rows)[c]).toMatchObject({ header: true, listed: false, text: 'C' })
    // A header from before is a sub-pad, and is taken off the lists with its type left.
    const old = { ...t.rows, [c]: { ...t.rows[c]!, listed: null, header: true } }
    expect(isSubPad(old, old[c])).toBe(true)
    expect(setListed(old, t.ctx, c, false)[c]).toMatchObject({ header: true, listed: false })
    // A listed line that is given another type stays listed.
    const on = setListed(t.rows, t.ctx, a, true)
    expect(isSubPad(on, setKind(setKind(on, t.ctx, [a], 'header'), t.ctx, [a], 'plain')[a])).toBe(true)
  })
  it("a pad's own row, a row out of the pads and a missing one are left alone; a copy is not listed", () => {
    const t = table()
    expect(setListed(t.rows, t.ctx, t.w, false)).toBe(t.rows)
    expect(setListed(t.rows, t.ctx, t.w, true)).toBe(t.rows)
    expect(setListed(t.rows, t.ctx, 'nope', true)).toBe(t.rows)
    const gone = remove(t.rows, t.ctx, [idOf(t.rows, 'A')])
    expect(setListed(gone, t.ctx, idOf(t.rows, 'A'), true)).toBe(gone)
    const on = setListed(t.rows, t.ctx, idOf(t.rows, 'A'), true)
    const copy = duplicate(on, t.ctx, [idOf(t.rows, 'A')])
    expect(copy.rows[copy.newIds[0]!]!.listed).toBe(false)
    expect(duplicate(t.rows, t.ctx, [idOf(t.rows, 'C')]).rows[idOf(t.rows, 'C')]!.listed).toBeNull()
  })
})

describe('a pad folds back into a line', () => {
  it('lands at the top of the other pad with its lines as sub items, one row written', () => {
    const t = table()
    const out = padToLine(t.rows, t.ctx, t.w, MAIN_PLACE)!
    expect(listPads(out)).toEqual([])
    expect(out[t.w]).toMatchObject({ pad: false, parentId: null, text: 'Work' })
    expect(shape(scopePad(out, null)).startsWith('Work\n  W1\n  W2\n    W2a')).toBe(true)
    expect(changedRows(t.rows, out).map((r) => r.id)).toEqual([t.w])
  })
  it('folds into a pad other than main and refuses a line, itself or a missing target', () => {
    const t = table()
    const b = idOf(t.rows, 'B')
    const made = { ...t.rows, [b]: { ...t.rows[b]!, pad: true } }
    const out = padToLine(made, t.ctx, b, { padId: t.w, subId: null })!
    expect(listPads(out).map((p) => p.text)).toEqual(['Work'])
    expect(shape(scopePad(out, t.w)).startsWith('B\n  B1\n  B2\nW1')).toBe(true)
    expect(padToLine(t.rows, t.ctx, idOf(t.rows, 'A'), MAIN_PLACE)).toBeNull()
    expect(padToLine(t.rows, t.ctx, t.w, { padId: t.w, subId: null })).toBeNull()
    expect(padToLine(t.rows, t.ctx, t.w, { padId: 'nope', subId: null })).toBeNull()
  })
})

describe('fresh start', () => {
  const none = { right: new Set<string>(), left: new Set<string>() }

  it('sides: a line follows its nearest explicit ancestor; sending clears choices under it', () => {
    const rows = pad('A\n  A1\n    A1a\n  A2\nB')
    const a = idOf(rows, 'A'), a1 = idOf(rows, 'A1'), a1a = idOf(rows, 'A1a')
    let s = sendTo(rows, none, [a], 'right')
    expect([...resolveSides(rows, s).entries()].filter(([, v]) => v === 'right').map(([k]) => rows[k]!.text)).toEqual(['A', 'A1', 'A1a', 'A2'])
    s = sendTo(rows, s, [a1], 'left')
    expect(resolveSides(rows, s).get(a1)).toBe('left')
    expect(resolveSides(rows, s).get(a1a)).toBe('left')
    s = sendTo(rows, s, [a1a], 'right')
    expect(resolveSides(rows, s).get(a1a)).toBe('right')
    // Sending A again clears A1 and A1a's own choices: the whole subtree follows.
    s = sendTo(rows, s, [a], 'left')
    expect(s.right.size).toBe(0)
    expect(s.left.has(a1)).toBe(false)
  })

  it('sideRows rebuilds each side with depth from the nearest same-side ancestor', () => {
    const rows = pad('A\n  A1\n    A1a\n  A2\nB')
    const s = sendTo(rows, sendTo(rows, none, [idOf(rows, 'A')], 'right'), [idOf(rows, 'A1')], 'left')
    const r = resolveSides(rows, s)
    expect(sideRows(rows, r, 'right').map((x) => `${'  '.repeat(x.depth)}${rows[x.id]!.text}`)).toEqual(['A', '  A2'])
    expect(sideRows(rows, r, 'left').map((x) => `${'  '.repeat(x.depth)}${rows[x.id]!.text}`)).toEqual(['A1', '  A1a', 'B'])
  })

  it('the common case: kept lines stay put, the rest move to a new pad in order', () => {
    const ctx = testCtx()
    const rows = pad('A\nB\n  B1\nC\nD', ctx)
    const s = sendTo(rows, none, [idOf(rows, 'B'), idOf(rows, 'D')], 'right')
    const res = freshStart(rows, ctx, null, s, 'Before today')
    expect(shape(scopePad(res.rows, null))).toBe('B\n  B1\nD')
    expect(shape(scopePad(res.rows, res.archiveId))).toBe('A\nC')
    expect(res.rows[res.archiveId]!.text).toBe('Before today')
    expect(res.moved).toBe(2)
    // B, B1 and D were not written: only the archived roots and the new pad changed.
    expect(changedRows(rows, res.rows).map((r) => r.text).sort()).toEqual(['A', 'Before today', 'C'])
  })

  it('a kept child under an archived parent comes up to the pad root; an archived child under a kept parent goes down', () => {
    const ctx = testCtx()
    const rows = pad('P\n  keep\n  drop\nQ\n  q1\n    deep', ctx)
    let s = sendTo(rows, none, [idOf(rows, 'keep')], 'right')
    s = sendTo(rows, s, [idOf(rows, 'Q')], 'right')
    s = sendTo(rows, s, [idOf(rows, 'q1')], 'left')
    s = sendTo(rows, s, [idOf(rows, 'deep')], 'right')
    const res = freshStart(rows, ctx, null, s, 'old')
    expect(shape(scopePad(res.rows, null))).toBe('keep\nQ\n  deep')
    expect(shape(scopePad(res.rows, res.archiveId))).toBe('P\n  drop\nq1')
    expect(res.moved).toBe(3)
  })

  it('works inside a second pad and leaves the other pads alone', () => {
    const { rows, ctx, w } = table()
    const s = sendTo(scopePad(rows, w), none, [idOf(rows, 'W2')], 'right')
    const res = freshStart(rows, ctx, w, s, 'Work, before')
    expect(shape(scopePad(res.rows, w))).toBe('W2\n  W2a')
    expect(shape(scopePad(res.rows, res.archiveId))).toBe('W1')
    expect(shape(scopePad(res.rows, null))).toBe('A\nB\n  B1\n  B2\nC')
    expect(listPads(res.rows).map((r) => r.text)).toEqual(['Work', 'Work, before'])
  })

  it('nothing kept: the whole pad is archived and the pad is left empty', () => {
    const ctx = testCtx()
    const rows = pad('A\nB', ctx)
    const res = freshStart(rows, ctx, null, none, 'all of it')
    expect(shape(scopePad(res.rows, null))).toBe('')
    expect(shape(scopePad(res.rows, res.archiveId))).toBe('A\nB')
  })
})

describe('fixed pads', () => {
  it('settling makes no pad and leaves the table as it is (the root is the Inbox, Today is a view)', () => {
    const { rows, ctx, w } = table()
    const out = settleFixedPads(rows, ctx)
    expect(out).toBe(rows)
    expect(shape(out)).toBe('A\nB\n  B1\n  B2\nC\n@Work\n  W1\n  W2\n    W2a')
    // An empty table stays empty: nothing to push on a first sync.
    const none = pad('', ctx)
    expect(settleFixedPads(none, ctx)).toBe(none)
    expect([...FIXED_PADS]).toEqual(['Today', 'Inbox'])
    expect(ROW_PADS).toEqual([])
    expect(fixedPadOf(out, null)).toBe('Inbox')
    expect(fixedPadOf(out, w)).toBeNull()
    expect([isFixedName(' today '), isFixedName('INBOX'), isFixedName('Work')]).toEqual([true, true, false])
  })

  it('Later is a pad no more: its name is still taken, and its row is alive and out of sight', () => {
    const ctx = testCtx()
    const made = createPad(pad('A', ctx), ctx, 'Later')
    const out = settleFixedPads(made.rows, ctx)
    expect([isFixedName('Later'), isFixedName(' later ')]).toEqual([true, true])
    expect(out[made.padId]!.deletedAt).toBeNull()
    expect(listPads(out).map((p) => p.text)).toEqual([])
    expect(fixedPadOf(out, made.padId)).toBeNull()
    expect(padCounts(out).has(made.padId)).toBe(false)
    // An empty Later is left as it is.
    expect(out[made.padId]).toBe(made.rows[made.padId])
  })

  it('a Today row is a pad no more either: its name is still taken, and its row is alive and out of sight', () => {
    const ctx = testCtx()
    const made = createPad(pad('A', ctx), ctx, 'Today')
    const out = settleFixedPads(made.rows, ctx)
    // An empty one is left as it is.
    expect(out).toBe(made.rows)
    expect([isLegacyName('Today'), isLegacyName(' today '), isLegacyName('Later'), isLegacyName('Inbox'), isLegacyName('Work')]).toEqual([true, true, true, false, false])
    expect(isLegacyPad(out[made.padId])).toBe(true)
    expect(isLegacyPad(out[idOf(out, 'A')])).toBe(false)
    expect(out[made.padId]!.deletedAt).toBeNull()
    expect(listPads(out)).toEqual([])
    expect(fixedPadOf(out, made.padId)).toBeNull()
    expect([...padCounts(out)]).toEqual([[null, 1]])
    // A row of that name that is no pad, or is under a line, is not one.
    expect(isLegacyPad({ ...out[made.padId]!, pad: false })).toBe(false)
    expect(isLegacyPad({ ...out[made.padId]!, parentId: idOf(out, 'A') })).toBe(false)
  })

  it('what is under a Today row goes to the top of the root, in order, given to the day; the row stays', () => {
    const ctx = testCtx()
    let rows = pad('A\nB', ctx)
    const legacy = createPad(rows, ctx, 'Today')
    const today = legacy.padId
    rows = legacy.rows
    const put = (text: string, parent: string, after: string | null, patch: Partial<NodeRow> = {}) => {
      const res = insertAt(rows, ctx, { parentId: parent, afterId: after }, text)
      rows = { ...res.rows, [res.newId]: { ...res.rows[res.newId]!, ...patch } }
      return res.newId
    }
    const plain = put('plain', today, null)
    const timed = put('timed', today, plain, { slot: '2026-11-28T09+2' })
    const parent = put('parent', today, timed)
    const sub = put('sub', parent, null)
    const out = settleFixedPads(rows, ctx, '2026-11-29')
    expect(shape(out)).toBe('plain\ntimed\nparent\n  sub\nA\nB\n@Today')
    expect([out[plain]!.parentId, out[timed]!.parentId, out[parent]!.parentId, out[sub]!.parentId]).toEqual([null, null, null, parent])
    // The plain line and the one with a sub item are the day's; the hours are kept; a sub
    // item gets nothing.
    expect([out[plain]!.slot, out[timed]!.slot, out[parent]!.slot, out[sub]!.slot]).toEqual(['2026-11-29', '2026-11-28T09+2', '2026-11-29', null])
    // The Inbox's own lines and the sub item are as they were.
    expect([out[idOf(out, 'A')], out[idOf(out, 'B')], out[sub]]).toEqual([rows[idOf(rows, 'A')], rows[idOf(rows, 'B')], rows[sub]])
    // The row stays, alive and empty, and is no pad to the app.
    expect(out[today]).toBe(rows[today])
    expect(out[today]!.deletedAt).toBeNull()
    expect(shape(scopePad(out, today))).toBe('')
    expect(listPads(out)).toEqual([])
    expect(shape(scopePad(out, null))).toBe('plain\ntimed\nparent\n  sub\nA\nB')
    // The moved lines are stamped, so they sync.
    expect(changedRows(rows, out).map((r) => r.text).sort()).toEqual(['parent', 'plain', 'timed'])
    expect(settleFixedPads(out, ctx, '2026-11-29')).toBe(out)
    expect(settleFixedPads(out, ctx, '2026-11-30')).toBe(out)
  })

  it('a drained line that is out on a boomerang gets no day, and with no day handed in the calendar\'s is used', () => {
    const ctx = testCtx()
    const legacy = createPad(pad('A', ctx), ctx, 'today')
    const plain = insertAt(legacy.rows, ctx, { parentId: legacy.padId, afterId: null }, 'plain')
    const away = insertAt(plain.rows, ctx, { parentId: legacy.padId, afterId: plain.newId }, 'away')
    const rows = { ...away.rows, [away.newId]: { ...away.rows[away.newId]!, due: '2026-12-01' } }
    // Stamped by a clock at noon, so the day is the same in every time zone the tests run in.
    const at = { ...ctx, now: () => '2026-10-28T12:00:00.000Z' }
    const out = settleFixedPads(rows, at)
    expect(out[plain.newId]).toMatchObject({ parentId: null, slot: todayKey(new Date('2026-10-28T12:00:00.000Z')) })
    expect(out[away.newId]).toMatchObject({ parentId: null, slot: null, due: '2026-12-01' })
    expect(settleFixedPads(out, at)).toBe(out)
  })

  it('what is under a Later row goes to the end of the root: a line that is out keeps its day, a plain line is sent out for a week', () => {
    const ctx = testCtx()
    let rows = pad('A\nB', ctx)
    const legacy = createPad(rows, ctx, 'Later')
    const later = legacy.padId
    rows = legacy.rows
    const put = (text: string, after: string | null, patch: Partial<NodeRow> = {}) => {
      const res = insertAt(rows, ctx, { parentId: later, afterId: after }, text)
      rows = { ...res.rows, [res.newId]: { ...res.rows[res.newId]!, ...patch } }
      return res.newId
    }
    const own = put('own', null, { slot: '2026-10-28T09', pinned: true })
    const sub = insertAt(rows, ctx, { parentId: own, afterId: null }, 'own1')
    rows = sub.rows
    const out1 = put('out', own, { due: '2026-12-01' })
    const tpl = put('tpl', out1, { due: '9999-12-31', repeat: '{"mode":"every","n":1,"unit":"w"}' })
    // Stamped by a clock at noon, so the day is the same in every time zone the tests run in.
    const at = { ...ctx, now: () => '2026-10-28T12:00:00.000Z' }
    const out = settleFixedPads(rows, at)
    expect(shape(out)).toBe('A\nB\n@Later\n>2026-11-04 own\n  own1\n>2026-12-01 out\n>9999-12-31 tpl')
    expect([out[own]!.parentId, out[out1]!.parentId, out[tpl]!.parentId]).toEqual([null, null, null])
    expect([out[own]!.slot, out[own]!.pinned]).toEqual([null, false])
    expect([out[sub.newId]!.parentId, out[sub.newId]!.due]).toEqual([own, null])
    expect(out[tpl]!.repeat).toBe(rows[tpl]!.repeat)
    // The row stays, alive and empty, and is no pad to the app.
    expect(out[later]!.deletedAt).toBeNull()
    expect(shape(scopePad(out, later))).toBe('')
    expect(listPads(out).map((p) => p.text)).toEqual([])
    // The Inbox does not count them, and its own view holds them under its lines.
    expect(shape(scopePad(out, null))).toBe('A\nB')
    expect(shape(scopePad(out, null, true))).toBe('A\nB\n>2026-11-04 own\n  own1\n>2026-12-01 out\n>9999-12-31 tpl')
    expect(settleFixedPads(out, at)).toBe(out)
  })

  it('a pad named Inbox is folded into the root, whatever the case, and every Today row is drained', () => {
    const ctx = testCtx()
    let rows = pad('loose', ctx)
    const mk = (name: string, line?: string) => {
      const made = createPad(rows, ctx, name)
      rows = made.rows
      if (line) rows = insertAt(rows, ctx, { parentId: made.padId, afterId: null }, line).rows
      return made.padId
    }
    mk('inbox', 'i1')
    const first = mk('Today', 't1')
    mk('Inbox', 'i2')
    const second = mk('today', 't2')
    rows = settleFixedPads(rows, ctx, '2026-11-29')
    // The Inbox pads' lines go to the end of the root; the Today rows' to its top.
    expect(shape(scopePad(rows, null)).split('\n').sort()).toEqual(['i1', 'i2', 'loose', 't1', 't2'])
    expect(shape(scopePad(rows, null)).endsWith('loose\ni1\ni2')).toBe(true)
    expect([rows[idOf(rows, 't1')]!.slot, rows[idOf(rows, 't2')]!.slot, rows[idOf(rows, 'i1')]!.slot]).toEqual(['2026-11-29', '2026-11-29', null])
    expect([rows[first]!.deletedAt, rows[second]!.deletedAt]).toEqual([null, null])
    expect(listPads(rows)).toEqual([])
    expect(Object.values(rows).filter((r) => r.deletedAt !== null).map((r) => r.text).sort()).toEqual(['Inbox', 'inbox'])
    expect(settleFixedPads(rows, ctx, '2026-11-29')).toBe(rows)
  })

  it('the pads move past one another, and a Today row kept out of sight is not a step on the way', () => {
    const ctx = testCtx()
    let rows = pad('', ctx)
    rows = createPad(rows, ctx, 'One').rows
    rows = createPad(rows, ctx, 'Today').rows
    rows = settleFixedPads(createPad(rows, ctx, 'Two').rows, ctx)
    const order = () => listPads(rows).map((p) => p.text)
    expect(order()).toEqual(['One', 'Two'])
    rows = movePad(rows, ctx, listPads(rows).find((p) => p.text === 'Two')!.id, -1)
    expect(order()).toEqual(['Two', 'One'])
    rows = movePad(rows, ctx, listPads(rows).find((p) => p.text === 'Two')!.id, 1)
    expect(order()).toEqual(['One', 'Two'])
  })
})

describe('a sub-pad opens as a screen', () => {
  it('scopes to what is under it, at any depth, and a row that is not listed scopes to nothing', () => {
    const t = table()
    const [w2, w2a] = [idOf(t.rows, 'W2'), idOf(t.rows, 'W2a')]
    expect(isScreen(t.rows, t.rows[t.w])).toBe(true)
    expect(isScreen(t.rows, t.rows[w2])).toBe(false)
    expect(scopePad(t.rows, w2)).toEqual({})
    let rows = setListed(t.rows, t.ctx, w2, true)
    expect(isScreen(rows, rows[w2])).toBe(true)
    expect(shape(scopePad(rows, w2))).toBe('W2a')
    expect(scopePad(rows, w2)[w2a]!.parentId).toBeNull()
    // In its pad it is still a line with its lines under it.
    expect(shape(scopePad(rows, t.w))).toBe('W1\nW2\n  W2a')
    rows = setListed(rows, t.ctx, w2a, true)
    expect(shape(scopePad(rows, w2a))).toBe('')
    expect(isScreen(rows, undefined)).toBe(false)
  })
})
