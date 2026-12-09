import { expect, test, type Page } from '@playwright/test'

// Today is a view, not a pad: the lines given to the day, from every pad. In a real browser:
// a line of the Inbox is given to today with no hour from the toolbar's Hour… picker, Today
// (behind Hours' Today button since 2026-12-04; a tab of the row of pads before) shows it,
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

test('a line given to today shows in Hours\' Today, and a line typed there is the Inbox\'s', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  // The Inbox with two lines of its own in place of the welcome sample.
  await page.goto('/#pads')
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
  const inbox = page.getByRole('tab', { name: /^Inbox/ })
  const hours = page.getByRole('button', { name: 'Hours', exact: true })
  const pads = page.getByRole('button', { name: 'Pads', exact: true })
  await expect(page.locator('[role=tab] .name')).toHaveText(['Inbox', 'Later'])
  await expect(inbox).toHaveAttribute('aria-selected', 'true')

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
  // It has a day now. It stays in the Inbox while it is selected, with the day on its chip,
  // and leaves it for Today when it is let go of.
  await expect(dentist.locator('.slot')).toHaveText('Today')
  await expect(dentist.locator('.slot')).not.toHaveClass(/is-late/)
  await page.keyboard.press('Escape')
  await expect(dentist).toHaveCount(0)

  // Hours' Today button counts it, and Today shows it and nothing else. No line has an
  // hour: no heading.
  await hours.click()
  await page.getByRole('button', { name: /^Today: 1 to schedule, / }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.locator('.pad .row')).toHaveCount(1)
  expect(await lines(page)).toEqual(['call the dentist'])
  await expect(page.getByRole('button', { name: /^Hourly Schedule, / })).toHaveCount(0)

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
  await pads.click()
  await expect(inbox).toHaveAttribute('aria-selected', 'true')
  expect(await lines(page)).toEqual(['read chapter 13'])
  await expect(page.locator('.pad .row').filter({ hasText: 'read chapter 13' }).locator('.slot')).toHaveCount(0)

  // Back in Hours the button counts both, and Today has them after a reload.
  await hours.click()
  await expect(page.getByRole('button', { name: /^Today: 2 to schedule, / })).toBeVisible()
  await page.waitForTimeout(1000)
  await page.reload()
  await page.getByRole('button', { name: /^Today: 2 to schedule, / }).click()
  expect(await lines(page)).toEqual(['call the dentist', 'buy stamps'])
  expect(errors).toEqual([])
})
