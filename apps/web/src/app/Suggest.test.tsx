import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { idOf } from '@hissypad/core'
import { cmdSuggestClear, loadPad, resetStore, usePad } from '@hissypad/state'
import { SuggestDialog } from './Suggest'

const signIn = (on: boolean) => usePad.setState({ session: on ? ({ user: { id: 'u1', email: 'me@example.test' } } as never) : null })
const sug = (over: Record<string, unknown>) => ({ why: '', lines: [], pad: '', day: '', text: '', texts: [], ...over })
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

beforeEach(async () => {
  resetStore('Call the bank\nOld idea')
  await loadPad()
  cmdSuggestClear()
})
afterEach(() => signIn(false))

it('asks nothing until Suggest is pressed, then lists what Claude suggested and carries out what is approved', async () => {
  signIn(true)
  const invoke = vi.fn(async () => ({ data: { note: 'Two loose ends.', left: 5, suggestions: [
    sug({ kind: 'edit', title: 'Say what the call is for', lines: ['L1'], text: 'Call the bank about the fee', why: 'Easier to start.' }),
    sug({ kind: 'archive', title: 'Let the old idea go', lines: ['L2'] }),
  ] }, error: null }))
  render(<SuggestDialog where="inbox" onClose={() => {}} client={{ functions: { invoke } } as never} />)
  await flush()
  expect(screen.getByText(/Claude reads 2 loose lines of Inbox/)).toBeTruthy()
  expect(invoke).not.toHaveBeenCalled()
  await act(async () => { fireEvent.click(screen.getByText('Suggest')) })
  expect(screen.getByText('Two loose ends.')).toBeTruthy()
  expect(screen.getByText(/5 asks left today/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Approve: Say what the call is for'))
  expect(idOf(usePad.getState().all, 'Call the bank about the fee')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Dismiss: Let the old idea go'))
  expect(usePad.getState().all[idOf(usePad.getState().all, 'Old idea')]!.deletedAt).toBeNull()
  expect(screen.getByText('Approved')).toBeTruthy()
  expect(screen.getByText('Dismissed')).toBeTruthy()
  expect(screen.getByText('Suggest again')).toBeTruthy()
})

it('with no account it only says to sign in', async () => {
  const invoke = vi.fn()
  render(<SuggestDialog where="inbox" onClose={() => {}} client={{ functions: { invoke } } as never} />)
  await flush()
  expect(screen.getByRole('status').textContent).toContain('Sign in to get suggestions')
  expect(screen.queryByText('Suggest')).toBeNull()
})
