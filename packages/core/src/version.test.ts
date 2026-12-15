import { describe, expect, it } from 'vitest'
import { blockFor, blockSaid, dataHeaders, dataSaid, DATA_VERSION, readFloor, versionBefore, type ClientBuild } from './version'
import { deliverRepeats, formatRepeat, keepUnread, makeRepeat, parseRepeat, repeatNewer, setRepeat, settleRepeats, stopRepeat, unread } from './repeat'
import { remove } from './ops'
import { settleFixedPads } from './pads'
import { idOf, pad, testCtx } from './testing'
import { changedRows } from './sync/store'
import type { Rows } from './types'

const phone: ClientBuild = { platform: 'ios', native: '0.2.0' }
const web: ClientBuild = { platform: 'web', native: null }

describe('what a build says and what the server asks', () => {
  it('says its data version in the header supabase-js sends anyway', () => {
    expect(dataSaid(3)).toBe('hissypad-data/3')
    expect(dataHeaders()).toEqual({ 'X-Client-Info': `hissypad-data/${DATA_VERSION}` })
  })

  it('orders versions by their numbers, not their letters', () => {
    expect(versionBefore('0.2.0', '0.10.0')).toBe(true)
    expect(versionBefore('0.2', '0.2.0')).toBe(false)
    expect(versionBefore('1.0.0', '0.9.9')).toBe(false)
    expect(versionBefore('soon', '1.0.0')).toBe(false)
    expect(versionBefore('1.0.0', '')).toBe(false)
  })

  it('reads the floor, leaving out what is not a version', () => {
    expect(readFloor({ data: 2, ios: '0.3.0', mac: 'new', web: '9' })).toEqual({ data: 2, native: { ios: '0.3.0' } })
    expect(readFloor({})).toEqual({ data: 1, native: {} })
    expect(readFloor({ data: 'lots' })).toEqual({ data: 1, native: {} })
    expect(readFloor(null)).toBeNull()
    expect(readFloor([2])).toBeNull()
  })

  it('holds back a build under the floor, the app before the bundle', () => {
    expect(blockFor(null, phone)).toBeNull()
    expect(blockFor(readFloor({ data: DATA_VERSION, ios: '0.2.0' }), phone)).toBeNull()
    expect(blockFor(readFloor({ data: DATA_VERSION + 1 }), phone)).toEqual({ why: 'data' })
    expect(blockFor(readFloor({ data: DATA_VERSION + 1, ios: '0.3.0' }), phone)).toEqual({ why: 'native', needs: '0.3.0' })
    expect(blockFor(readFloor({ ios: '0.3.0' }), { platform: 'android', native: '0.2.0' })).toBeNull()
    // A development build has no version, and a browser no app around it.
    expect(blockFor(readFloor({ ios: '0.3.0' }), { platform: 'ios', native: null })).toBeNull()
    expect(blockFor(readFloor({ data: DATA_VERSION + 1 }), web)).toEqual({ why: 'data' })
  })

  it('says what is needed, and that nothing typed is lost', () => {
    const native = blockSaid({ why: 'native', needs: '0.3.0' }, phone, false)
    expect(native.title).toBe('HissyPad needs a new version')
    expect(native.body).toContain('0.3.0')
    expect(native.body).toContain('Nothing typed here is lost')
    expect(blockSaid({ why: 'data' }, phone, true).title).toBe('Updating HissyPad…')
    expect(blockSaid({ why: 'data' }, web, false).action).toBe('Reload')
    expect(blockSaid({ why: 'data' }, { platform: 'mac', native: '0.4.0' }, false).body).toContain('Quit HissyPad')
  })
})

describe('a rule from a later build', () => {
  const TODAY = '2026-12-01'
  function made() {
    const ctx = testCtx()
    const rows = settleFixedPads(pad('review\n  notes\nother', ctx), ctx)
    const { rows: out, templateId } = makeRepeat(rows, ctx, idOf(rows, 'review'), { mode: 'every', n: 1, unit: 'm', keep: 'reuse' }, TODAY, 0)
    // The template's rule as a build after this one would write it.
    const later = JSON.stringify({ ...JSON.parse(out[templateId]!.repeat!), every: 'full moon', v: DATA_VERSION + 1 })
    const all: Rows = { ...out, [templateId]: { ...out[templateId]!, repeat: later } }
    return { ctx, all, templateId, later }
  }

  it('says the version it needs only when it uses something new', () => {
    const plain = parseRepeat(JSON.stringify({ mode: 'every', n: 1, unit: 'm', keep: 'reuse', on: [], from: TODAY, next: TODAY, slot: null, at: TODAY }))!
    expect(formatRepeat(plain)).not.toContain('"v"')
    expect(JSON.parse(formatRepeat({ ...plain, weeks: [3], days: [2] })).v).toBe(2)
    expect(parseRepeat(formatRepeat({ ...plain, weeks: [3], days: [2] }))).toMatchObject({ weeks: [3], days: [2] })
  })

  it('is no rule here, and is known for what it is', () => {
    const { all, templateId, later } = made()
    expect(repeatNewer(later)).toBe(true)
    expect(repeatNewer(later, DATA_VERSION + 1)).toBe(false)
    expect(repeatNewer('{"mode":"every"}')).toBe(false)
    expect(repeatNewer('not "v" json')).toBe(false)
    expect(parseRepeat(later)).toBeNull()
    expect(unread(all[templateId])).toBe(true)
  })

  it('is left as it is by everything that writes a rule or makes lines from one', () => {
    const { ctx, all, templateId } = made()
    expect(settleRepeats(all, ctx)).toBe(all)
    expect(settleRepeats(all, ctx, [templateId])).toBe(all)
    expect(stopRepeat(all, ctx, templateId)).toBe(all)
    expect(setRepeat(all, ctx, templateId, { mode: 'every', n: 2, unit: 'w', keep: 'reuse' }, TODAY)).toBe(all)
    expect(makeRepeat(all, ctx, templateId, { mode: 'every', n: 2, unit: 'w', keep: 'reuse' }, TODAY, 0).rows).toBe(all)
    const after = deliverRepeats(all, ctx, '2027-06-01', 0)
    expect(after[templateId]).toBe(all[templateId])
    expect(Object.keys(after).length).toBe(Object.keys(all).length)
  })

  it('keeps its line, and the lines under it, whatever an edit did', () => {
    const { ctx, all, templateId } = made()
    const notes = Object.values(all).find((r) => r.parentId === templateId)!
    const other = idOf(all, 'other')
    // Its words are changed, it is removed with what is under it, and another line is too.
    let edited: Rows = { ...all, [templateId]: { ...all[templateId]!, text: 'changed', updatedAt: ctx.now() } }
    edited = remove(edited, ctx, [templateId, other])
    const kept = keepUnread(all, edited, changedRows(all, edited))
    expect(kept[templateId]).toBe(all[templateId])
    expect(kept[notes.id]).toBe(all[notes.id])
    expect(kept[other]!.deletedAt).not.toBeNull()
    // Words changed under it are an edit like any other.
    const typed: Rows = { ...all, [notes.id]: { ...notes, text: 'more notes', updatedAt: ctx.now() } }
    expect(keepUnread(all, typed, changedRows(all, typed))).toBe(typed)
  })
})
