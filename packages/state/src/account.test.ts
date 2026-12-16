import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CANCEL_FAILED, cmdDeleteAccount, configureWipe, deleteConfirmed } from './account'

// `sub`: the account's own subscriptions row as the server answers it; `paddle`: what the
// function answers to { cancel: true }.
const client = (error: { message: string } | null, sub: { data: unknown; error: unknown } = { data: null, error: null }, paddle: { data: unknown; error: unknown } = { data: { cancelled: 'now' }, error: null }) => {
  const rpc = vi.fn(async () => ({ data: null, error }))
  const signOut = vi.fn(async () => ({ error: null }))
  const invoke = vi.fn(async () => paddle)
  const from = vi.fn(() => ({ select: () => ({ maybeSingle: async () => sub }) }))
  return { c: { rpc, from, functions: { invoke }, auth: { signOut } } as unknown as SupabaseClient, rpc, signOut, invoke }
}

describe('cmdDeleteAccount', () => {
  it('asks the server, then signs out and empties the device, in that order', async () => {
    const order: string[] = []
    const { c, rpc } = client(null)
    rpc.mockImplementation(async () => (order.push('rpc'), { data: null, error: null }))
    configureWipe(async () => void order.push('wipe'))
    const out = await cmdDeleteAccount(c, async () => order.push('signOut'))
    expect(out).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith('delete_my_account')
    expect(order).toEqual(['rpc', 'signOut', 'wipe'])
    configureWipe(null)
  })

  it('keeps everything when the server says no', async () => {
    const wipe = vi.fn(async () => {})
    configureWipe(wipe)
    const signOut = vi.fn(async () => {})
    const out = await cmdDeleteAccount(client({ message: 'Not signed in' }).c, signOut)
    expect(out).toEqual({ ok: false, error: 'Not signed in' })
    expect(signOut).not.toHaveBeenCalled()
    expect(wipe).not.toHaveBeenCalled()
    configureWipe(null)
  })

  it('still empties the device when the app sign-out fails (the user is gone)', async () => {
    const wipe = vi.fn(async () => {})
    configureWipe(wipe)
    const { c, signOut } = client(null)
    const out = await cmdDeleteAccount(c, async () => { throw new Error('user not found') })
    expect(out.ok).toBe(true)
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(wipe).toHaveBeenCalled()
    configureWipe(null)
  })

  it('cancels a subscription at Paddle before the account goes', async () => {
    const order: string[] = []
    const { c, rpc, invoke } = client(null, { data: { status: 'active' }, error: null })
    invoke.mockImplementation(async () => (order.push('cancel'), { data: { cancelled: 'now' }, error: null }))
    rpc.mockImplementation(async () => (order.push('rpc'), { data: null, error: null }))
    expect(await cmdDeleteAccount(c, async () => {})).toEqual({ ok: true })
    expect(invoke).toHaveBeenCalledWith('paddle', { method: 'POST', body: { cancel: true } })
    expect(order).toEqual(['cancel', 'rpc'])
  })

  it('asks Paddle nothing for an account with no subscription, or a cancelled one', async () => {
    for (const data of [null, { status: 'canceled' }]) {
      const { c, rpc, invoke } = client(null, { data, error: null })
      expect((await cmdDeleteAccount(c, async () => {})).ok).toBe(true)
      expect(invoke).not.toHaveBeenCalled()
      expect(rpc).toHaveBeenCalledWith('delete_my_account')
    }
  })

  it('deletes nothing when the subscription could not be cancelled or read', async () => {
    const cases = [
      client(null, { data: { status: 'past_due' }, error: null }, { data: null, error: { message: '502' } }),
      client(null, { data: { status: 'paused' }, error: null }, { data: { url: 'x' }, error: null }),
      client(null, { data: null, error: { message: 'offline' } }),
    ]
    for (const { c, rpc } of cases) {
      expect(await cmdDeleteAccount(c, async () => {})).toEqual({ ok: false, error: CANCEL_FAILED })
      expect(rpc).not.toHaveBeenCalled()
    }
  })

  it('says so with no server', async () => {
    expect((await cmdDeleteAccount(null, async () => {})).ok).toBe(false)
  })
})

describe('deleteConfirmed', () => {
  it('takes the word in any case, with spaces around it', () => {
    expect(deleteConfirmed(' Delete ')).toBe(true)
    expect(deleteConfirmed('del')).toBe(false)
  })
})
