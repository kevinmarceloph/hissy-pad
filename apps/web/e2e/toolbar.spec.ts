import { expect, test } from '@playwright/test'
import { newPad, openPad } from './nav'

const SHOTS = process.env.TOOLBAR_SHOTS // a directory: save a screenshot of the open menu

// The toolbar scrolls sideways on a narrow screen, and a scrolling box clips anything
// positioned inside it. The Move to… menu once opened inside the bar and was cut off, so
// this checks what jsdom cannot: that each item is really the thing under its own centre.
test('the Move to… menu opens above the toolbar, fully on screen, and moves the line', async ({ page }, info) => {
  await page.goto('/#pad')
  for (const name of ['Work', 'Ideas', 'A pad with a much longer name than the others']) {
    await newPad(page)
    await page.getByLabel('Pad name').fill(name)
    await page.getByRole('button', { name: 'Create' }).click()
  }
  await page.keyboard.press('Escape')
  await openPad(page, /^Inbox/)
  await page.getByRole('button', { name: 'Select line' }).first().click()
  const button = page.getByRole('button', { name: 'Move to…' })
  await button.scrollIntoViewIfNeeded()
  await button.click()

  // Places only (a day is the hour picker's to give): every pad but the open one, the three made above.
  const items = page.getByRole('menuitem')
  await expect(items).toHaveText(['No pad', 'Work', 'Ideas', 'A pad with a much longer name than the others'])
  const view = page.viewportSize()!
  const anchor = (await button.boundingBox())!
  for (const item of await items.all()) {
    const box = (await item.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(anchor.y) // above the button
    const onTop = await item.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return hit === el || el.contains(hit)
    })
    expect(onTop).toBe(true)
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/moveto-${info.project.name}.png` })

  await page.getByRole('menuitem', { name: 'Work' }).click()
  await expect(items).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('to “Work”')
  // The move waits for the focus to leave: the line is still here, with a chip that says
  // where it went, at the right of its row and inside it.
  const chip = page.locator('.row > .slot.going')
  await expect(chip).toHaveText('→ Moved to Work')
  const held = (await page.locator('.row.is-selected').first().boundingBox())!
  const at = (await chip.boundingBox())!
  expect(at.x + at.width).toBeLessThanOrEqual(held.x + held.width + 1)
  expect(at.y).toBeGreaterThanOrEqual(held.y)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/move-held-${info.project.name}.png` })
  await page.getByRole('button', { name: 'Clear selection' }).click()
  await expect(chip).toHaveCount(0)
  await openPad(page, /^Work/)
  await expect(page.locator('.row .text').first()).toHaveText('Welcome to HissyPad')
})

test('the Move to… menu closes on Escape and on a click elsewhere', async ({ page }) => {
  await page.goto('/#pad')
  await newPad(page)
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.keyboard.press('Escape')
  await openPad(page, /^Inbox/)
  await page.getByRole('button', { name: 'Select line' }).first().click()
  const button = page.getByRole('button', { name: 'Move to…' })
  await button.scrollIntoViewIfNeeded()
  await button.click()
  await expect(page.getByRole('menuitem')).toHaveCount(2) // No pad, Work
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await button.click()
  await expect(page.getByRole('menuitem')).toHaveCount(2) // No pad, Work
  await page.locator('h1').click()
  await expect(page.getByRole('menuitem')).toHaveCount(0)
})

// At phone width the bar is the phone app's: two rows that do not scroll, with Hour…,
// the open / doing / done switch and "done editing" floating above it, and a +
// over the pad when nothing is open.
test('at phone width the toolbar does not scroll, and the floating buttons are there', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone width only')
  await page.goto('/#pad')
  const add = page.getByRole('button', { name: 'Add a line at the top' })
  await expect(add).toBeVisible()
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await expect(add).toHaveCount(0)
  const bar = page.getByRole('toolbar', { name: 'Selected lines' })
  const view = page.viewportSize()!
  expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  for (const name of ['Outdent', 'Move to top', 'Add a line below', 'Add a sub item', 'Fold', 'Copy, cut and paste', 'More actions', 'Archive']) {
    const box = (await bar.getByRole('button', { name, exact: true }).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
    expect(box.width).toBeGreaterThanOrEqual(30)
  }
  // Done floats as a switch with three sides, not a button on the bar.
  await expect(bar.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0)
  await page.getByRole('radio', { name: 'Doing' }).click()
  await expect(page.locator('.row.is-doing')).toHaveCount(1)
  await page.getByRole('radio', { name: 'Done' }).click()
  await expect(page.locator('.row.is-done')).toHaveCount(2)
  await page.getByRole('radio', { name: 'Open' }).click()
  await page.getByRole('button', { name: 'Clear selection', exact: true }).click()
  await expect(bar).toHaveCount(0)
  await expect(add).toBeVisible()
})

test('the floating + adds a line at the top on a tap, and where it is dropped on a drag', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone width only')
  await page.goto('/#pad')
  const add = page.getByRole('button', { name: 'Add a line at the top' })
  // Count only once the welcome lines are drawn.
  await expect(page.locator('.row', { hasText: 'Oat milk' })).toBeVisible()
  const before = await page.locator('.row').count()
  const from = (await add.boundingBox())!
  const row = (await page.locator('.row', { hasText: 'Oat milk' }).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(row.x + 80, row.y + row.height + 2, { steps: 8 })
  await expect(page.locator('.new-row')).toHaveCount(1)
  await page.mouse.up()
  await expect(page.locator('.row')).toHaveCount(before + 1)
  await page.keyboard.type('Bread')
  const texts = await page.locator('.row').evaluateAll((els) => els.map((el) => (el.querySelector('textarea')?.value ?? el.querySelector('.text')?.textContent ?? '').trim()))
  expect(texts.indexOf('Bread')).toBe(texts.indexOf('Oat milk') + 1)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await add.click()
  await expect(page.locator('.row')).toHaveCount(before + 2)
  await expect(page.locator('.row').first().locator('textarea')).toBeFocused()
})

// On a desktop the floating buttons sit above the right end of the bar too, and the + over
// the pad when nothing is open.
test('on a desktop the floating buttons sit above the bar, on screen', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'desktop only')
  await page.goto('/#pad')
  await expect(page.getByRole('button', { name: 'Add a line at the top' })).toBeVisible()
  await page.getByRole('button', { name: 'Select line' }).first().click()
  const bar = (await page.getByRole('toolbar', { name: 'Selected lines' }).boundingBox())!
  const view = page.viewportSize()!
  for (const el of [...['Put in an hour', 'Clear selection'].map((name) => page.getByRole('button', { name, exact: true })), page.getByRole('radiogroup', { name: 'Line state' })]) {
    const box = (await el.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y)
    expect(box.x + box.width).toBeLessThanOrEqual(Math.min(view.width, bar.x + bar.width + 1))
  }
  await page.getByRole('radio', { name: 'Doing' }).click()
  await expect(page.locator('.row.is-doing')).toHaveCount(1)
})

// With the sidebar, the new item's card covers the page beside it: the sidebar stays in
// view, and a press on it keeps the item, closes the card and lands on what was pressed.
test('the new item\'s card leaves the sidebar in view, and a press on the sidebar keeps the item', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 900, 'the sidebar is at 900px and wider')
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'New item' }).click()
  const card = page.locator('dialog.create')
  await expect(card).toBeVisible()
  const side = (await page.locator('.top.side').boundingBox())!
  expect((await card.boundingBox())!.x).toBeGreaterThanOrEqual(side.x + side.width - 1)
  await page.keyboard.type('Beside the sidebar')
  const today = (await page.locator('.top.side').getByRole('button', { name: /^Today/ }).boundingBox())!
  await page.mouse.click(today.x + today.width / 2, today.y + today.height / 2)
  await expect(card).toHaveCount(0)
  await expect(page).toHaveURL(/\/today$/)
  await page.goto('/#pad')
  await expect(page.locator('.row .text', { hasText: /^Beside the sidebar$/ })).toBeVisible()
})

// Share paints the lines on a canvas, which jsdom has none of. It is the last line of the
// Copy… dropdown, and its dialog asks what to send: the picture or the same lines as text.
test('Share, in the copy dropdown, shows the selected lines as a picture or as text', async ({ page }, info) => {
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Select line' }).first().click()
  const bar = page.getByRole('toolbar', { name: 'Selected lines' })
  await expect(bar.getByRole('button', { name: /^Share/ })).toHaveCount(0)
  await bar.getByRole('button', { name: 'Copy, cut and paste' }).click()
  await page.getByRole('menuitem', { name: 'Share…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Share' })
  await expect(dialog).toBeVisible()
  const kinds = dialog.getByRole('group', { name: 'Share as' })
  await expect(kinds.getByRole('button', { name: 'Image' })).toHaveAttribute('aria-pressed', 'true')
  const img = dialog.getByRole('img')
  await expect(img).toHaveAttribute('alt', /A picture of the \d+ lines/)
  // The picture has the lines in it: far taller than its footer alone, and twice the layout's width.
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(880)
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBeGreaterThan(300)
  await expect(dialog.getByRole('link', { name: 'Download' })).toHaveAttribute('download', 'hissypad.png')
  await expect(dialog.getByRole('button', { name: 'Copy image' })).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/share-${info.project.name}.png` })

  // Text: the same lines as the outline Copy writes, with no picture and nothing to download.
  await kinds.getByRole('button', { name: 'Text', exact: true }).click()
  await expect(kinds.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(img).toBeHidden()
  await expect(dialog.locator('.words')).toHaveText(/^- \S/)
  await expect(dialog.getByRole('link', { name: 'Download' })).toBeHidden()
  await expect(dialog.getByRole('button', { name: 'Copy text' })).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/share-text-${info.project.name}.png` })
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  // The lines are still selected: sharing changed nothing. The choice is kept for the next one.
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Copy, cut and paste' }).click()
  await page.getByRole('menuitem', { name: 'Share…' }).click()
  await expect(page.getByRole('dialog', { name: 'Share' }).getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

// More > Invert order: the selected lines trade places, the first with the last.
test('Invert order, under More, turns the selected lines round', async ({ page }, info) => {
  await page.goto('/#pad')
  const row = (text: string) => page.locator('.row', { has: page.locator('.text', { hasText: new RegExp(`^${text}$`) }) })
  const kids = () => page.locator('.row[aria-level="2"] .text').allInnerTexts()
  const before = ['Oat milk', 'Eggs', 'Kitchen towels']
  await expect.poll(async () => (await kids()).filter((t) => before.includes(t))).toEqual(before)

  // One line has no order to invert.
  await row('Oat milk').getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Invert order' })).toBeDisabled()
  await page.keyboard.press('Escape')

  await row('Kitchen towels').getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: 'More actions' }).click()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/invert-menu-${info.project.name}.png` })
  await page.getByRole('menuitem', { name: 'Invert order' }).click()
  await expect.poll(async () => (await kids()).filter((t) => before.includes(t))).toEqual(['Kitchen towels', 'Eggs', 'Oat milk'])
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/invert-done-${info.project.name}.png` })
})

// A sub item is not taken out from under its line (2026-12-27): Move to… gives it the pad,
// and it says so where it is.
test('Move to… on a sub item gives it the pad and leaves it under its line', async ({ page }, info) => {
  await page.goto('/#pad')
  await newPad(page)
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.keyboard.press('Escape')
  await openPad(page, /^Inbox/)
  const texts = await page.locator('.row .text').allTextContents()
  // The welcome's second line is under its first.
  await page.getByRole('button', { name: 'Select line' }).nth(1).click()
  const button = page.getByRole('button', { name: 'Move to…' })
  // The button says where the line is now.
  await expect(button).toHaveText('Inbox')
  await button.scrollIntoViewIfNeeded()
  await button.click()
  await page.getByRole('menuitem', { name: 'Work' }).click()
  await expect(page.getByRole('status')).toContainText('1 line now of “Work”, still under its line.')
  await expect(page.locator('.row > .slot.going')).toHaveCount(0)
  const sub = page.locator('.row').nth(1)
  await expect(sub.locator('.slot.source')).toHaveText('Work')
  await expect(button).toHaveText('Work')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sub-item-pad-${info.project.name}.png` })
  await page.getByRole('button', { name: 'Clear selection' }).click()
  // Still the second line of the Inbox, under the first, with its pad said.
  await expect(page.locator('.row .text')).toHaveText(texts.map((t, i) => (i === 1 ? `${t}Work` : t)))
  await expect(sub.locator('.slot.source')).toHaveText('Work')
  await openPad(page, /^Work/)
  await expect(page.locator('.row .text').filter({ hasText: texts[1]! })).toHaveCount(0)
})
