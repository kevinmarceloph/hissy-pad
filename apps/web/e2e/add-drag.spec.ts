import { expect, test, type Page } from '@playwright/test'
import { goLater } from './nav'
import { pickLater } from './later'

// The floating + of Today and Later, carried onto the lines with a real pointer (Kevin,
// 2026-12-11): the new line opens where it is let go, with the when of the line before it,
// or of the section whose heading it was dropped under.

async function seed(page: Page, lines: string[]) {
  await page.goto('/#pad')
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Enter')
  for (const line of lines) {
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
}
async function hour(page: Page, text: string, act: (picker: ReturnType<Page['getByRole']>) => Promise<void>) {
  const row = page.locator('.pad .row').filter({ hasText: text })
  await row.locator('.text').click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Pick an hour' })
  await act(picker)
  await expect(picker).toBeHidden()
  await page.keyboard.press('Escape')
}
// Carry the + to a height on the page and let go, then type the line and leave it.
async function carry(page: Page, name: string, y: number, text: string) {
  const plus = await page.getByRole('button', { name }).boundingBox()
  const rows = await page.locator('.hour-lines .rows').boundingBox()
  await page.mouse.move(plus!.x + plus!.width / 2, plus!.y + plus!.height / 2)
  await page.mouse.down()
  await page.mouse.move(rows!.x + 80, y + 40, { steps: 4 })
  await page.mouse.move(rows!.x + 80, y, { steps: 6 })
  await expect(page.locator('.new-row')).toHaveCount(1)
  await page.mouse.up()
  await expect(page.locator('.new-row')).toHaveCount(0)
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
}
const bottom = async (page: Page, text: string) => {
  const box = await page.locator('.hour-lines .row').filter({ hasText: text }).boundingBox()
  return box!.y + box!.height - 2
}
const under = async (page: Page, head: RegExp) => {
  const box = await page.getByRole('button', { name: head }).boundingBox()
  return box!.y + box!.height + 4
}
// The lines' words in order, each without its chip (the day, the night, its pad).
const texts = async (page: Page) => (await page.locator('.hour-lines .row .text').allInnerTexts()).map((t) => t.replace(/(Today|Tonight|Inbox)$/, ''))

test('the + carried onto Today opens a line with the when of the line before it, or of the section it is dropped at the top of', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await seed(page, ['plus: day one', 'plus: day two', 'plus: evening', 'plus: free'])
  await hour(page, 'day one', (p) => p.getByRole('button', { name: 'Today, no hour' }).click())
  await hour(page, 'day two', (p) => p.getByRole('button', { name: 'Today, no hour' }).click())
  await hour(page, 'evening', (p) => p.getByRole('button', { name: 'Tonight', exact: true }).click())
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  const row = (text: string) => page.locator('.hour-lines .row').filter({ hasText: text })
  await expect(row('plus: evening')).toHaveCount(1)
  // A finger on the + carries it too: the press is not the page's to scroll with.
  await expect(page.getByRole('button', { name: 'New line in Today' })).toHaveCSS('touch-action', 'none')

  // After a line of the day: the day's, right after it.
  await carry(page, 'New line in Today', await bottom(page, 'day one'), 'plus: after one')
  await expect(row('after one').locator('.slot')).toHaveText('Today')
  // After the night's line: tonight's.
  await carry(page, 'New line in Today', await bottom(page, 'evening'), 'plus: after evening')
  await expect(row('after evening').locator('.slot')).toHaveText('Tonight')
  // Under the Tonight heading: tonight's, first there.
  await carry(page, 'New line in Today', await under(page, /^Tonight, /), 'plus: top of tonight')
  await expect(row('top of tonight').locator('.slot')).toHaveText('Tonight')
  expect((await texts(page)).filter((t) => t.startsWith('plus:'))).toEqual(['plus: day one', 'plus: after one', 'plus: day two', 'plus: top of tonight', 'plus: evening', 'plus: after evening'])
  // A tap is still a line at the top of the day.
  await page.getByRole('button', { name: 'New line in Today' }).click()
  await page.keyboard.type('plus: tapped')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  expect((await texts(page))[0]).toBe('plus: tapped')
  expect(errors).toEqual([])
})

test('the + carried onto Later opens a reminder for the day of the group it is dropped in', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await seed(page, ['plus: in three', 'plus: in five'])
  for (const [text, days] of [['in three', 3], ['in five', 5]] as const) {
    await page.locator('.pad .row').filter({ hasText: text }).locator('.text').click()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Space')
    await page.getByRole('button', { name: 'Later: remind me now or on a later day' }).click()
    await pickLater(page, days)
    await page.keyboard.press('Escape')
  }
  await goLater(page)
  const row = (text: string) => page.locator('.hour-lines .row').filter({ hasText: text })
  await expect(row('in three')).toHaveCount(1)
  const heads = page.locator('.section-head.is-group')
  await expect(heads).toHaveCount(2)

  // After the line of the first day: a reminder for that day.
  await carry(page, 'New line in Remind', await bottom(page, 'in three'), 'plus: with three')
  // Under the second day's heading: a reminder for that day, first in it.
  const second = await heads.nth(1).boundingBox()
  await carry(page, 'New line in Remind', second!.y + second!.height + 4, 'plus: top of five')
  expect((await texts(page)).filter((t) => t.startsWith('plus:'))).toEqual(['plus: in three', 'plus: with three', 'plus: top of five', 'plus: in five'])
  await expect(heads.nth(0).locator('.section-count')).toHaveText('2')
  await expect(heads.nth(1).locator('.section-count')).toHaveText('2')
  // A tap is a reminder for now.
  await page.getByRole('button', { name: 'New line in Remind' }).click()
  await page.keyboard.type('plus: now')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(heads).toHaveCount(3)
  expect(errors).toEqual([])
})
