import { expect, test } from '@playwright/test'

const SHOTS = process.env.CLEAR_SHOTS // a directory: save screenshots of each step

// The floating Hour… and Later… buttons on a line that has what they give: each is two halves
// in one pill, its icon (the picker, as ever) and a × that takes the schedule or the reminder
// off. A line with neither has the two plain round buttons.
test('a scheduled line and a line with a reminder each get a clear half on their floating button', async ({ page }, info) => {
  await page.goto('/#pad')
  const welcome = page.locator('.pad .row', { has: page.locator('.text', { hasText: /^Welcome to HissyPad/ }) })
  await welcome.locator('.bullet').click()
  const clearSchedule = page.getByRole('button', { name: 'Clear the schedule' })
  const clearReminder = page.getByRole('button', { name: 'Clear the reminder' })
  await expect(page.locator('.fab .split')).toHaveCount(0)

  // A reminder for now: the line stays in the Inbox, and its Later button splits.
  await page.getByRole('button', { name: /^Later:/ }).click()
  await page.getByRole('button', { name: 'Now', exact: true }).click()
  await page.keyboard.press('Escape')
  await welcome.locator('.bullet').click()
  await expect(clearReminder).toBeVisible()
  await expect(clearSchedule).toHaveCount(0)
  // Both halves and every other floating button are inside the window.
  const view = page.viewportSize()!
  for (const button of await page.locator('.fab button').all()) {
    const box = (await button.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(view.width)
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/later-${info.project.name}.png` })
  await clearReminder.click()
  await expect(page.getByRole('status')).toContainText('Took the reminder off 1 line.')
  await expect(page.locator('.fab .split')).toHaveCount(0)
  await expect(welcome.locator('.slot.later')).toHaveCount(0)

  // Given to today: in Today its Hour… button splits, the icon's half still opens the picker,
  // and the × takes the day off, so Today lets go of the line.
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  await page.getByRole('dialog', { name: 'Pick an hour' }).getByRole('button', { name: 'Today, no hour' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await welcome.locator('.bullet').click()
  await expect(clearSchedule).toBeVisible()
  await expect(clearReminder).toHaveCount(0)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/schedule-${info.project.name}.png` })
  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Pick an hour' })).toBeVisible()
  // Closed with no answer: the line is still selected.
  await page.keyboard.press('Escape')
  await clearSchedule.click()
  await expect(page.getByRole('status')).toContainText('Took 1 line off the schedule.')
  await expect(welcome).toHaveCount(0)
})
