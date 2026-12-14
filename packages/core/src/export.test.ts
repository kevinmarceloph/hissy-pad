import { describe, expect, it } from 'vitest'
import { exportJson, exportName, exportText } from './export'
import { FOREVER } from './boomerang'
import { idOf, pad } from './testing'
import type { NodeRow, Rows } from './types'

function sample(): Rows {
  // (A table is never changed in place: buildIndex keeps one index per table.)
  let rows: Rows = pad('- Buy milk\n  - oat\n- Call mum\n- Work\n  - Ship it\n- Out\n- Weekly\n- Gone')
  const set = (text: string, patch: Partial<NodeRow>) => {
    const id = idOf(rows, text)
    rows = { ...rows, [id]: { ...rows[id]!, ...patch } }
  }
  set('Work', { pad: true })
  set('Call mum', { done: true })
  set('Out', { due: '2026-12-10' })
  set('Weekly', { due: FOREVER, repeat: '{"every":"week"}' })
  set('Gone', { deletedAt: '2026-12-01T00:00:00.000Z' })
  return rows
}

describe('exportText', () => {
  it('lists the Inbox first, then each pad, with what is out and what repeats', () => {
    expect(exportText(sample(), '2026-12-08')).toBe(
      [
        'HissyPad export, 2026-12-08',
        '',
        '# Inbox',
        '',
        '- Buy milk',
        '  - oat',
        '- Call mum (done)',
        '',
        'Later:',
        '  - Out (back 2026-12-10)',
        '',
        'Recurring:',
        '  - Weekly',
        '',
        '# Work',
        '',
        '- Ship it',
        '',
      ].join('\n'),
    )
  })

  it('says a pad with nothing in it is empty', () => {
    const rows = pad('- Empty')
    const id = idOf(rows, 'Empty')
    expect(exportText({ ...rows, [id]: { ...rows[id]!, pad: true } }, '2026-12-08')).toContain('# Inbox\n\n(empty)\n\n# Empty\n\n(empty)')
  })
})

describe('exportJson', () => {
  it('keeps every row, archived and deleted ones too, and the hours as given', () => {
    const rows = sample()
    const hours = { entries: [], flags: [{ id: 'f1' }], settings: [{ key: 'dayStart', value: '6', updatedAt: 1 }] }
    const file = JSON.parse(exportJson(rows, hours, new Date('2026-12-08T10:00:00Z')))
    expect(file.app).toBe('HissyPad')
    expect(file.version).toBe(1)
    expect(file.exportedAt).toBe('2026-12-08T10:00:00.000Z')
    expect(file.nodes).toHaveLength(Object.keys(rows).length)
    expect(file.nodes.find((n: { text: string }) => n.text === 'Gone').deletedAt).not.toBeNull()
    expect(file.hours).toEqual(hours)
  })
})

describe('exportName', () => {
  it('names the files by the day', () => {
    expect(exportName('2026-12-08', 'json')).toBe('hissypad-2026-12-08.json')
  })
})
