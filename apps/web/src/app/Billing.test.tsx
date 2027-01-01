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
  expect(checkout).toHaveBeenCalledWith(KEYS, USER, expect.any(Function), 'sync', 'month')
  expect(screen.queryByRole('radiogroup')).toBeNull()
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
  expect(a.getAttribute('href')).toBe('https://hissypad.com/settings')
  expect(screen.queryByText('Subscribe…')).toBeNull()
})

const BOTH = paddleKeys('test_ab12', 'pri_01abc', 'pri_02chat')!

it('where the build has its price, the plan with Claude is a second way to subscribe', async () => {
  const checkout = vi.fn(async () => true)
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={BOTH} client={client({ state: 'lapsed' }) as never} checkout={checkout} mac={false} />) })
  expect(screen.getByText(/With Claude, \$19\.99 a month, sync included/)).toBeTruthy()
  expect(screen.getByText('Subscribe to sync…')).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByText('Subscribe with Claude…')) })
  expect(checkout).toHaveBeenCalledWith(BOTH, USER, expect.any(Function), 'chat', 'month')
})

it('a subscription to sync is moved up only after the charge is said and agreed to', async () => {
  const c = {
    rpc: vi.fn(async () => ({ data: { state: 'active', until: '2027-01-14T00:00:00Z', chat: false }, error: null })),
    functions: { invoke: vi.fn(async () => ({ data: { upgraded: true }, error: null })) },
  }
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={BOTH} client={c as never} mac={false} />) })
  expect(screen.queryByText('Subscribe with Claude…')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByText('Add Claude…')) })
  expect(c.functions.invoke).not.toHaveBeenCalled()
  expect(screen.getByText(/charges your card the difference/)).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByText('Yes, add Claude')) })
  expect(c.functions.invoke).toHaveBeenCalledWith('paddle', { method: 'POST', body: { upgrade: true } })
})

it('a plan that has Claude already is offered nothing more', async () => {
  const c = client({ state: 'active', until: '2027-01-14T00:00:00Z', chat: true })
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={BOTH} client={c as never} mac={false} />) })
  expect(screen.getByText(/^Subscribed with Claude\. Renews on /)).toBeTruthy()
  expect(screen.queryByText('Add Claude…')).toBeNull()
})

const YEARLY = paddleKeys('test_ab12', 'pri_01abc', 'pri_02chat', 'pri_03year', 'pri_04chatyear')!

it('where the build has yearly prices, the checkout opens on the cycle that was picked', async () => {
  const checkout = vi.fn(async () => true)
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={YEARLY} client={client({ state: 'lapsed' }) as never} checkout={checkout} mac={false} />) })
  expect(screen.getByText(/sync is \$6\.99 a month or \$69\.99 a year/)).toBeTruthy()
  expect(screen.getByText(/With Claude, \$19\.99 a month or \$199\.99 a year/)).toBeTruthy()
  expect((screen.getByLabelText('Pay by the month') as HTMLInputElement).checked).toBe(true)
  await act(async () => { fireEvent.click(screen.getByLabelText('Pay by the year')) })
  await act(async () => { fireEvent.click(screen.getByText('Subscribe with Claude…')) })
  expect(checkout).toHaveBeenCalledWith(YEARLY, USER, expect.any(Function), 'chat', 'year')
})

it('a subscribed account is not asked for a cycle', async () => {
  const c = client({ state: 'active', until: '2027-01-14T00:00:00Z', chat: false })
  await act(async () => { render(<BillingDialog onClose={() => {}} user={USER} keys={YEARLY} client={c as never} mac={false} />) })
  expect(screen.queryByRole('radiogroup')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByText('Add Claude…')) })
  expect(screen.getByText(/or \$199\.99 a year if you pay by the year/)).toBeTruthy()
})
