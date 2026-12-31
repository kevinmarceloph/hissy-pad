import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DevicesDialog } from './Devices'

const now = new Date().toISOString()
const devices = [
  { id: 's1', name: 'Chrome on Mac', agent: '', signed_in: now, seen: now, here: true },
  { id: 's2', name: 'iPhone', agent: '', signed_in: now, seen: now, here: false },
  { id: 's3', name: null, agent: 'okhttp/4.12.0', signed_in: now, seen: now, here: false },
]

it('Settings > Devices lists where the account is signed in and signs one out after asking', async () => {
  let list = devices
  const rpc = vi.fn(async (fn: string) => {
    if (fn === 'my_devices') return { data: { devices: list }, error: null }
    list = list.filter((d) => d.id !== 's2')
    return { data: true, error: null }
  })
  const leave = vi.fn(async () => {})
  await act(async () => { render(<DevicesDialog onClose={() => {}} client={{ rpc } as never} leave={leave} />) })
  const items = screen.getAllByRole('listitem')
  expect(items.map((li) => li.querySelector('.device-name')!.textContent)).toEqual(['Chrome on Mac', 'iPhone', 'An Android device'])
  expect(items[1]!.textContent).toContain('Last active just now')
  expect(items[0]!.textContent).toContain('Active now')
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['This device', 'Other devices'])

  // The first press asks; nothing is signed out yet.
  fireEvent.click(screen.getByLabelText('Sign out iPhone'))
  expect(screen.getByRole('alert').textContent).toBe('Sign out iPhone and empty it? Changes it has not synced yet are lost.')
  expect(rpc).toHaveBeenCalledTimes(1)
  await act(async () => { fireEvent.click(screen.getByLabelText('Sign out iPhone and empty it')) })
  expect(rpc).toHaveBeenCalledWith('sign_out_device', { device: 's2' })
  expect(screen.getByRole('status').textContent).toBe('iPhone is signed out. It is emptied the next time it is opened.')
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(leave).not.toHaveBeenCalled()
})

it('this device is signed out and emptied here, with no word to the server from the dialog', async () => {
  const rpc = vi.fn(async () => ({ data: { devices }, error: null }))
  const leave = vi.fn(async () => {})
  await act(async () => { render(<DevicesDialog onClose={() => {}} client={{ rpc } as never} leave={leave} />) })
  fireEvent.click(screen.getByLabelText('Sign out this device'))
  fireEvent.click(screen.getByText('Keep'))
  expect(leave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText('Sign out this device'))
  await act(async () => { fireEvent.click(screen.getByLabelText('Sign out this device and empty it')) })
  expect(leave).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledTimes(1)
})

it('says so when the list cannot be read', async () => {
  const rpc = vi.fn(async () => ({ data: null, error: { message: 'offline' } }))
  await act(async () => { render(<DevicesDialog onClose={() => {}} client={{ rpc } as never} />) })
  expect(screen.getByRole('alert').textContent).toContain('Could not read the list')
})

it('says where a device is, and names one in place', async () => {
  let list: Record<string, unknown>[] = [
    devices[0]!,
    { ...devices[1]!, ip: '203.0.113.7', seen: new Date(Date.now() - 3 * 3_600_000 - 60_000).toISOString() },
  ]
  const rpc = vi.fn(async (fn: string, args?: { device: string; label: string }) => {
    if (fn === 'my_devices') return { data: { devices: list }, error: null }
    list = list.map((d) => (d.id === args!.device ? { ...d, label: args!.label || null } : d))
    return { data: true, error: null }
  })
  await act(async () => { render(<DevicesDialog onClose={() => {}} client={{ rpc } as never} />) })
  const phone = () => screen.getAllByRole('listitem')[1]!
  expect(phone().textContent).toContain('Last active 3 hours ago')
  expect(phone().querySelector('.device-where')!.textContent).toBe('Signed in today · 203.0.113.7')

  fireEvent.click(screen.getByLabelText('Rename iPhone'))
  const field = screen.getByLabelText('A name for iPhone') as HTMLInputElement
  fireEvent.change(field, { target: { value: '  Kitchen phone ' } })
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }) })
  expect(rpc).toHaveBeenCalledWith('rename_device', { device: 's2', label: 'Kitchen phone' })
  expect(phone().querySelector('.device-name')!.textContent).toBe('Kitchen phone')
  expect(phone().textContent).toContain('iPhone') // its own name stays under the given one

  // Nothing typed goes back to the device's own name.
  fireEvent.click(screen.getByLabelText('Rename Kitchen phone'))
  fireEvent.change(screen.getByLabelText('A name for iPhone'), { target: { value: '' } })
  await act(async () => { fireEvent.click(screen.getByText('Save')) })
  expect(rpc).toHaveBeenLastCalledWith('my_devices')
  expect(rpc).toHaveBeenCalledWith('rename_device', { device: 's2', label: '' })
  expect(phone().querySelector('.device-name')!.textContent).toBe('iPhone')
})
