// The Archive as a view of the store, and delete as its own thing (2026-12-01).
import { beforeEach, describe, expect, it } from 'vitest'
import { createPad, idOf, moveToPad, scopePad, shape } from '@hissypad/core'
import { resetStore } from './testing'
import { applyAll, archiveOnScreen, archiveShown, clock, loadPad, openArchive, openPad, openToday, setArchiveOlder, usePad } from './store'
import { undo } from './history'
import { edit, select } from './selection'
import { cmdAddBelow, cmdDeleteSelection, cmdEnter, cmdIndent, cmdMove, cmdSetText, cmdToggleDone, cmdTrashSelection, cmdBackspaceAtStart } from './commands'
import { cmdMoveTo } from './pads'
import { lineAbilities, lineActions } from './actions'
import { archiveLines } from './archive'
import { cmdOpenArchiveHit, search } from './search'
import { cmdSetSlot } from './hours/slots'
import { cmdBoomerang } from './boomerang'

const all = () => usePad.getState().all
const view = () => shape(usePad.getState().rows)
const inbox = () => shape(scopePad(all(), null))
// By text, archived rows included (core's idOf only sees live ones).
const id = (t: string) => Object.values(all()).find((r) => r.text === t)?.id ?? idOf(all(), t)
const row = (t: string) => all()[id(t)]!
const skip = (ms: number) => clock.observe(new Date(Date.parse(clock.last()) + ms).toISOString())
const pick = (...texts: string[]) => {
  const ids = texts.map(id)
  select(ids, ids[0]!)
}
const archive = (...texts: string[]) => {
  pick(...texts)
  cmdDeleteSelection()
}
const deleted = () => archiveLines().map((l) => `${'  '.repeat(l.depth)}${l.row.text}`)

beforeEach(async () => {
  resetStore('A\nB\n  B1\n  B2\nC\nD')
  await loadPad()
})

describe('archive and delete are two things', () => {
  it('Archive keeps a line out of the pad and out of Deleted; Delete puts it under Deleted and nowhere else', () => {
    archive('A')
    pick('C')
    cmdTrashSelection()
    expect(inbox()).toBe('B\n  B1\n  B2\nD')
    expect(row('A')).toMatchObject({ trashed: false })
    expect(row('C')).toMatchObject({ trashed: true })
    expect(row('C').deletedAt).not.toBeNull()
    expect(deleted()).toEqual(['C'])
    openArchive()
    expect(view()).toBe('A')
  })

  it('a deleted line takes what is under it, and undo brings it all back', () => {
    pick('B')
    cmdTrashSelection()
    expect(deleted()).toEqual(['B', '  B1', '  B2'])
    undo()
    expect(inbox()).toBe('A\nB\n  B1\n  B2\nC\nD')
    expect(row('B1').trashed).toBe(false)
  })

  it('Search finds archived lines when asked, never deleted ones', () => {
    archive('A')
    pick('C')
    cmdTrashSelection()
    const texts = (archived: boolean | 'only') => search(all(), 'a', null, undefined, archived).groups.flatMap((g) => g.hits.map((h) => all()[h.id]!.text))
    expect(search(all(), 'c', null, undefined, true).total).toBe(0)
    expect(texts(true)).toContain('A')
    expect(texts('only')).toEqual(['A'])
    expect(texts(false)).not.toContain('A')
  })

  it('a line folded into the one above is deleted, not archived', () => {
    edit(id('C'), 0)
    cmdBackspaceAtStart(id('C'))
    expect(inbox()).toBe('A\nB\n  B1\n  B2C\nD')
    openArchive()
    expect(view()).toBe('')
  })

  it('the toolbar has Archive on the bar and Delete under More, and the Archive has no Archive', () => {
    const can = lineAbilities(usePad.getState().rows, [id('A')])
    const acts = lineActions(can)
    expect(acts.find((a) => a.id === 'delete')).toMatchObject({ label: 'Archive' })
    expect(acts.find((a) => a.id === 'trash')).toMatchObject({ label: 'Delete', more: true })
    archive('A')
    openArchive()
    const there = lineActions(lineAbilities(usePad.getState().rows, [id('A')]))
    expect(there.some((a) => a.id === 'delete')).toBe(false)
    expect(there.some((a) => a.id === 'trash')).toBe(true)
  })
})

describe('the Archive as a view', () => {
  beforeEach(() => {
    archive('B')
    skip(5000)
    archive('D')
    openArchive()
  })

  it('lists the archived lines alive, the newest archive first, each with what went with it', () => {
    expect(archiveShown()).toBe(true)
    expect(view()).toBe('D\nB\n  B1\n  B2')
    const v = archiveOnScreen()!
    expect(v.tops.map((t) => all()[t]!.text)).toEqual(['D', 'B'])
    expect(v.sources.get(id('B'))).toEqual({ padId: null, live: true })
  })

  it('a line is edited where it is: its words and its state change, and it stays archived', () => {
    cmdSetText(id('B1'), 'B1 edited')
    pick('B')
    cmdToggleDone()
    expect(view()).toBe('D\n~B\n  B1 edited\n  B2')
    expect(row('B')).toMatchObject({ done: true, trashed: false })
    expect(row('B').deletedAt).not.toBeNull()
    expect(row('B1 edited').deletedAt).toBe(row('B').deletedAt)
    expect(inbox()).toBe('A\nC')
  })

  it('nothing moves: the toolbar says so, and a move that is tried is not kept', () => {
    const can = lineAbilities(usePad.getState().rows, [id('B2')])
    expect(can).toMatchObject({ archive: true, indent: false, dedent: false, up: false, down: false, pads: false })
    const before = all()
    pick('B2')
    cmdIndent()
    cmdMove('up')
    pick('B')
    cmdMove('up')
    expect(all()).toBe(before)
    expect(view()).toBe('D\nB\n  B1\n  B2')
  })

  it('a line typed there is archived with the line it was made beside', () => {
    edit(id('B1'), 2)
    cmdEnter(id('B1'), 2)
    cmdSetText(usePad.getState().editing!.id, 'B1b')
    expect(view()).toBe('D\nB\n  B1\n  B1b\n  B2')
    expect(row('B1b').deletedAt).toBe(row('B').deletedAt)
    pick('D')
    cmdAddBelow()
    cmdSetText(usePad.getState().editing!.id, 'D2')
    expect(row('D2')).toMatchObject({ parentId: null, trashed: false })
    expect(row('D2').deletedAt).toBe(row('D').deletedAt)
    expect(view()).toBe('D\nD2\nB\n  B1\n  B1b\n  B2')
    expect(inbox()).toBe('A\nC')
  })

  it('a line whose words are all taken out stays while it is typed in', () => {
    edit(id('D'), 0)
    const d = id('D')
    cmdSetText(d, '')
    expect(d in usePad.getState().rows).toBe(true)
  })

  it('removing a line there deletes it', () => {
    pick('B1')
    cmdDeleteSelection()
    expect(view()).toBe('D\nB\n  B2')
    expect(row('B1')).toMatchObject({ trashed: true })
    expect(deleted()).toEqual(['B1'])
    // Nothing was made to fill the gap, and the pad is as it was.
    pick('D', 'B')
    cmdTrashSelection()
    expect(view()).toBe('')
    expect(inbox()).toBe('A\nC')
  })

  it('moving a line to a pad takes it out of the Archive, with what went with it; undo puts it back', () => {
    let work = ''
    applyAll((rows, ctx) => {
      const res = createPad(rows, ctx, 'Work')
      work = res.padId
      return moveToPad(res.rows, ctx, [id('C')], res.padId)
    })
    pick('B')
    expect(cmdMoveTo({ padId: work, subId: null })).toBe(3)
    expect(view()).toBe('D')
    expect(shape(scopePad(all(), work))).toBe('B\n  B1\n  B2\nC')
    expect(row('B1').deletedAt).toBeNull()
    expect(usePad.getState().selection).toEqual([])
    undo()
    expect(view()).toBe('D\nB\n  B1\n  B2')
  })

  it('moving a line to the pad it came from works too (the Inbox is open under the Archive)', () => {
    pick('D')
    expect(cmdMoveTo({ padId: null, subId: null })).toBe(1)
    expect(inbox()).toBe('D\nA\nC')
  })

  it('a line given a day leaves the Archive for the top of its pad, with the day', () => {
    cmdSetSlot('2026-12-01', [id('D')])
    expect(view()).toBe('B\n  B1\n  B2')
    expect(row('D')).toMatchObject({ deletedAt: null, slot: '2026-12-01', parentId: null })
  })

  it('a line sent to Later leaves the Archive too', () => {
    expect(cmdBoomerang('2027-01-05', [id('D')])).toBe(1)
    expect(row('D')).toMatchObject({ deletedAt: null, due: '2027-01-05' })
    expect(view()).toBe('B\n  B1\n  B2')
  })

  it('opening a pad or Today ends it', () => {
    openPad(null)
    expect(archiveShown()).toBe(false)
    expect(view()).toBe('A\nC')
    openArchive()
    openToday()
    expect(usePad.getState().archive).toBe(false)
  })

  it('opens on its last 30 days, with the older archives behind a switch', () => {
    // An archive from long ago, written as a sync would bring it.
    const old = '2026-01-05T00:00:00.000Z'
    applyAll((rows) => ({ ...rows, [id('A')]: { ...rows[id('A')]!, deletedAt: old, updatedAt: clock.tick() } }))
    expect(view()).toBe('D\nB\n  B1\n  B2')
    expect(archiveOnScreen()!.older).toBe(true)
    setArchiveOlder(true)
    expect(view()).toBe('D\nB\n  B1\n  B2\nA')
    // A hit from Search opens the Archive on the line, older or not.
    openPad(null)
    expect(cmdOpenArchiveHit(id('A'))).toBe(true)
    expect(archiveShown()).toBe(true)
    expect(usePad.getState().selection).toEqual([id('A')])
  })
})
