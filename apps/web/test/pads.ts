import { screen } from '@testing-library/react'
import type userEvent from '@testing-library/user-event'

// With no sidebar (jsdom has none) the Pads mode is two screens: the list of pads, then a
// pad with the way back in its first row. These find the same things on either.
type User = ReturnType<typeof userEvent.setup>

const rows = () => [...document.querySelectorAll<HTMLElement>('.pads-page .side-row')]
const nameOf = (row: Element) => row.querySelector('.name')?.textContent ?? ''

// The name in a pad's first row: the pad on screen, or null on the list.
export const openName = () => document.querySelector('.pad-head h2 .name')?.textContent ?? null

// To the list of pads, from a pad.
export async function toList(user: User) {
  const back = screen.queryByRole('button', { name: 'All pads' })
  if (back) await user.click(back)
}

// The pads of the list, in order: their names, and the count beside each ('' for none).
export const listNames = () => rows().map(nameOf)
export const listCounts = () => rows().map((r) => r.querySelector(':scope > .n')?.textContent?.trim() ?? '')

// Open a pad by its name, from the list or from another pad.
export async function openPad(user: User, name: string) {
  await toList(user)
  const row = rows().find((r) => nameOf(r) === name)
  if (!row) throw new Error(`no pad named ${name} in the list: ${listNames().join(', ')}`)
  await user.click(row.querySelector('button')!)
}

// Read something off the list and come back to the pad that was open.
export async function onList<T>(user: User, read: () => T): Promise<T> {
  const was = openName()
  await toList(user)
  const value = read()
  if (was !== null) await openPad(user, was)
  return value
}

// The open pad's sheet (name, place, look, fold in, archive): the … after its name.
export const editPad = (user: User) => user.click(screen.getByRole('button', { name: /^Rename, fold in or delete/ }))

// A new pad, from the list's last row. It opens.
export async function newPad(user: User, name: string) {
  await toList(user)
  await user.click(screen.getByRole('button', { name: 'New pad' }))
  await user.type(screen.getByLabelText('Pad name'), name)
  await user.click(screen.getByRole('button', { name: 'Create' }))
}
