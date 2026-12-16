import { expect, test } from '@playwright/test'
import { pickLater } from './later'
import { expectLater, expectPadOpen, goLater, goPads, isDesk, newPad, openPad } from './nav'

const SHOTS = process.env.BOOMERANG_SHOTS // a directory: save screenshots of each step

// Later, end to end in a real browser: the floating button is on screen with the others
// (five round buttons and the switch on one line of a phone), the picker gives the line a
// reminder for tomorrow, the Inbox leaves it out until then and Later lists it under the
// day's heading; the same button's picker says Now, and the line is back in the Inbox,
// underlined, with its flag.
test('a line is given a reminder from the floating button, and Later lists it', async ({ page }, info) => {
  await page.goto('/#pad')
  // Move to… floats only when there is a pad to move to: make one, and come back to the Inbox.
  await newPad(page)
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.keyboard.press('Escape')
  await openPad(page, /^Inbox/)
  await page.getByRole('button', { name: 'Select line' }).first().click()

  // Every floating button is inside the window and is the thing under its own centre.
  const view = page.viewportSize()!
  const floating = page.locator('.fab button')
  await expect(floating).toHaveCount(7) // hour, Later, move, three states, done editing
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

  await page.getByRole('button', { name: /^Later:/ }).click()
  await expect(page.getByRole('button', { name: 'Later month' })).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/2-picker-${info.project.name}.png` })
  await pickLater(page, 1)
  await expect(page.getByRole('status')).toContainText('1 line is in Later until tomorrow')
  await expect(page.locator('.row .text').first()).not.toHaveText('Welcome to HissyPad')
  await expect(page.locator('.row .text', { hasText: /^Welcome to HissyPad$/ })).toHaveCount(0)

  await goLater(page)
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toBeVisible()
  const out = page.locator('.row', { has: page.locator('.text', { hasText: /^Welcome to HissyPad/ }) })
  await expect(out).toBeVisible()
  await expect(out.locator('.slot.source')).toHaveText('Inbox')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-later-${info.project.name}.png` })

  await out.locator('.bullet').click()
  await page.getByRole('button', { name: /^Later:/ }).click()
  await page.getByRole('button', { name: 'Now', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('1 line is in Later, under Now.')
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Now' })).toBeVisible()
  // Back in the Inbox, where it was: underlined, with the flag that says Now.
  await goPads(page)
  const back = page.locator('.row').first()
  await expect(back.locator('.text .fresh')).toHaveText('Welcome to HissyPad')
  await expect(back.locator('.slot.later.is-back')).toHaveText('Now')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/3-inbox-${info.project.name}.png` })
})

// The same button among a card's floating buttons: Sort's, where the card moves on, and the
// new item's, where the card stays up with the day on it.
test('Sort\'s card gives its line a reminder and deals the next one', async ({ page }, info) => {
  await page.goto('/#sort')
  const text = page.getByRole('textbox', { name: 'Line text' })
  await expect(text).toHaveText('Welcome to HissyPad')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/4-sort-card-${info.project.name}.png` })
  await page.locator('.card-fab').getByRole('button', { name: /^Later:/ }).click()
  await pickLater(page, 3)
  await expect(page.getByRole('status')).toContainText('1 line is in Later until')
  await expect(text).toHaveText('A line has a when and a where')
  await page.goto('/#pad')
  await expectPadOpen(page, /^Inbox/)
  await expect(page.locator('.row .text', { hasText: /^Welcome to HissyPad$/ })).toHaveCount(0)
  await goLater(page)
  await expectLater(page)
  await expect(page.locator('.row .text', { hasText: /^Welcome to HissyPad/ })).toBeVisible()
})

test('the new item\'s card gives the item a reminder from the start, and No reminder takes it off', async ({ page }, info) => {
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'New item' }).click()
  const card = page.locator('dialog.create')
  await card.locator('.sort-text').fill('renew the passport')
  await card.getByRole('button', { name: /^Later:/ }).click()
  await pickLater(page, 1)
  await expect(card.locator('.sort-top .slot')).toHaveText('Later: Tomorrow')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-create-card-${info.project.name}.png` })
  await card.getByRole('button', { name: 'Add', exact: true }).click()
  // The Inbox has it at its bottom, under Later, which is folded until it is opened.
  await expect(page.locator('.row .text', { hasText: /^renew the passport/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Later, 1 line' }).click()
  await expect(page.locator('.section-head ~ .row .text', { hasText: /^renew the passport/ })).toHaveCount(1)
  await goLater(page)
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toBeVisible()
  const out = page.locator('.row', { has: page.locator('.text', { hasText: /^renew the passport/ }) })

  // The picker for a line that has a reminder offers No reminder.
  await out.getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: /^Later:/ }).click()
  await page.getByRole('button', { name: 'No reminder' }).click()
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toHaveCount(0)
  // In the Inbox again, at the top, where it was made.
  await goPads(page)
  await expect(page.locator('.row .text').first()).toHaveText('renew the passport')
})

// The cards have the pad's round buttons in the same order: floating at the bottom right over
// the new item's card, and in Sort a row at the title's right end, over the card and clear of
// it. The pad icon stays at the card's top right.
test('a card has hour, Later and move, and keeps the pad icon at its top right', async ({ page }, info) => {
  // A pad to move to (Today is a view, not a place), then Sort on the Inbox.
  await page.goto('/#pad')
  await newPad(page)
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await page.keyboard.press('Escape')
  await openPad(page, /^Inbox/)
  await page.getByRole('button', { name: 'Sort', exact: true }).click()
  const names = (scope: ReturnType<typeof page.locator>) => scope.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))
  await expect(page.getByRole('textbox', { name: 'Line text' })).toHaveText('Welcome to HissyPad')
  expect(await names(page.locator('.sort-card .sort-top button'))).toEqual(['See it in the pad'])
  expect(await names(page.locator('.card-fab button'))).toEqual(['Put in an hour', 'Later: remind me now or on a later day', 'Move to…', 'Focus'])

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
  await expect(page.getByRole('textbox', { name: 'Line text' })).toHaveText('A line has a when and a where')

  await page.goto('/#pad')
  await page.getByRole('button', { name: 'New item' }).click()
  const card = page.locator('dialog.create')
  await expect(card.locator('.sort-text')).toBeVisible()
  expect(await names(card.locator('.sort-top button'))).toEqual(['See it in the pad'])
  expect(await names(card.locator('.card-fab button'))).toEqual(['Put in an hour', 'Later: remind me now or on a later day', 'Move to…', 'Focus'])
  // As in Sort: a row over the card, clear of it.
  const row = (await card.locator('.card-fab').boundingBox())!
  const newCard = (await card.locator('.sort-card').boundingBox())!
  expect(row.y + row.height).toBeLessThanOrEqual(newCard.y)
  expect(await card.locator('.card-fab').evaluate((el) => getComputedStyle(el).position)).toBe('static')
  await card.locator('.sort-text').fill('buy stamps')
  await card.getByRole('button', { name: 'Move to…' }).click()
  await page.getByRole('menuitem', { name: 'Work' }).click()
  await expect(card.getByLabel('Where the new item goes')).toHaveValue(/.+/)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-create-buttons-${info.project.name}.png` })
  await card.getByRole('button', { name: 'Add', exact: true }).click()
  await openPad(page, /^Work/)
  await expect(page.locator('.row .text').first()).toHaveText('buy stamps')
})

// Lines with reminders for different days, picked together in Later: the picker still offers No reminder.
test('No reminder is offered for a selection with different days', async ({ page }, info) => {
  await page.goto('/#pad')
  const rows = page.locator('.row')
  const first = async () => (await rows.locator('.text').first().textContent())!
  const a = await first()
  await rows.first().getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: /^Later:/ }).click()
  await pickLater(page, 1)
  const b = await first()
  await rows.first().getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: /^Later:/ }).click()
  await pickLater(page, 3)
  await goLater(page)
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toBeVisible()

  const row = (t: string) => rows.filter({ has: page.locator('.text', { hasText: t }) })
  await row(a).getByRole('button', { name: 'Select line' }).click()
  await row(b).getByRole('button', { name: 'Select line' }).click()
  await expect(row(a)).toHaveAttribute('aria-selected', 'true')
  await expect(row(b)).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: /^Later:/ }).click()
  const none = page.getByRole('button', { name: 'No reminder' })
  await expect(none).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/10-no-reminder-many-${info.project.name}.png` })
  await none.click()
  await expect(page.getByRole('status')).toContainText('No reminder.')
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toHaveCount(0)
})

// Scheduled or in Later, never both (Kevin, 2026-12-11): a line waiting in Later that is
// given a day leaves Later for Today, and from Today the Later button takes its day off.
test('a line of Later given a day leaves Later, and one of Today sent to Later leaves Today', async ({ page }, info) => {
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.getByRole('button', { name: /^Later:/ }).click()
  await pickLater(page, 1)
  await expect(page.getByRole('status')).toContainText('1 line is in Later until tomorrow')

  // In Later, the hour picker gives it to today.
  await goLater(page)
  const waiting = page.locator('.row', { has: page.locator('.text', { hasText: /^Welcome to HissyPad/ }) })
  await waiting.locator('.bullet').click()
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  await page.getByRole('dialog', { name: 'Pick an hour' }).getByRole('button', { name: 'Today, no hour' }).click()
  await expect(page.getByRole('status')).toContainText('1 line is for Today, with no hour.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Tomorrow, / })).toHaveCount(0)
  await expect(waiting).toHaveCount(0)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-later-empty-${info.project.name}.png` })

  // Today has it, with no reminder's flag.
  if (isDesk(page)) await page.getByRole('button', { name: 'Today', exact: true }).click()
  else await page.getByRole('tab', { name: /^Today/ }).click()
  const today = page.locator('.pad .row', { has: page.locator('.text', { hasText: /^Welcome to HissyPad/ }) })
  await expect(today).toHaveCount(1)
  await expect(today.locator('.slot.later')).toHaveCount(0)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-today-${info.project.name}.png` })

  // From Today, Later's Now takes the day off: Today lets go of it and Later lists it.
  await today.locator('.bullet').click()
  await page.getByRole('button', { name: /^Later:/ }).click()
  await page.getByRole('button', { name: 'Now', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('1 line is in Later, under Now.')
  await page.keyboard.press('Escape')
  await expect(today).toHaveCount(0)
  await goLater(page)
  await expect(page.getByRole('heading', { name: 'Now' })).toBeVisible()
  await expect(waiting).toHaveCount(1)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-later-now-${info.project.name}.png` })
})
