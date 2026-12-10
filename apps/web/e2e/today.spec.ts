import { expect, test, type Page } from '@playwright/test'
import { pickLater } from './later'
import { expectPadOpen, goPads, newPad, openPad, padNames, toList } from './nav'

// Today is a view, not a pad: the lines given to the day, from every pad. In a real browser:
// a line of the Inbox is given to today with no hour from the toolbar's Hour… picker, Today
// (a mode of its own since 2026-12-04; a tab of the row of pads before) shows it,
// and a line typed there is a line of the Inbox, given to the day too.

// The words of each row on screen, top down, without the chip that says its day or hour.
const lines = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.pad .row')].map((r) =>
      [...(r.querySelector('.text')?.childNodes ?? [])]
        .filter((n) => !(n instanceof HTMLElement && n.classList.contains('slot')))
        .map((n) => n.textContent ?? '')
        .join('')
        .replace(/​/g, ''),
    ),
  )

const SHOTS = process.env.TODAY_SHOTS // a directory: save a screenshot of the Inbox's bottom section

test('a line given to today shows in Hours\' Today, and a line typed there is the Inbox\'s', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  // The Inbox with two lines of its own in place of the welcome sample.
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Enter')
  await page.keyboard.type('call the dentist')
  await page.keyboard.press('Enter')
  await page.keyboard.type('read chapter 13')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  expect(await lines(page)).toEqual(['call the dentist', 'read chapter 13'])
  await toList(page)
  await expect(padNames(page)).toHaveText(['Inbox'])
  await openPad(page, /^Inbox/)
  await expectPadOpen(page, /^Inbox/)

  // The first line, given to today with no hour: the picker's footer has the day's button.
  const dentist = page.locator('.pad .row').filter({ hasText: 'call the dentist' })
  await dentist.locator('.text').click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Pick an hour' })
  await expect(picker.getByRole('button', { name: 'Not scheduled' })).toBeVisible()
  await picker.getByRole('button', { name: 'Today, no hour' }).click()
  await expect(picker).toBeHidden()
  await expect(page.getByRole('status')).toContainText('1 line is for Today, with no hour.')
  // It has a day now. It stays in place in the Inbox while it is selected, with the day on its
  // chip, and goes to the Inbox's bottom section when it is let go of.
  await expect(dentist.locator('.slot')).toHaveText('Today')
  await expect(dentist.locator('.slot')).not.toHaveClass(/is-late/)
  await page.keyboard.press('Escape')
  // (Scheduled is folded until it is opened.)
  await expect(page.locator('.pad .row').filter({ hasText: 'call the dentist' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Scheduled, 1 line' }).click()
  await expect(page.locator('.pad .section-head ~ .row').filter({ hasText: 'call the dentist' })).toHaveCount(1)

  // Today's tab counts it, and Today shows it and nothing else. No line has an hour: no
  // heading.
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Today, 1 to schedule' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.locator('.pad .row')).toHaveCount(1)
  expect(await lines(page)).toEqual(['call the dentist'])
  await expect(page.getByRole('button', { name: /^Hourly Items, / })).toHaveCount(0)

  // A line typed here, under the first: the view follows the edit.
  await page.locator('.pad .row').first().locator('.text').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('buy stamps')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  expect(await lines(page)).toEqual(['call the dentist', 'buy stamps'])

  // In Today the new line has the day on its chip. The Inbox leaves both out: they are its
  // lines still, but anything with a day is Today's to show.
  await expect(page.locator('.pad .row').filter({ hasText: 'buy stamps' }).locator('.slot')).toHaveText('Today')
  await goPads(page)
  await expectPadOpen(page, /^Inbox/)
  // (The two of the day are under it, in the Inbox's bottom section, as the Inbox has them:
  // a line typed in Today is a new line at the top of the Inbox.)
  expect(await lines(page)).toEqual(['read chapter 13', 'buy stamps', 'call the dentist'])
  await expect(page.getByRole('button', { name: 'Scheduled, 2 lines' })).toBeVisible()
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/inbox-bottom-section-${info.project.name}.png` })
  await expect(page.locator('.pad .row').filter({ hasText: 'read chapter 13' }).locator('.slot')).toHaveCount(0)

  // Today's tab counts both, and Today has them after a reload.
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Today, 2 to schedule' })).toBeVisible()
  await page.waitForTimeout(1000)
  await page.reload()
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Today, 2 to schedule' })).toBeVisible()
  await expect(page.locator('.pad .row')).toHaveCount(2)
  expect(await lines(page)).toEqual(['call the dentist', 'buy stamps'])
  expect(errors).toEqual([])
})

// Every pad has the Inbox's two bottom sections (2026-12-10): its lines with a day or an hour
// under Scheduled, the ones that wait for a reminder's day under Later, the rest on top.
test('a pad draws its scheduled lines and its Later lines in two sections at its bottom', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto('/#pad')
  await newPad(page)
  await page.getByLabel('Pad name').fill('Work')
  await page.getByRole('button', { name: 'Create' }).click()
  await expectPadOpen(page, /^Work/)
  await page.locator('.pad .row').first().locator('.text').click()
  for (const [i, text] of ['send the invoice', 'review the draft', 'renew the domain', 'tidy the backlog'].entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    await page.keyboard.type(text)
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  expect(await lines(page)).toEqual(['send the invoice', 'review the draft', 'renew the domain', 'tidy the backlog'])

  // The first line is given to today; it stays in place until it is let go of.
  const row = (text: string) => page.locator('.pad .row').filter({ hasText: text })
  await row('send the invoice').locator('.text').click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  await page.getByRole('dialog', { name: 'Pick an hour' }).getByRole('button', { name: 'Today, no hour' }).click()
  await page.keyboard.press('Escape')
  await expect(row('send the invoice')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Scheduled, 1 line' })).toBeVisible()

  // The third gets a reminder for tomorrow.
  await row('renew the domain').locator('.text').click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Later:/ }).click()
  await pickLater(page, 1)
  await page.keyboard.press('Escape')
  await expect(row('renew the domain')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Later, 1 line' })).toBeVisible()

  // Both sections are folded to start; opened, they are under the pad's other lines, Scheduled first.
  expect(await lines(page)).toEqual(['review the draft', 'tidy the backlog'])
  await page.getByRole('button', { name: 'Scheduled, 1 line' }).click()
  await page.getByRole('button', { name: 'Later, 1 line' }).click()
  expect(await lines(page)).toEqual(['review the draft', 'tidy the backlog', 'send the invoice', 'renew the domain'])
  expect(await page.locator('.pad .section-head button[aria-expanded]').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))).toEqual(['Scheduled, 1 line', 'Later, 1 line'])
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pad-two-sections-${info.project.name}.png` })

  // After a reload the pad is the same, and the Inbox has no such section of its own.
  await page.reload()
  await openPad(page, /^Work/)
  expect(await lines(page)).toEqual(['review the draft', 'tidy the backlog', 'send the invoice', 'renew the domain'])
  expect(errors).toEqual([])
})
