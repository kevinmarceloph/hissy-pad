import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cmdDeleteAccount, configureWipe, deleteConfirmed } from './account'

const client = (error: { message: string } | null) => {
  const rpc = vi.fn(async () => ({ data: null, error }))
  const signOut = vi.fn(async () => ({ error: null }))
  return { c: { rpc, auth: { signOut } } as unknown as SupabaseClient, rpc, signOut }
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
