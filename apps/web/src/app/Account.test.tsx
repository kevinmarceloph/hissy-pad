import { createRef } from 'react'
import { act, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { usePad } from '@hissypad/state'
import { SignInDialog } from './Account'

const signIn = (on: boolean) => usePad.setState({ session: on ? ({ user: { id: 'u1', email: 'me@example.test' } } as never) : null })
afterEach(() => signIn(false))

// The Mac app's sign-in comes back to the page as it is (hissypad://auth), with the dialog
// that started it still open.
it('the sign-in dialog closes when the session arrives', () => {
  const dialog = createRef<HTMLDialogElement>()
  render(<SignInDialog dialog={dialog} />)
  const el = dialog.current!
  // jsdom may not have a dialog's methods.
  el.close = () => { el.removeAttribute('open') }
  el.setAttribute('open', '')
  expect(el.open).toBe(true)
  act(() => signIn(true))
  expect(el.open).toBe(false)
})
