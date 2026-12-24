import { beforeEach, expect, it, vi } from 'vitest'
import { createMemoryStore } from '@hissypad/core'
import { configureLocalStore, getLocalStore } from './store'
import { configureWipe } from './account'
import { agentName, configureDevice, DEVICE_KEY, deviceDay, deviceRevoked, deviceSays, leaveDevice, myDevices, nameDevice, readDevices, signOutDevice, takeLeftNote } from './devices'

beforeEach(() => {
  configureLocalStore(createMemoryStore())
  configureWipe(null)
  configureDevice(null)
})

it('words what signed in, for a browser, an app and nothing known', () => {
  expect(agentName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36')).toBe('Chrome on Mac')
  expect(agentName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15')).toBe('Safari on Mac')
  expect(agentName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0')).toBe('Edge on Windows')
  expect(agentName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone')
  expect(agentName('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36')).toBe('Chrome on Android')
  expect(agentName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox on Linux')
  expect(agentName('HissyPad/12 CFNetwork/1568.200.51 Darwin/25.0.0')).toBe('An Apple device')
  expect(agentName('okhttp/4.12.0')).toBe('An Android device')
  expect(agentName('')).toBe('A device')
})

it('reads the list, naming a session that never named itself by what signed in', () => {
  const list = readDevices({ devices: [
    { id: 'a', name: ' iPhone ', agent: 'x', signed_in: '2026-12-20T03:00:00Z', seen: '2026-12-24T03:00:00Z', here: true },
    { id: 'b', name: null, agent: 'okhttp/4.12.0', signed_in: 'nonsense', seen: null, here: false },
    { name: 'no id' },
    null,
  ] })
  expect(list).toEqual([
    { id: 'a', name: 'iPhone', signedIn: Date.parse('2026-12-20T03:00:00Z'), seen: Date.parse('2026-12-24T03:00:00Z'), here: true },
    { id: 'b', name: 'An Android device', signedIn: null, seen: null, here: false },
  ])
  expect(readDevices(null)).toBeNull()
  expect(readDevices({ devices: 'no' })).toBeNull()
})

it('says a day as near as the server knows it', () => {
  const now = new Date(2026, 11, 24, 15).getTime()
  expect(deviceDay(new Date(2026, 11, 24, 1).getTime(), now)).toBe('today')
  expect(deviceDay(new Date(2026, 11, 23, 23).getTime(), now)).toBe('yesterday')
  expect(deviceDay(new Date(2026, 11, 2).getTime(), now)).toBe('2 Dec')
  expect(deviceDay(new Date(2025, 5, 9).getTime(), now)).toBe('9 Jun 2025')
  expect(deviceSays({ id: 'a', name: 'x', here: false, signedIn: new Date(2026, 11, 2).getTime(), seen: new Date(2026, 11, 24).getTime() }, now)).toBe('Signed in 2 Dec, last active today')
  expect(deviceSays({ id: 'a', name: 'x', here: false, signedIn: null, seen: null }, now)).toBe('')
})

it('asks the server for the list and to sign one out', async () => {
  const rpc = vi.fn(async (fn: string) => (fn === 'my_devices' ? { data: { devices: [{ id: 'a', name: 'iPhone' }] }, error: null } : { data: true, error: null }))
  expect((await myDevices({ rpc } as never))?.[0]?.name).toBe('iPhone')
  expect(await signOutDevice({ rpc } as never, 'a')).toBe('done')
  expect(rpc).toHaveBeenLastCalledWith('sign_out_device', { device: 'a' })
  expect(await signOutDevice({ rpc: async () => ({ data: false, error: null }) } as never, 'a')).toBe('gone')
  expect(await signOutDevice({ rpc: async () => ({ data: null, error: { message: 'no' } }) } as never, 'a')).toBe('failed')
  expect(await myDevices({ rpc: async () => { throw new Error('offline') } } as never)).toBeNull()
  expect(await myDevices(null)).toBeNull()
})

it('names its session and keeps the id, to ask about once it has no token', async () => {
  configureDevice({ name: () => 'Chrome on Mac', signOut: async () => {}, restart: () => {} })
  const rpc = vi.fn(async (_fn: string, _args?: unknown) => ({ data: 'sid-1' as unknown, error: null }))
  await nameDevice({ rpc } as never)
  expect(rpc).toHaveBeenCalledWith('name_device', { name: 'Chrome on Mac' })
  expect(await getLocalStore().getMeta(DEVICE_KEY)).toBe('sid-1')

  // Signed in, the server reads the session off the token.
  rpc.mockResolvedValueOnce({ data: true, error: null })
  expect(await deviceRevoked({ rpc } as never, true)).toBe(true)
  expect(rpc).toHaveBeenLastCalledWith('session_revoked')

  // Signed out, it asks by the id it kept. A no is an ordinary sign-out, asked about once.
  rpc.mockResolvedValueOnce({ data: true, error: null })
  expect(await deviceRevoked({ rpc } as never, false)).toBe(true)
  expect(rpc).toHaveBeenLastCalledWith('session_revoked', { device: 'sid-1' })
  rpc.mockResolvedValueOnce({ data: false, error: null })
  expect(await deviceRevoked({ rpc } as never, false)).toBe(false)
  const calls = rpc.mock.calls.length
  expect(await deviceRevoked({ rpc } as never, false)).toBe(false)
  expect(rpc.mock.calls.length).toBe(calls)
})

it('empties nothing on a doubt: an error, no answer, a server from before', async () => {
  await getLocalStore().setMeta(DEVICE_KEY, 'sid-1')
  for (const signedIn of [true, false]) {
    expect(await deviceRevoked({ rpc: async () => ({ data: null, error: { message: 'no such function' } }) } as never, signedIn)).toBe(false)
    expect(await deviceRevoked({ rpc: async () => ({ data: 'true', error: null }) } as never, signedIn)).toBe(false)
    expect(await deviceRevoked({ rpc: async () => { throw new Error('offline') } } as never, signedIn)).toBe(false)
  }
  // It is still asked about the next time: the id is kept until the server says no.
  expect(await getLocalStore().getMeta(DEVICE_KEY)).toBe('sid-1')
})

it('a device that leaves signs out, is emptied, starts again, and says why once', async () => {
  const did: string[] = []
  configureWipe(async () => { did.push('wipe') })
  configureDevice({ name: () => 'x', signOut: async () => { did.push('signOut'); throw new Error('the session is gone') }, restart: () => did.push('restart') })
  await leaveDevice(true)
  expect(did).toEqual(['signOut', 'wipe', 'restart'])
  expect(await takeLeftNote()).toBe(true)
  expect(await takeLeftNote()).toBe(false)
  // Signed out from its own row: nothing to explain afterwards.
  await leaveDevice(false)
  expect(await takeLeftNote()).toBe(false)
})
