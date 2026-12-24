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
  expect(items.map((li) => li.querySelector('.device-name')!.textContent)).toEqual(['Chrome on Mac · this device', 'iPhone', 'An Android device'])
  expect(items[1]!.textContent).toContain('Signed in today, last active today')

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
