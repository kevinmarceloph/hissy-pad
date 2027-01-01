import { expect, test, type Page } from '@playwright/test'
import { goLater, goPads, openPad, padNames, toList } from './nav'

const SHOTS = process.env.SORT_SHOTS // a directory: save screenshots of the walk-through

async function typeOutline(page: Page, lines: string[]) {
  await page.goto('/#pad')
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

// Today is no tab (2026-12-04): it is a mode of its own.
async function padLines(page: Page, name: string): Promise<string> {
  if (name === 'Today') {
    await page.getByRole('button', { name: 'Today', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  } else {
    await goPads(page)
    await openPad(page, new RegExp(`^${name}`))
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
  await toList(page)
  expect(await tabs(page)).toEqual(['Inbox'])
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
  await goLater(page)
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toBeVisible()
  await expect(page.locator('.row .text')).toHaveText(['call the dentistInbox'])
})

// Take 5: five of the pad's lines at random, the ones in a folder too, and five more after.
test('Take 5 deals five lines at random, out of folders too', async ({ page }, info) => {
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${info.project.name}-take-${name}.png` }) }
  const links = ['soup', 'bread', 'salad', 'stew', 'curry', 'pie', 'tart']
  await typeOutline(page, ['Recipes', ...links.slice(0, 4).map((l) => `\t${l}`), ...links.slice(4)])
  await page.getByRole('button', { name: 'Sort', exact: true }).click()
  await page.getByRole('button', { name: 'Take 5', exact: true }).click()
  await expect(page.locator('#sort-title')).toHaveText('Sort Inbox, Take 5')
  const text = page.getByRole('textbox', { name: 'Line text' })
  const seen: string[] = []
  for (let n = 1; n <= 5; n++) {
    await expect(page.locator('.sort-count')).toContainText(`${n} of 5`)
    const words = (await text.textContent())!
    // The folder is no item; a line out of it says where it is from.
    expect(links).toContain(words)
    if (links.indexOf(words) < 4) await expect(page.locator('.sort-count')).toContainText('Recipes')
    seen.push(words)
    if (n === 1) await shot('1-card')
    await page.keyboard.press('ArrowUp')
  }
  expect(new Set(seen).size).toBe(5)
  await expect(page.getByText('All sorted.')).toBeVisible()
  await shot('2-done')
  // The two that are left, and the folder when every line in it is done: no more after them.
  await page.getByRole('button', { name: 'Take 5 more' }).click()
  await expect(page.locator('.sort-count')).toContainText(seen.filter((w) => links.indexOf(w) < 4).length === 4 ? '1 of 3' : '1 of 2')
  expect(seen).not.toContain(await text.textContent())
})

test("Sort steps into a card's sub items and comes back up to the card", async ({ page }, info) => {
  // (The wait lets the card that left fade out of the picture.)
  const shot = async (name: string) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${info.project.name}-into-${name}.png` }) } }
  await typeOutline(page, ['call the dentist', 'plan the trip', '\tbook flights', '\trenew passport', '\tfind a cat sitter', 'water the plants'])
  await page.getByRole('button', { name: 'Sort', exact: true }).click()
  const text = page.getByRole('textbox', { name: 'Line text' })
  const into = page.getByRole('button', { name: /^Sort its/ })
  // A card with nothing under it has no way in.
  await expect(text).toHaveText('call the dentist')
  await expect(into).toHaveCount(0)
  await page.getByRole('button', { name: /^Skip/ }).click()
  await expect(text).toHaveText('plan the trip')
  await expect(into).toHaveText('Sort its 3 sub items')
  await shot('1-card')
  await into.click()
  await expect(text).toHaveText('book flights')
  await expect(page.getByRole('heading', { name: 'Sort plan the trip' })).toBeVisible()
  await shot('2-sub-items')
  // Done, then archived: both where they are, under the card's line.
  await page.getByRole('button', { name: /^Up: / }).click()
  await expect(text).toHaveText('renew passport')
  await page.locator('.sort-minor').getByRole('button', { name: /^Archive/ }).click()
  await expect(text).toHaveText('find a cat sitter')
  await page.getByRole('button', { name: /^Skip/ }).click()
  await expect(page.getByText('All sorted.')).toBeVisible()
  await shot('3-sorted')
  await page.getByRole('button', { name: 'Up to Inbox' }).last().click()
  // Back on the card it stepped in from, in the pad's own session.
  await expect(text).toHaveText('plan the trip')
  await expect(page.getByRole('heading', { name: 'Sort Inbox' })).toBeVisible()
  await expect(into).toHaveText('Sort its sub item')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  expect(await padLines(page, 'Inbox')).toBe(['call the dentist', 'plan the trip', '  ~book flights', '  find a cat sitter', 'water the plants'].join('\n'))
})

// Kevin, 2027-01-01: "typing a long list of sub-items goes under the toolbar and thus not
// visible, and I can't scroll because it gets counted as a card swipe".
test("a card's long list of sub items is typed over the toolbar and dragged without dealing the card", async ({ page }, info) => {
  const touch = info.project.name !== 'desktop'
  await typeOutline(page, ['plan the trip', 'water the plants'])
  await page.getByRole('button', { name: 'Sort', exact: true }).click()
  const text = page.getByRole('textbox', { name: 'Line text' })
  await expect(text).toHaveText('plan the trip')
  await page.locator('.sort-card').getByRole('button', { name: /sub item/i }).first().click()
  for (let i = 0; i < 40; i++) { await page.keyboard.type(`thing ${i}`); await page.keyboard.press('Enter') }
  await page.keyboard.type('the last one')
  // The line being typed is over the toolbar, not behind it.
  await expect.poll(() => page.evaluate(() => {
    const line = document.activeElement!.getBoundingClientRect()
    const bar = document.querySelector('.selwrap')!.getBoundingClientRect()
    return line.bottom <= bar.top && line.top >= 0
  })).toBe(true)
  // A drag that starts on the sub items leaves the card where it is.
  const box = (await page.locator('.create-subs').boundingBox())!
  const sx = box.x + box.width / 2
  const sy = Math.max(box.y + 30, 200)
  const before = await page.evaluate(() => window.scrollY)
  if (touch) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy }] })
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx, y: sy + i * 20 }] })
      await page.waitForTimeout(20)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    // The finger scrolled the page.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(before)
  } else {
    await page.mouse.move(sx, sy)
    await page.mouse.down()
    for (let i = 1; i <= 10; i++) await page.mouse.move(sx + i * 25, sy)
    await page.mouse.up()
  }
  await expect(page.locator('.sort-card:not(.is-ghost) .sort-text')).toHaveText('plan the trip')
  await expect(page.locator('.sort-count')).toContainText('1 of 2')
})
