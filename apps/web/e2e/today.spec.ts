import { expect, test, type Page } from '@playwright/test'

// Today is a view, not a pad: the lines given to the day, from every pad. In a real browser:
// a line of the Inbox is given to today with no hour from the toolbar's Hour… picker, the
// Today tab shows it, and a line typed there is a line of the Inbox, given to the day too.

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

test('a line given to today shows in the Today tab, and a line typed there is the Inbox\'s', async ({ page }) => {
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
  const today = page.getByRole('tab', { name: /^Today/ })
  const inbox = page.getByRole('tab', { name: /^Inbox/ })
  await expect(page.locator('[role=tab] .name')).toHaveText(['Today', 'Inbox'])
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

  // The Today tab counts it, and shows it and nothing else. No line has an hour: no heading.
  await expect(today.locator('.n')).toHaveText('1')
  await today.click()
  await expect(today).toHaveAttribute('aria-selected', 'true')
  await expect(inbox).toHaveAttribute('aria-selected', 'false')
  await expect(page.locator('.pad .row')).toHaveCount(1)
  expect(await lines(page)).toEqual(['call the dentist'])
  await expect(page.getByRole('heading', { name: 'Scheduled' })).toHaveCount(0)

  // A line typed here, under the first: the view follows the edit.
  await page.locator('.pad .row').first().locator('.text').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('buy stamps')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  expect(await lines(page)).toEqual(['call the dentist', 'buy stamps'])
  await expect(today.locator('.n')).toHaveText('2')

  // In Today the new line has the day on its chip. The Inbox leaves both out: they are its
  // lines still, but anything with a day is Today's to show.
  await expect(page.locator('.pad .row').filter({ hasText: 'buy stamps' }).locator('.slot')).toHaveText('Today')
  await inbox.click()
  await expect(inbox).toHaveAttribute('aria-selected', 'true')
  await expect(today).toHaveAttribute('aria-selected', 'false')
  expect(await lines(page)).toEqual(['read chapter 13'])
  await expect(page.locator('.pad .row').filter({ hasText: 'read chapter 13' }).locator('.slot')).toHaveCount(0)

  // The Today tab is still open after a reload.
  await today.click()
  // (The tab is remembered in the device's store, written a moment after the click.)
  await page.waitForTimeout(1000)
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Today/ })).toHaveAttribute('aria-selected', 'true')
  expect(await lines(page)).toEqual(['call the dentist', 'buy stamps'])
  expect(errors).toEqual([])
})
