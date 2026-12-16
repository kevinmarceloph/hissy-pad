import { expect, test, type Page } from '@playwright/test'
import { isDesk } from './nav'

// The address says where the app is (packages/core/src/spot.ts): each place is a step of the
// browser's history, and a reload or a link opens the same one.
// The place is the path; nothing is left after a #.
const hash = (page: Page) => page.evaluate(() => location.pathname + location.hash)
const nav = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
// Past the moment in which a place just opened still counts as the same step (SETTLE_MS).
const settle = (page: Page) => page.waitForTimeout(400)

test('Back and Forward go through the screens, and a reload stays on one', async ({ page }) => {
  await page.goto('/#pad')
  await expect(page.getByRole('tree')).toBeVisible()
  await expect.poll(() => hash(page)).toBe('/pad/inbox')
  await settle(page)
  await nav(page, 'Today').click()
  await expect.poll(() => hash(page)).toBe('/today')
  if (isDesk(page)) await nav(page, 'Remind').click()
  else await page.getByRole('tab', { name: /^Remind/ }).click()
  await expect.poll(() => hash(page)).toBe('/remind')
  await nav(page, 'Settings').click()
  await expect.poll(() => hash(page)).toBe('/settings')
  await expect(page).toHaveTitle('Settings · HissyPad')

  await page.goBack()
  await expect.poll(() => hash(page)).toBe('/remind')
  if (isDesk(page)) await expect(nav(page, 'Remind')).toHaveAttribute('aria-current', 'page')
  else await expect(page.getByRole('tab', { name: /^Remind/ })).toHaveAttribute('aria-selected', 'true')
  await page.goBack()
  await expect.poll(() => hash(page)).toBe('/today')
  if (!isDesk(page)) await expect(page.getByRole('tab', { name: /^Today/ })).toHaveAttribute('aria-selected', 'true')
  await page.goBack()
  await expect.poll(() => hash(page)).toBe('/pad/inbox')
  await expect(page.getByRole('tree')).toBeVisible()
  await page.goForward()
  await expect.poll(() => hash(page)).toBe('/today')

  await page.reload()
  await expect(page.getByRole('tab', { name: /^Today/ }).or(page.getByRole('region', { name: 'Today' }))).toBeVisible()
  expect(await hash(page)).toBe('/today')
})

test('an hour of a day is a link, and the hours gone through are one step of history', async ({ page }) => {
  await page.goto('/hours/2026-12-25T09')
  await expect(page.getByRole('button', { name: 'Previous hour, 8am' })).toBeVisible()
  await settle(page)
  const steps = await page.evaluate(() => history.length)
  await page.getByRole('button', { name: /^Next hour/ }).click()
  await expect.poll(() => hash(page)).toBe('/hours/2026-12-25T10')
  expect(await page.evaluate(() => history.length)).toBe(steps)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Previous hour, 9am' })).toBeVisible()
  // The nav's Hours is the hour it is now.
  await nav(page, 'Hours').click()
  await expect.poll(() => hash(page)).toBe('/hours')
})

test('a link to a line opens its pad with the line selected', async ({ page }) => {
  await page.goto('/#pad')
  await expect(page.getByRole('tree')).toBeVisible()
  const line = page.getByRole('treeitem').first()
  const id = await line.evaluate((el) => el.id || el.getAttribute('data-id'))
  expect(id).toBeTruthy()
  await page.goto('/hours')
  await expect.poll(() => hash(page)).toBe('/hours')
  await page.evaluate((to) => { location.hash = to }, `#line/${id}`)
  // (A link of before, after the #: followed, then rewritten as a path.)
  await expect.poll(() => hash(page)).toBe('/pad/inbox')
  await expect(page.getByRole('treeitem').first()).toHaveAttribute('aria-selected', 'true')
})

test('a path opens its place on a fresh load, and a link to a line is a path too', async ({ page }) => {
  await page.goto('/pad')
  await expect(page.getByRole('tree')).toBeVisible()
  const id = await page.getByRole('treeitem').first().evaluate((el) => el.getAttribute('data-id'))
  await page.goto(`/line/${id}`)
  await expect(page.getByRole('treeitem').first()).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => hash(page)).toBe('/pad/inbox')
  await page.goto('/settings')
  await expect(page.getByRole('region', { name: 'Settings' })).toBeVisible()
})
