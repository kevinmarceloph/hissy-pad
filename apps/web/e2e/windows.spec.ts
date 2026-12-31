import { expect, test, type Page } from '@playwright/test'

// Several windows on one device's storage (state's peers.ts, platform/peers.ts): each page
// has its own store in memory, and what one writes it says to the others. In a browser the
// windows are tabs on a BroadcastChannel; in the Mac app the shell passes the messages on,
// the first window syncs and rings, and another window can be the new item's card alone.
const row = (page: Page, text: string) => page.locator('.row', { has: page.locator('.text', { hasText: new RegExp(`^${text}$`) }) })

test('a line typed in one tab is in the other at once, both ways', async ({ context, page }) => {
  await page.goto('/#pad')
  await expect(row(page, 'Eggs')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/#pad')
  await expect(row(other, 'Eggs')).toBeVisible()

  await row(page, 'Eggs').locator('.text').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' and bacon')
  await expect(row(other, 'Eggs and bacon')).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.type('From the first tab')
  await expect(row(other, 'From the first tab')).toBeVisible()

  // And back: the other tab's edit lands in the first, which keeps typing where it was.
  await row(other, 'Oat milk').locator('.text').click()
  await other.keyboard.press('End')
  await other.keyboard.type(', two')
  await expect(row(page, 'Oat milk, two')).toBeVisible()
  await expect(page.locator('.row.is-editing textarea')).toHaveValue('From the first tab')

  // Each has the rows once: a reload reads what both wrote.
  await other.reload()
  await expect(row(other, 'From the first tab')).toHaveCount(1)
  await expect(row(other, 'Eggs and bacon')).toHaveCount(1)
})

// The Mac app's shell, stood in for: it says which window a page is before the page runs and
// hands what one page says to the others (`peers` in apps/mac/Sources/HissyPad/main.swift).
async function macWindow(page: Page, others: () => Page[], shell: { window: 'main' | 'extra'; card?: boolean }) {
  await page.exposeFunction('shellPeers', async (message: unknown) => {
    for (const to of others()) await to.evaluate((m) => (window as unknown as { hissypadPeer?: (m: unknown) => void }).hissypadPeer?.(m), message).catch(() => {})
  })
  await page.addInitScript((said) => {
    const w = window as unknown as Record<string, unknown>
    w.hissypadMac = { version: 'test', notifications: false, windows: true, window: said.window, card: said.card === true }
    w.webkit = { messageHandlers: { hissypad: { postMessage: async (m: { type: string; message?: unknown }) => {
      if (m.type === 'peers') await (w.shellPeers as (m: unknown) => Promise<void>)(m.message)
      if (m.type === 'ready') w.shellReady = true
      return null
    } } } }
  }, shell)
}

test('the Mac app: a window that is only the new item\'s card adds to the window beside it', async ({ context, page }, info) => {
  test.skip(info.project.name !== 'desktop', 'the Mac app is a desktop')
  const card = await context.newPage()
  const windows = [page, card]
  await macWindow(page, () => windows.filter((w) => w !== page), { window: 'main' })
  await macWindow(card, () => windows.filter((w) => w !== card), { window: 'extra', card: true })
  await page.goto('/#pad/inbox')
  await expect(row(page, 'Eggs')).toBeVisible()
  // The first window says when it has its rows: the shell opens the others then.
  await expect.poll(() => page.evaluate(() => (window as unknown as { shellReady?: boolean }).shellReady === true)).toBe(true)

  await card.goto('/#pad/inbox')
  const dialog = card.getByRole('dialog', { name: 'New item' })
  await expect(dialog).toBeVisible()
  // The card and nothing else: no sidebar beside it.
  await expect(card.locator('.top.side')).toBeHidden()
  await dialog.locator('.sort-text').fill('From the card window')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(row(page, 'From the card window')).toBeVisible()
  // The next card is up, empty, to type in.
  await expect(dialog.locator('.sort-text')).toHaveValue('')
  await expect(dialog.locator('.sort-text')).toBeFocused()
  await dialog.locator('.sort-text').fill('And a second')
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(row(page, 'And a second')).toBeVisible()

  // A third window, the whole app again: what the first one types is in it.
  const wide = await context.newPage()
  windows.push(wide)
  await macWindow(wide, () => windows.filter((w) => w !== wide), { window: 'extra' })
  await wide.goto('/#pad/inbox')
  await expect(row(wide, 'And a second')).toBeVisible()
  await row(page, 'Eggs').locator('.text').click()
  await page.keyboard.press('End')
  await page.keyboard.type(', a dozen')
  await expect(row(wide, 'Eggs, a dozen')).toBeVisible()
})
