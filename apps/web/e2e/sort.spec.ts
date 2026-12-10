import { expect, test, type Page } from '@playwright/test'
import { padTab, padNames, goPads } from './nav'

const SHOTS = process.env.SORT_SHOTS // a directory: save screenshots of the walk-through

async function typeOutline(page: Page, lines: string[]) {
  await page.goto('/#pads')
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Enter')
  let depth = 0
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    const want = line.match(/^\t*/)![0].length
    for (; depth < want; depth++) await page.keyboard.press('Tab')
    for (; depth > want; depth--) await page.keyboard.press('Shift+Tab')
    await page.keyboard.type(line.replace(/^\t+/, ''))
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
}

// Swipe the card by (dx, dy) from the middle of its text, with a real mouse or finger.
async function swipe(page: Page, dx: number, dy: number, touch: boolean, hold?: () => Promise<void>) {
  const box = (await page.locator('.sort-card:not(.is-ghost) .sort-text').boundingBox())!
  const sx = box.x + box.width / 2
  const sy = box.y + box.height / 2
  const at = (i: number) => ({ x: sx + (dx * i) / 8, y: sy + (dy * i) / 8 })
  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy }] })
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i)] })
      await page.waitForTimeout(20)
    }
    await hold?.()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    return
  }
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(at(i).x, at(i).y)
  await hold?.()
  await page.mouse.up()
}

const tabs = (page: Page) => padNames(page).allTextContents()

// Today is no tab (2026-12-04): it is behind Hours' Today button.
async function padLines(page: Page, name: string): Promise<string> {
  if (name === 'Today') {
    await page.getByRole('button', { name: 'Hours', exact: true }).click()
    await page.getByRole('button', { name: /^Today: / }).click()
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  } else {
    await goPads(page)
    await padTab(page, new RegExp(`^${name}`)).click()
  }
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.row')]
      .map((r) => {
        // The line's words, without the chip that says its day or hour.
        const words = [...(r.querySelector('.text')?.childNodes ?? [])].filter((n) => !(n instanceof HTMLElement && n.classList.contains('slot'))).map((n) => n.textContent ?? '').join('')
        return '  '.repeat(Number(r.style.getPropertyValue('--depth'))) + (r.classList.contains('is-done') ? '~' : '') + words.replace(/​/g, '')
      })
      .join('\n'),
  )
}

test('swipe cards left, right and up; edit one first', async ({ page }, info) => {
  const touch = info.project.name === 'phone'
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` }) }
  await typeOutline(page, ['call the dentist', 'plan the trip', '\tbook flights', 'water the plants', 'read chapter 13'])
  await page.getByRole('button', { name: 'Sort', exact: true }).click()
  const text = page.getByRole('textbox', { name: 'Line text' })
  await expect(text).toHaveText('call the dentist')
  await shot('1-card')

  // A short drag springs back.
  await swipe(page, 40, 0, touch)
  await expect(text).toHaveText('call the dentist')

  await swipe(page, -160, 10, touch, () => shot('2-leaning-left'))
  await expect(text).toHaveText('plan the trip')

  // Fix the card up before it goes: a new sub item, typed into the live row.
  await page.getByRole('button', { name: 'Add a sub item' }).click()
  await page.keyboard.type('renew passport')
  await expect(page.getByRole('treeitem')).toHaveCount(2)
  // Escape leaves the line selected, a second one clears it: the card is the pad's rows.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await shot('3-edited')
  await swipe(page, 170, -10, touch)
  await expect(text).toHaveText('water the plants')

  await swipe(page, 10, -170, touch, () => shot('4-leaning-up'))
  await expect(text).toHaveText('read chapter 13')
  await page.getByRole('button', { name: /^Skip/ }).click()
  await expect(page.getByText('All sorted.')).toBeVisible()
  await shot('5-all-sorted')
  await goPads(page)

  // No pad was made: right gives a line to today and left gives it a reminder (Later is a view).
  expect(await tabs(page)).toEqual(['Inbox', 'Later'])
  // Today shows the two that went right and up, in the Inbox's order.
  expect(await padLines(page, 'Today')).toBe('plan the trip\n  book flights\n  renew passport\n~water the plants')
  await expect(page.locator('.row .slot')).toHaveText(['Today', 'Today'])
  // They are the Inbox's lines still, in its bottom section with the first card, which
  // waits for tomorrow: Later lists that one under its day.
  // (Scheduled and Later, each folded until it is opened.)
  expect(await padLines(page, 'Inbox')).toBe('read chapter 13')
  await page.getByRole('button', { name: 'Scheduled, 2 lines' }).click()
  await page.getByRole('button', { name: 'Later, 1 line' }).click()
  expect(await padLines(page, 'Inbox')).toBe('read chapter 13\nplan the trip\n  book flights\n  renew passport\n~water the plants\ncall the dentist')
  await padTab(page, /^Later/).click()
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toBeVisible()
  await expect(page.locator('.row .text')).toHaveText(['call the dentistInbox'])
})
