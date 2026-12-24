import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FEEDBACK_MAIL, usePad } from '@hissypad/state'
import { FeedbackDialog } from './Feedback'

const build = () => ['Build abc1234']
const signIn = (on: boolean) => usePad.setState({ session: on ? ({ user: { id: 'u1', email: 'me@example.test' } } as never) : null })
afterEach(() => signIn(false))

it('Settings > Feedback sends what was typed with the build, and says so', async () => {
  signIn(true)
  const rpc = vi.fn(async () => ({ data: 'id', error: null }))
  render(<FeedbackDialog onClose={() => {}} client={{ rpc } as never} build={build} />)
  const send = screen.getByText('Send') as HTMLButtonElement
  expect(send.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: ' More themes, please. ' } })
  await act(async () => { fireEvent.click(send) })
  expect(rpc).toHaveBeenCalledWith('send_feedback', { message: 'More themes, please.', app: 'Build abc1234' })
  expect(screen.getByRole('status').textContent).toBe('Sent. Thank you.')
  expect((screen.getByLabelText('Your feedback') as HTMLTextAreaElement).value).toBe('')
  expect(screen.getByText('Close')).toBeTruthy()
})

it('keeps the words when the server did not take them', async () => {
  signIn(true)
  const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST', message: 'offline' } }))
  render(<FeedbackDialog onClose={() => {}} client={{ rpc } as never} build={build} />)
  fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: 'Hello' } })
  await act(async () => { fireEvent.click(screen.getByText('Send')) })
  expect(screen.getByRole('status').textContent).toContain('Could not send it')
  expect((screen.getByLabelText('Your feedback') as HTMLTextAreaElement).value).toBe('Hello')
})

it('with no account it sends nothing and offers an email with the same words', () => {
  const rpc = vi.fn()
  render(<FeedbackDialog onClose={() => {}} client={{ rpc } as never} build={build} />)
  expect(screen.queryByText('Send')).toBeNull()
  fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: 'Hello' } })
  const a = screen.getByText('Write an email') as HTMLAnchorElement
  expect(a.getAttribute('href')).toBe(`mailto:${FEEDBACK_MAIL}?subject=HissyPad%20feedback&body=${encodeURIComponent('Hello\n\nBuild abc1234')}`)
  expect(rpc).not.toHaveBeenCalled()
})
