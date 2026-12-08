import { expect, test, type Page } from '@playwright/test'
import { pickLater } from './later'

// Fresh IndexedDB per test (each Playwright context is a clean profile). Lines are typed
// through the real editor, then dragged by their bullets with real pointer coordinates.
async function typeOutline(page: Page, lines: string[]) {
  await page.goto('/#pads')
  // A first visit is seeded with the welcome pad: clear it down to one blank line.
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  // Delete leaves the remaining blank line selected; Enter edits it.
  await page.keyboard.press('Enter')
  let depth = 0
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter') // a new line keeps the previous depth
    const want = line.match(/^\t*/)![0].length
    for (; depth < want; depth++) await page.keyboard.press('Tab')
    for (; depth > want; depth--) await page.keyboard.press('Shift+Tab')
    await page.keyboard.type(line.replace(/^\t+/, ''))
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
}

async function outline(page: Page): Promise<string> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.row')]
      .map((r) => '  '.repeat(Number(r.style.getPropertyValue('--depth'))) + (r.querySelector('.text')?.textContent ?? '').replace(/​/g, ''))
      .join('\n'),
  )
}

function bullet(page: Page, text: string) {
  return page.locator('.row', { has: page.locator('.text', { hasText: new RegExp(`^${text}$`) }) }).locator('.bullet')
}

// Press, move in steps past the threshold (and past the touch hold), drop.
async function dragTo(page: Page, from: ReturnType<typeof bullet>, x: number, y: number, touch: boolean) {
  const box = (await from.boundingBox())!
  const sx = box.x + box.width / 2
  const sy = box.y + box.height / 2
  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    const touchPoints = (px: number, py: number) => [{ x: px, y: py }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touchPoints(sx, sy) })
    await page.waitForTimeout(400) // past the hold
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touchPoints(sx + ((x - sx) * i) / 8, sy + ((y - sy) * i) / 8) })
      await page.waitForTimeout(30)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    return
  }
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(sx + ((x - sx) * i) / 8, sy + ((y - sy) * i) / 8)
  }
  await page.mouse.up()
}

test('drag a row above another', async ({ page }, info) => {
  await typeOutline(page, ['one', 'two', 'three'])
  expect(await outline(page)).toBe('one\ntwo\nthree')
  const oneBox = (await page.locator('.row').first().boundingBox())!
  await dragTo(page, bullet(page, 'three'), oneBox.x + 60, oneBox.y + 2, info.project.name === 'phone')
  expect(await outline(page)).toBe('three\none\ntwo')
})

test('drag to the right nests under the row above', async ({ page }, info) => {
  await typeOutline(page, ['parent', 'child-to-be'])
  const parent = (await page.locator('.row').first().boundingBox())!
  // Drop into the gap below "parent", with the pointer one indent to the right.
  await dragTo(page, bullet(page, 'child-to-be'), parent.x + 140, parent.y + parent.height + 2, info.project.name === 'phone')
  expect(await outline(page)).toBe('parent\n  child-to-be')
  const indicatorGone = await page.locator('.drop-line').count()
  expect(indicatorGone).toBe(0)
})

test('a selection drags as a block with its subtree', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'multi-select drag is checked on desktop')
  await typeOutline(page, ['a', 'b', '\tb1', 'c', 'd'])
  expect(await outline(page)).toBe('a\nb\n  b1\nc\nd')
  await bullet(page, 'b').click()
  await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('Shift+ArrowDown') // b, b1, c selected
  const dBox = (await page.locator('.row').last().boundingBox())!
  await dragTo(page, bullet(page, 'b'), dBox.x + 20, dBox.y + dBox.height + 4, false)
  expect(await outline(page)).toBe('a\nd\nb\n  b1\nc')
})

test('with a line selected, a quick swipe down the bullets selects the lines it passes (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'a touch swipe')
  await typeOutline(page, ['a', 'b', 'c', 'd'])
  await bullet(page, 'a').tap()
  const from = (await bullet(page, 'b').boundingBox())!
  const to = (await bullet(page, 'd').boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const x = from.x + from.width / 2
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from.y + from.height / 2 }] })
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from.y + from.height / 2 + ((to.y - from.y) * i) / 6 }] })
    await page.waitForTimeout(20)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const selected = await page.locator('.row.is-selected .text').allTextContents()
  expect(selected).toEqual(['a', 'b', 'c', 'd'])
  expect(await outline(page)).toBe('a\nb\nc\nd') // nothing moved
})

test('a drag held at the top edge keeps scrolling until a line can go above the first', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'checked with a mouse')
  await page.setViewportSize({ width: 900, height: 420 })
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
  await typeOutline(page, lines)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const box = (await bullet(page, 'line 30').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 30, 200, { steps: 4 })
  await page.mouse.move(box.x + 30, 6, { steps: 4 }) // into the top edge, then hold still
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBe(0)
  const first = (await page.locator('.row').first().boundingBox())!
  await page.mouse.move(box.x + 30, first.y + 2, { steps: 3 })
  await page.mouse.up()
  expect((await outline(page)).split('\n').slice(0, 2)).toEqual(['line 30', 'line 1'])
})

test('while a line is being edited, a mouse can still drag a bullet, and the edit ends', async ({ page }) => {
  await typeOutline(page, ['one', 'two', 'three'])
  await page.locator('.row .text', { hasText: /^two$/ }).click()
  await expect(page.locator('.row.is-editing')).toHaveCount(1)
  const from = (await bullet(page, 'three').boundingBox())!
  const to = (await page.locator('.row').first().boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 2, { steps: 8 })
  await expect(page.locator('.drag-ghost')).toHaveCount(1)
  await page.mouse.up()
  expect(await outline(page)).toBe('three\none\ntwo')
  await expect(page.locator('.row.is-editing')).toHaveCount(0)
})

test('Escape cancels a drag', async ({ page }) => {
  await typeOutline(page, ['x', 'y'])
  const yb = bullet(page, 'y')
  const box = (await yb.boundingBox())!
  await page.mouse.move(box.x + 5, box.y + 5)
  await page.mouse.down()
  await page.mouse.move(box.x + 5, box.y - 40, { steps: 5 })
  await expect(page.locator('.drag-ghost')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  expect(await outline(page)).toBe('x\ny')
})

test('a line drags by its category icon too, and a tap on the icon still selects it', async ({ page }, info) => {
  await typeOutline(page, ['one', 'two', 'three'])
  await bullet(page, 'three').click()
  const give = page.getByRole('button', { name: 'Give a category' }).first()
  await give.scrollIntoViewIfNeeded()
  await give.click()
  const picker = page.getByRole('dialog', { name: 'Pick a category' })
  await picker.getByText('New category').click()
  await picker.getByLabel('Name').fill('Errands')
  await picker.getByLabel('Icon').fill('🛒')
  await picker.getByText('Add', { exact: true }).click()
  await expect(picker).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear selection' }).click()

  const icon = page.getByRole('button', { name: 'Category: Errands' })
  const row = page.locator('.row', { has: icon })
  await expect(row).toHaveAttribute('aria-selected', 'false')
  await icon.click()
  await expect(row).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Clear selection' }).click()

  const oneBox = (await page.locator('.row').first().boundingBox())!
  await dragTo(page, icon, oneBox.x + 60, oneBox.y + 2, info.project.name === 'phone')
  expect(await outline(page)).toBe('three\none\ntwo')
  // A drop selects what moved, as a drag by the bullet does, and the release does not
  // toggle it back off.
  await expect(row).toHaveAttribute('aria-selected', 'true')
})

// In Later the lines are rows in groups by day: a drag moves a line within its day (Later
// keeps an order of its own), and a line dropped outside its day goes back to the edge of it.
test('lines in Later drag within their day', async ({ page }, info) => {
  await typeOutline(page, ['one', 'two', 'three', 'four'])
  const send = async (text: string, days: number) => {
    await bullet(page, text).click()
    await page.getByRole('button', { name: /^Later/ }).click()
    await pickLater(page, days)
    // The line waits for its day: it leaves the Inbox.
    await expect(page.getByRole('status')).toContainText('1 line is in Later until')
  }
  await send('one', 1)
  await send('two', 1)
  await send('three', 1)
  await send('four', 3)
  await page.getByRole('tab', { name: /^Later/ }).click()
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toBeVisible()
  // Each top-level line of Later says its pad after its words.
  const lines = async () => (await outline(page)).split('\n').filter((l) => l !== '').map((l) => l.replace(/Inbox$/, '')).join('\n')
  const handle = (text: string) => bullet(page, `${text}Inbox`)
  expect(await lines()).toBe('one\ntwo\nthree\nfour')
  if (process.env.BOOMERANG_SHOTS) await page.screenshot({ path: `${process.env.BOOMERANG_SHOTS}/10-later-rows-${info.project.name}.png` })

  const touch = info.project.name === 'phone'
  const one = (await handle('one').boundingBox())!
  await dragTo(page, handle('three'), one.x + 10, one.y + 2, touch)
  expect(await lines()).toBe('three\none\ntwo\nfour')

  // Out of its day, above the others: it stays in its own group.
  const top = (await handle('three').boundingBox())!
  await dragTo(page, handle('four'), top.x + 10, top.y + 2, touch)
  expect(await lines()).toBe('three\none\ntwo\nfour')
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(2)
  // The Inbox's own order is as it was typed: a move in Later is Later's alone.
  await page.getByRole('tab', { name: /^Inbox/ }).click()
  await expect(page.locator('.row .text', { hasText: /^(one|two|three|four)$/ })).toHaveCount(0)
})
