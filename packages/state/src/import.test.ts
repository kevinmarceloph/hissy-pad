import { beforeEach, describe, expect, it } from 'vitest'
import { isPadNode, parseBookmarks } from '@hissypad/core'
import { loadPad, usePad } from './store'
import { undo } from './history'
import { cmdImportBookmarks, freePadName } from './import'
import { cmdNewPad } from './pads'
import { resetStore, tableShape } from './testing'

const FILE = `<DL><p>
  <DT><H3>Bar</H3>
  <DL><p>
    <DT><A HREF="https://a.test/">A</A>
    <DT><H3>Deep</H3>
    <DL><p>
      <DT><A HREF="https://b.test/">B</A>
    </DL><p>
  </DL><p>
  <DT><A HREF="https://c.test/">C</A>
</DL><p>`

describe('importing bookmarks', () => {
  beforeEach(async () => {
    resetStore('A\nB')
    await loadPad()
  })

  it('makes a pad of their own, opens it, and leaves the Inbox alone', () => {
    const made = cmdImportBookmarks('Bookmarks', parseBookmarks(FILE))!
    const { all, padId, rows } = usePad.getState()
    expect(made.name).toBe('Bookmarks')
    expect(padId).toBe(made.padId)
    expect(isPadNode(all[made.padId])).toBe(true)
    const texts = Object.values(rows).map((r) => r.text)
    expect(texts).toEqual(expect.arrayContaining(['Bar', 'A https://a.test/', 'Deep', 'B https://b.test/', 'C https://c.test/']))
    expect(texts).toHaveLength(5)
    // A folder inside a folder starts folded; a top-level one is open.
    const byText = (t: string) => Object.values(rows).find((r) => r.text === t)!
    expect(byText('Deep').collapsed).toBe(true)
    expect(byText('Bar').collapsed).toBe(false)
    expect(byText('A https://a.test/').parentId).toBe(byText('Bar').id)
    expect(all[byText('C https://c.test/').id]!.parentId).toBe(made.padId)
    expect(tableShape()).toContain('A\nB')
  })

  it('is one undo', () => {
    const before = Object.keys(usePad.getState().all).length
    cmdImportBookmarks('Bookmarks', parseBookmarks(FILE))
    undo()
    const live = Object.values(usePad.getState().all).filter((r) => r.deletedAt === null)
    expect(live).toHaveLength(before)
  })

  it('takes a name that is free', () => {
    cmdNewPad('Bookmarks')
    const { all } = usePad.getState()
    expect(freePadName(all, 'Bookmarks')).toBe('Bookmarks 2')
    expect(freePadName(all, '  ')).toBe('Bookmarks 2')
    expect(freePadName(all, 'Inbox')).toBe('Inbox 2')
    expect(freePadName(all, 'Links')).toBe('Links')
  })

  it('does nothing for a file with no bookmarks', () => {
    expect(cmdImportBookmarks('Bookmarks', parseBookmarks('<p>nothing</p>'))).toBeNull()
    expect(tableShape()).toBe('A\nB')
  })
})
