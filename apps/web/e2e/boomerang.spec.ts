import { expect, test } from '@playwright/test'
import { pickLater } from './later'

const SHOTS = process.env.BOOMERANG_SHOTS // a directory: save screenshots of each step

// Boomerang, end to end in a real browser: the floating button is on screen with the others
// (five round buttons and the switch on one line of a phone), the picker sends the line out
// until tomorrow, and the Inbox has it as a row under its own lines, under the day's heading;
// the same button's picker calls it back, to the top of the Inbox.
test('a line goes out on a boomerang from the floating button, and the Inbox lists it', async ({ page }, info) => {
  await page.goto('/#pads')
  // Move to… floats only when there is a pad to move to: make one, and come back to the Inbox.
  await page.getByRole('button', { name: 'New pad' }).click()
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: /^Inbox/ }).click()
  await page.getByRole('button', { name: 'Select line' }).first().click()

  // Every floating button is inside the window and is the thing under its own centre.
  const view = page.viewportSize()!
  const floating = page.locator('.fab button')
  await expect(floating).toHaveCount(8) // hour, category, boomerang, move, three states, done editing
  for (const button of await floating.all()) {
    const box = (await button.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
    const onTop = await button.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return hit === el || el.contains(hit)
    })
    expect(onTop).toBe(true)
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-buttons-${info.project.name}.png` })

  await page.getByRole('button', { name: /^Later/ }).click()
  await expect(page.getByRole('button', { name: 'Later month' })).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-picker-${info.project.name}.png` })
  await pickLater(page, 1)
  await expect(page.getByRole('status')).toContainText('1 line is out until tomorrow')
  await expect(page.locator('.row .text').first()).not.toHaveText('Welcome to HissyPad')

  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toBeVisible()
  const out = page.locator('.row', { has: page.locator('.text', { hasText: /^Welcome to HissyPad$/ }) })
  await expect(out).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-inbox-${info.project.name}.png` })

  // It is still a row of the pad shown, but it has been let go of.
  await expect(out).toHaveAttribute('aria-selected', 'false')
  await out.locator('.bullet').click()
  await page.getByRole('button', { name: /^Later/ }).click()
  await page.getByRole('button', { name: 'Back now' }).click()
  await expect(page.getByRole('status')).toContainText('Back in the Inbox.')
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toHaveCount(0)
  // Back at the top of the Inbox.
  await expect(page.locator('.row .text').first()).toHaveText('Welcome to HissyPad')
})

// The same button among a card's floating buttons: Sort's, where the card moves on, and the
// new item's, where the card stays up with the day on it.
test('Sort\'s card sends its line out on a boomerang and deals the next one', async ({ page }, info) => {
  await page.goto('/#sort')
  const text = page.getByRole('textbox', { name: 'Line text' })
  await expect(text).toHaveText('Welcome to HissyPad')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-sort-card-${info.project.name}.png` })
  await page.locator('.card-fab').getByRole('button', { name: /^Later/ }).click()
  await pickLater(page, 3)
  await expect(page.getByRole('status')).toContainText('1 line is out until')
  await expect(text).toHaveText('Today')
  await page.goto('/#pads')
  await expect(page.getByRole('tab', { name: /^Inbox/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('heading', { name: 'Later' })).toBeVisible()
  await expect(page.locator('.row .text', { hasText: /^Welcome to HissyPad$/ })).toBeVisible()
})

test('the new item\'s card sends the item out from the start, and can call it back', async ({ page }, info) => {
  await page.goto('/#pads')
  await page.getByRole('button', { name: 'New item' }).click()
  const card = page.locator('dialog.create')
  await card.locator('.sort-text').fill('renew the passport')
  await card.getByRole('button', { name: /^Later/ }).click()
  await pickLater(page, 1)
  await expect(card.locator('.sort-top .slot')).toHaveText('Out until Tomorrow')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-create-card-${info.project.name}.png` })
  await card.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.locator('.row .text').first()).not.toHaveText('renew the passport')
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toBeVisible()
  const out = page.locator('.row', { has: page.locator('.text', { hasText: /^renew the passport$/ }) })

  // The picker for a line that is out offers Back now.
  await out.getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: /^Later/ }).click()
  await page.getByRole('button', { name: 'Back now' }).click()
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toHaveCount(0)
  // Back at the top of the Inbox.
  await expect(page.locator('.row .text').first()).toHaveText('renew the passport')
})

// The cards have the pad's round buttons in the same order: floating at the bottom right over
// the new item's card, and in Sort a row at the title's right end, over the card and clear of
// it. The pad icon stays at the card's top right.
test('a card has hour, category, boomerang and move, and keeps the pad icon at its top right', async ({ page }, info) => {
  // A pad to move to (Today is a view, not a place), then Sort on the Inbox.
  await page.goto('/#pads')
  await page.getByRole('button', { name: 'New pad' }).click()
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: /^Inbox/ }).click()
  await page.getByRole('button', { name: 'Sort', exact: true }).click()
  const names = (scope: ReturnType<typeof page.locator>) => scope.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))
  await expect(page.getByRole('textbox', { name: 'Line text' })).toHaveText('Welcome to HissyPad')
  expect(await names(page.locator('.sort-card .sort-top button'))).toEqual(['See it in the pad'])
  expect(await names(page.locator('.card-fab button'))).toEqual(['Put in an hour', 'Give a category', 'Later: send out until a later day', 'Move to…'])

  // In Sort they are over the card, not on it, and end at the card's column's right edge or the page's.
  const fab = (await page.locator('.card-fab').boundingBox())!
  const sortCard = (await page.locator('.sort-card').boundingBox())!
  expect(fab.y + fab.height).toBeLessThanOrEqual(sortCard.y)
  expect(fab.x + fab.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(await page.locator('.card-fab').evaluate((el) => getComputedStyle(el).position)).toBe('static')

  // Move to… opens by its button, on screen, and the card moves on.
  await page.locator('.card-fab').getByRole('button', { name: 'Move to…' }).click()
  const item = page.getByRole('menuitem', { name: 'Work' })
  const box = (await item.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-sort-move-${info.project.name}.png` })
  await item.click()
  await expect(page.getByRole('status')).toContainText('Moved to “Work”')
  await expect(page.getByRole('textbox', { name: 'Line text' })).toHaveText('Today')

  await page.goto('/#pads')
  await page.getByRole('button', { name: 'New item' }).click()
  const card = page.locator('dialog.create')
  await expect(card.locator('.sort-text')).toBeVisible()
  expect(await names(card.locator('.sort-top button'))).toEqual(['See it in the pad'])
  expect(await names(card.locator('.card-fab button'))).toEqual(['Put in an hour', 'Give a category', 'Later: send out until a later day', 'Move to…'])
  await card.locator('.sort-text').fill('buy stamps')
  await card.getByRole('button', { name: 'Move to…' }).click()
  await page.getByRole('menuitem', { name: 'Work' }).click()
  await expect(card.getByLabel('Where the new item goes')).toHaveValue(/.+/)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-create-buttons-${info.project.name}.png` })
  await card.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('tab', { name: /^Work/ }).click()
  await expect(page.locator('.row .text').first()).toHaveText('buy stamps')
})

// A category picked on a card shows in front of the card's text, as on a line of the pad.
test('a card shows its line\'s category in front of the text', async ({ page }, info) => {
  const pickNew = async () => {
    const picker = page.getByRole('dialog', { name: 'Pick a category' })
    await picker.getByText('New category').click()
    await picker.getByLabel('Name').fill('Errands')
    await picker.getByLabel('Icon').fill('🛒')
    await picker.getByText('Add', { exact: true }).click()
    await expect(picker).toHaveCount(0)
  }
  await page.goto('/#sort')
  const sort = page.locator('.sort-card')
  await expect(sort.getByRole('textbox', { name: 'Line text' })).toHaveText('Welcome to HissyPad')
  await expect(sort.locator('.sort-line .category')).toHaveCount(0)
  await page.locator('.card-fab').getByRole('button', { name: 'Give a category' }).click()
  await pickNew()
  const badge = sort.getByRole('button', { name: 'Category: Errands, change' })
  await expect(badge).toHaveText('🛒')
  // In front of the text, on its first line.
  const b = (await badge.boundingBox())!
  const t = (await sort.getByRole('textbox', { name: 'Line text' }).boundingBox())!
  expect(b.x + b.width).toBeLessThanOrEqual(t.x)
  expect(b.y).toBeGreaterThanOrEqual(t.y - 2)
  expect(b.y + b.height).toBeLessThanOrEqual(t.y + 30)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/8-sort-category-${info.project.name}.png` })

  await page.goto('/#pads')
  await page.getByRole('button', { name: 'New item' }).click()
  const card = page.locator('dialog.create')
  await card.locator('.sort-text').fill('buy stamps')
  await card.getByRole('button', { name: 'Give a category' }).click()
  await page.getByRole('dialog', { name: 'Pick a category' }).getByText('Errands').click()
  await expect(card.getByRole('button', { name: 'Category: Errands, change' })).toHaveText('🛒')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/9-create-category-${info.project.name}.png` })
})

// Lines out until different days, picked together: the picker still offers Back now.
test('Back now is offered for a selection out until different days', async ({ page }, info) => {
  await page.goto('/#pads')
  const rows = page.locator('.row')
  const first = async () => (await rows.locator('.text').first().textContent())!
  const a = await first()
  await rows.first().getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: /^Later/ }).click()
  await pickLater(page, 1)
  const b = await first()
  await rows.first().getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: /^Later/ }).click()
  await pickLater(page, 3)
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toBeVisible()

  const row = (t: string) => rows.filter({ has: page.locator('.text', { hasText: t }) })
  await row(a).getByRole('button', { name: 'Select line' }).click()
  await row(b).getByRole('button', { name: 'Select line' }).click()
  await expect(row(a)).toHaveAttribute('aria-selected', 'true')
  await expect(row(b)).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: /^Later/ }).click()
  const back = page.getByRole('button', { name: 'Back now' })
  await expect(back).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-back-now-many-${info.project.name}.png` })
  await back.click()
  await expect(page.getByRole('status')).toContainText('Back in the Inbox.')
  await expect(page.getByRole('heading', { name: 'Tomorrow' })).toHaveCount(0)
})
