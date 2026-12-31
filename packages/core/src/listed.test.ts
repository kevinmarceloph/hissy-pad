import { describe, expect, it } from 'vitest'
import { pad, testCtx } from './testing'
import { isListed } from './listed'
import { createPad, padToLine, setListed } from './pads'
import { insertAt, remove, setKind } from './ops'
import { fromWire, toWire } from './sync/wire'
import { normalizeRow, type Rows } from './types'

// Rows as a build from before left them, with nothing said of being listed: the Inbox with a
// header and a line under it, and a pad with a header, a line under that header and a header
// under that line.
function table() {
  const ctx = testCtx()
  let rows: Rows = pad('A', ctx)
  const add = (parentId: string | null, text: string, header = false) => {
    const res = insertAt(rows, ctx, { parentId, afterId: null }, text)
    rows = header ? setKind(res.rows, ctx, [res.newId], 'header') : res.rows
    return res.newId
  }
  const made = createPad(rows, ctx, 'Work')
  rows = made.rows
  const ids = { work: made.padId, inboxHead: add(null, 'Someday', true), clients: add(made.padId, 'Clients', true), line: '', deep: '' }
  ids.line = add(ids.clients, 'call')
  ids.deep = add(ids.line, 'notes', true)
  rows = Object.fromEntries(Object.values(rows).map((r) => [r.id, { ...r, listed: null }]))
  return { ctx, rows, ids }
}
const listed = (rows: Rows) => Object.values(rows).filter((r) => isListed(rows, r)).map((r) => r.text).sort()

describe('listed', () => {
  it('a row from before says nothing, and what is said goes over the wire', () => {
    expect(normalizeRow({ id: 'x' }).listed).toBeNull()
    for (const said of [true, false, null]) {
      const row = { ...normalizeRow({ id: 'x' }), listed: said }
      expect(toWire(row).listed).toBe(said)
      expect(fromWire(toWire(row)).row.listed).toBe(said)
    }
    const { listed: _gone, ...old } = toWire({ ...normalizeRow({ id: 'x' }), listed: true })
    expect(fromWire(old).row.listed).toBeNull()
  })

  it('with nothing said, every pad and every top-level header is listed, and nothing else', () => {
    const t = table()
    expect(Object.values(t.rows).every((r) => r.listed === null)).toBe(true)
    expect(listed(t.rows)).toEqual(['Clients', 'Someday', 'Work'])
  })

  it('what a row says wins over what it is', () => {
    const t = table()
    const rows = { ...t.rows, [t.ids.clients]: { ...t.rows[t.ids.clients]!, listed: false }, [t.ids.deep]: { ...t.rows[t.ids.deep]!, listed: true } }
    expect(listed(rows)).toEqual(['Someday', 'Work', 'notes'])
  })

  it('a header from before turned back, and a pad folded into another place, are no longer listed', () => {
    const t = table()
    let rows = setKind(t.rows, t.ctx, [t.ids.inboxHead], 'plain')
    expect(isListed(rows, rows[t.ids.inboxHead])).toBe(false)
    // Work goes under the Inbox as a line: its header is two levels down and no sub-pad any more.
    rows = padToLine(rows, t.ctx, t.ids.work, { padId: null, subId: null })!
    expect(listed(rows)).toEqual([])
    // A pad made by this build says it is listed, and says it is not once it is folded.
    const made = createPad(rows, t.ctx, 'Play')
    expect(made.rows[made.padId]!.listed).toBe(true)
    expect(padToLine(made.rows, t.ctx, made.padId, { padId: null, subId: null })![made.padId]!.listed).toBe(false)
  })

  it('a line that is listed is, where it is, and a pad stays listed whatever its row says', () => {
    const t = table()
    const rows = setListed(t.rows, t.ctx, t.ids.line, true)
    expect(listed(rows)).toEqual(['Clients', 'Someday', 'Work', 'call'])
    const odd = { ...rows, [t.ids.work]: { ...rows[t.ids.work]!, listed: false } }
    expect(isListed(odd, odd[t.ids.work])).toBe(true)
  })

  it('the pad rows of before and a row out of the pads are not listed', () => {
    const t = table()
    const today = createPad(t.rows, t.ctx, 'Today')
    expect(isListed(today.rows, today.rows[today.padId])).toBe(false)
    const rows = remove(t.rows, t.ctx, [t.ids.work])
    expect(isListed(rows, rows[t.ids.work])).toBe(false)
    expect(isListed(rows, undefined)).toBe(false)
  })
})
