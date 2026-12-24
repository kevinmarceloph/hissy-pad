import { expect, test } from '@playwright/test'
import { expectMode, expectWaiting, goPads, openPad, padTab, toList } from './nav'

// An open hour is drawn by the pad itself (the store shows that hour: openSlot), so this
// checks in a real browser what the shared screens' tests cannot: that the pad's rows,
// keys and toolbar work inside the React Native screens of Hours.
test('an open hour edits its lines with the pad\'s own rows, keys and toolbar', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hours', exact: true }).click()

  // Hours opens on the hour in progress, alone on the screen. The empty space under its lines takes a tap for a
  // new line, which goes to the top of the Inbox, in the hour. There is no field for it.
  await expect(page.locator('.hours input, .hours textarea')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add a line to this hour' }).click()
  await page.keyboard.type('Write the proposal')
  const rows = page.locator('.hour-lines .row')
  await expect(rows).toHaveCount(1)
  // The hour's first item is drawn as a card.
  await expect(rows.first()).toHaveClass(/in-card card-only/)
  // The strip of the day's hours: a press on a box goes to that hour, and a drag along the
  // strip goes through the hours it passes, staying on the one it is let go on.
  const head = page.locator('.hours [role="heading"][aria-level="1"]')
  await page.getByRole('button', { name: /^Go to 9am($|,)/ }).click()
  await expect(head).toHaveAttribute('aria-label', /^9am, /)
  const a = (await page.getByRole('button', { name: /^Go to 3am($|,)/ }).boundingBox())!
  const b = (await page.getByRole('button', { name: /^Go to 6am($|,)/ }).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 - 20, b.y + b.height / 2, { steps: 4 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 })
  await expect(head).toHaveAttribute('aria-label', /^6am, /)
  await page.mouse.up()
  await expect(head).toHaveAttribute('aria-label', /^6am, /)
  // (Unless the clock is in 6am itself: then the screen is already back on the hour it is now.)
  const backToNow = page.getByRole('button', { name: 'Back to the hour it is now' })
  if (await backToNow.count()) await backToNow.click()
  await expect(rows).toHaveCount(1)
  // The hour's two arrows: an hour on has no lines, and an hour back is the hour with its own.
  const hourNow = (await head.getAttribute('aria-label'))!.split(',')[0]!
  await page.getByRole('button', { name: /^Next hour, / }).click()
  await expect(head).not.toHaveAttribute('aria-label', new RegExp(`^${hourNow}, `))
  await expect(rows).toHaveCount(0)
  await page.getByRole('button', { name: /^Previous hour, / }).click()
  await expect(head).toHaveAttribute('aria-label', new RegExp(`^${hourNow}, `))
  await expect(rows).toHaveCount(1)
  // Another day, the same hour: the double arrows around the hour's, and the calendar behind
  // the day beside the hour. A day away the hour has no lines; back on it, it has its own.
  // Over the hour's card, at its right: the round buttons Sort's and the new item's cards have.
  const tools = (await page.locator('.card-tools .card-fab').boundingBox())!
  const first = (await page.locator('.row.card-first, .row.card-only').first().boundingBox())!
  expect(tools.y + tools.height).toBeLessThanOrEqual(first.y)
  expect(await page.locator('.card-tools button').evaluateAll((els) => els.map((el) => el.getAttribute('title')))).toEqual(['Put in an hour', 'Later: remind me now or on a later day', 'Move to another pad or a sub-pad', 'Focus: this line and what is under it, alone on the screen'])
  await page.getByRole('button', { name: 'Later day', exact: true }).click()
  await expect(head).toHaveAttribute('aria-label', new RegExp(`^${hourNow}, `))
  await expect(rows).toHaveCount(0)
  await page.getByRole('button', { name: 'Earlier day' }).click()
  await expect(rows).toHaveCount(1)
  await page.getByRole('button', { name: 'Pick a day' }).click()
  await page.getByRole('button', { name: 'Earlier month' }).click()
  await page.getByRole('button', { name: / 15$/ }).click()
  await expect(rows).toHaveCount(0)
  await page.getByRole('button', { name: 'Pick a day' }).click()
  await page.getByRole('button', { name: 'Back to today' }).click()
  await expect(rows).toHaveCount(1)
  // The list of every hour has no way in any more (deprecated 2026-12-03).
  await expect(page.getByRole('button', { name: 'Show every hour' })).toHaveCount(0)
  // The line keeps its chip in its own hour, which is the hour it is now: "Now 1am".
  await expect(rows.first().locator('.slot')).toHaveText(/^Now \d{1,2}(am|pm)$/)

  // The pad's keys: Return opens the next line right under this one, Tab puts it inside.
  // (A press at the right end of the line: the card's line is larger, so its middle is in the words.)
  const line = rows.first().locator('.text')
  await line.click({ position: { x: (await line.boundingBox())!.width - 4, y: 8 } })
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('draft the intro')
  await expect(rows).toHaveCount(2)
  await page.keyboard.press('Tab')
  await expect(rows.nth(1)).toHaveCSS('--depth', '1')

  // Escape leaves the cursor on the line, Space selects it, and the pad's toolbar is there for it.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await expect(rows.nth(1)).toHaveClass(/is-selected/)
  await expect(page.getByRole('button', { name: 'Put in an hour', exact: true })).toBeVisible()
  await page.getByRole('radiogroup', { name: 'Line state' }).getByRole('radio', { name: 'Done', exact: true }).click()
  await expect(rows.nth(1)).toHaveClass(/is-done/)
  // The pad's undo, from the keyboard.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(rows.nth(1)).not.toHaveClass(/is-done/)

  // The hour's row shows no done-out-of-all count, and nothing crossed out (undone above).
  // (In the Hours screen: the sidebar's Hours item has the hours planned, "1/9".)
  await expect(page.locator('.hours').getByText(/^\d+\/\d+$/)).toHaveCount(0)
  await expect(page.locator('.hours').getByText(/^✕\d+$/)).toHaveCount(0)
  // The lines are the Inbox's: it has what has an hour in its bottom section.
  await goPads(page)
  await openPad(page, /^Inbox/)
  await expect(page.locator('.pad .row').filter({ hasText: 'Write the proposal' })).toHaveCount(0)
  await page.locator('.pad .section-head button', { hasText: 'Scheduled' }).click()
  await expect(page.locator('.pad .section-head ~ .row').filter({ hasText: 'Write the proposal' })).toHaveCount(1)
  // Today is the view of the day, a mode of its own: it shows them and nothing else.
  await toList(page)
  await expect(padTab(page, /^Today/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  // (The lines with an hour are under their own heading again, 2026-12-10.)
  await expect(page.getByRole('button', { name: 'Hourly Items, 1 line' })).toBeVisible()
  await expect(page.locator('.pad .row')).toHaveCount(2)
  await expect(page.locator('.pad .row').first()).toContainText('Write the proposal')
  await expect(page.locator('.pad .row').nth(1)).toContainText('draft the intro')
})

// The toolbar is the pad's, with what an hour needs and without what it cannot do.
test('in an open hour the toolbar offers Out of this hour, not Make pad, and its lines reorder', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hours', exact: true }).click()
  await page.getByRole('button', { name: 'Add a line to this hour' }).click()
  await page.keyboard.type('Call the bank')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Send invoice')
  await page.keyboard.press('Escape')
  const rows = page.locator('.hour-lines .row')
  await expect(rows).toHaveCount(2)
  // The hour's own screen has no count of its lines.
  await expect(page.getByLabel('0 of 2 done')).toHaveCount(0)
  // (One Esc left the line with the cursor on it, not selected.)
  await expect(rows.nth(1)).not.toHaveClass(/is-selected/)

  await rows.first().getByRole('button', { name: 'Select line' }).click()
  // The hour's lines reorder: both are the Inbox's first lines, so the first can go down and not up.
  await expect(page.getByRole('button', { name: 'Move up', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Move down', exact: true }).click()
  await expect(rows.first()).toContainText('Send invoice')
  await expect(rows.nth(1)).toContainText('Call the bank')
  await page.getByRole('button', { name: 'Move up', exact: true }).click()
  await expect(rows.first()).toContainText('Call the bank')

  const more = page.getByRole('button', { name: 'More actions', exact: true })
  await more.scrollIntoViewIfNeeded()
  await more.click()
  await expect(page.getByRole('menuitem', { name: 'Make pad' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Out of this hour' }).click()
  await expect(rows).toHaveCount(1)
  await expect(page.getByText('Took 1 line out of the hour.')).toBeVisible()

  // An archived line stays among the hour's lines, with a mark at its right that brings it
  // back. No blank line is made for the hour.
  await rows.first().getByRole('button', { name: 'Select line' }).click()
  await page.getByTitle(/^Archive: out of the pad/).click()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toHaveClass(/is-archived/)
  await rows.first().getByRole('button', { name: 'Archived. Press to unarchive.' }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).not.toHaveClass(/is-archived/)

  // No Fresh start on an hour any more. The floating + opens a new line in the hour.
  await expect(page.getByRole('button', { name: /^Fresh start/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'New line in this hour' }).click()
  await page.keyboard.type('Renew the passport')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(rows.filter({ hasText: 'Renew the passport' })).toHaveCount(1)

  // The floating search button opens Search for this hour: the line picked is put in it,
  // and the view stays in Hours. A hit says how many lines are under it.
  await page.getByRole('button', { name: 'Find a line in a pad for this hour' }).click()
  const search = page.getByRole('dialog', { name: /^Find a line for Today/ })
  await search.getByRole('combobox').fill('bank')
  await expect(search.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(search).toBeHidden()
  await expect(rows.filter({ hasText: 'Call the bank' })).toHaveCount(1)

  // Hours has no Today button (2026-12-10): the nav's Today is the way. The line is in its
  // list, and a line added there is given to the day with no hour.
  await expect(page.getByRole('button', { name: /^Today: / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Call the bank' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: /^Hourly Items, / })).toHaveCount(1)
  // Given to tonight from the picker's large box, it is under Tonight, which folds away and opens.
  await rows.filter({ hasText: 'Call the bank' }).getByRole('button', { name: 'Select line' }).click()
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  await page.getByRole('dialog', { name: 'Pick an hour' }).getByRole('button', { name: 'Tonight', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(rows.filter({ hasText: 'Call the bank' }).locator('.slot')).toHaveText('Tonight')
  const tonight = page.getByRole('button', { name: /^Tonight, 1 line$/ })
  await tonight.click()
  await expect(tonight).toHaveAttribute('aria-expanded', 'false')
  await expect(rows.filter({ hasText: 'Call the bank' })).toHaveCount(0)
  await tonight.click()
  await expect(rows.filter({ hasText: 'Call the bank' })).toHaveCount(1)
  const before = await rows.count()
  await page.getByRole('button', { name: 'New line in Today' }).click()
  await page.keyboard.type('Water the plants')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(rows).toHaveCount(before + 1)
  await expect(rows.filter({ hasText: 'Water the plants' })).toHaveCount(1)
  await expect(rows.filter({ hasText: 'Water the plants' }).locator('.slot')).toHaveText('Today')
  await expectMode(page, 'Today')
  // Its tab counts the lines still waiting for an hour.
  await expectWaiting(page, '[1-9]\\d*')
})

// The hour picker in a real browser: hours that are apart with a tap on each, and on a
// touch screen a swipe that goes down from one row of hours to the next.
test('the hour picker takes hours that are apart, and a swipe across its rows', async ({ page, hasTouch }) => {
  await page.goto('/#pad')
  const row = page.locator('.pad .row').filter({ hasText: 'Kitchen towels' })
  await row.locator('.text').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  const open = page.getByRole('button', { name: 'Put in an hour', exact: true })
  await open.click()
  const picker = page.getByRole('dialog', { name: 'Pick an hour' })
  const hour = (name: string) => picker.getByRole('checkbox', { name: new RegExp(`^${name}(, now)?$`) })
  // Tomorrow: an hour of today that has passed only asks at its first tap (2026-12-15).
  await picker.getByRole('button', { name: 'The day after' }).click()
  await hour('9am').click()
  await hour('2pm').click()
  await hour('3pm').click()
  await hour('3pm').click()
  await picker.getByRole('button', { name: 'Put in Tomorrow 9am, 2pm' }).click()
  await expect(row.locator('.slot')).toHaveText('Tomorrow 9am, 2pm')

  test.skip(!hasTouch, 'the swipe below is a finger\'s')
  await open.click()
  // 10am is in the second row of six and 1pm in the third.
  const from = (await hour('10am').boundingBox())!
  const to = (await hour('1pm').boundingBox())!
  expect(to.y).toBeGreaterThan(from.y)
  const cdp = await page.context().newCDPSession(page)
  const at = (k: number) => ({ x: from.x + from.width / 2 + (to.x - from.x) * k, y: from.y + from.height / 2 + (to.y - from.y) * k })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] })
  for (const k of [0.25, 0.5, 0.75, 1]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(k)] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await picker.getByRole('button', { name: 'Put in Tomorrow 10am-2pm' }).click()
  await expect(row.locator('.slot')).toHaveText('Tomorrow 10am-2pm')
})

// Hours' settings are a row of the Settings screen (the gear), not a menu on the list of hours.
test('Settings has the hour a day starts at and the chimes', async ({ page }) => {
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('region', { name: 'Settings' }).getByRole('button', { name: 'Day start and chimes' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hours settings' })
  await expect(dialog.getByRole('heading', { name: 'Day starts at 12am' })).toBeVisible()
  await dialog.getByRole('radio', { name: '6am' }).click()
  await expect(dialog.getByRole('heading', { name: 'Day starts at 6am' })).toBeVisible()
  await expect(dialog.getByRole('group', { name: 'Chime at' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  // Hours has no menu of its own.
  await page.getByRole('button', { name: 'Hours', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Hours menu' })).toHaveCount(0)
})
