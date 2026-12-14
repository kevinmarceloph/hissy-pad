import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { paddleKeys } from '@hissypad/state'
import { BillingDialog } from './Billing'

const KEYS = paddleKeys('test_ab12', 'pri_01abc')!
const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'a@example.test' }
const client = (status: unknown, url: string | null = null) => ({
  rpc: vi.fn(async () => ({ data: status, error: null })),
  functions: { invoke: vi.fn(async () => (url ? { data: { url }, error: null } : { data: null, error: { message: '404' } })) },
})

it('Settings > Sync says the trial and opens the checkout for the account', async () => {
  const checkout = vi.fn(async () => true)
  const until = new Date(Date.now() + 5 * 86_400_000 - 60_000).toISOString()
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={KEYS} client={client({ state: 'trial', until }) as never} checkout={checkout} mac={false} />) })
  expect(screen.getByRole('status').textContent).toContain('5 days left')
  expect(screen.queryByText('Manage…')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByText('Subscribe…')) })
  expect(checkout).toHaveBeenCalledWith(KEYS, USER, expect.any(Function))
})

it('says so when the checkout cannot be opened', async () => {
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={KEYS} client={client({ state: 'lapsed' }) as never} checkout={async () => false} mac={false} />) })
  await act(async () => { fireEvent.click(screen.getByText('Subscribe…')) })
  expect(screen.getByRole('alert').textContent).toContain('Could not open the checkout')
})

it('a subscribed account gets Manage, which opens Paddle\'s portal, and no checkout', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const c = client({ state: 'active', until: '2027-01-14T00:00:00Z' }, 'https://sandbox-customer-portal.paddle.com/cpl_1')
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={KEYS} client={c as never} mac={false} />) })
  expect(screen.getByRole('status').textContent).toContain('Subscribed')
  expect(screen.queryByText('Subscribe…')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByText('Manage…')) })
  expect(c.functions.invoke).toHaveBeenCalledWith('paddle', { method: 'POST', body: {} })
  expect(open).toHaveBeenCalledWith('https://sandbox-customer-portal.paddle.com/cpl_1', '_blank', 'noopener')
  open.mockRestore()
})

it('the Mac app links to the site for the checkout', async () => {
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={KEYS} client={client({ state: 'free' }) as never} mac />) })
  const a = screen.getByText('Subscribe on hissypad.com') as HTMLAnchorElement
  expect(a.getAttribute('href')).toBe('https://hissypad.com/#settings')
  expect(screen.queryByText('Subscribe…')).toBeNull()
})
