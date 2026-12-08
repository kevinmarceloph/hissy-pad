import type { Page } from '@playwright/test'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// In the open Later picker, picks the day `days` from today on its calendar and confirms it.
// The picker's one-tap days are only the days lines already wait for, so a test that
// starts with no reminder goes through the calendar. The day start is midnight here.
export async function pickLater(page: Page, days: number) {
  const now = new Date()
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  // The calendar opens on tomorrow's month.
  const turns = (day.getFullYear() - tomorrow.getFullYear()) * 12 + day.getMonth() - tomorrow.getMonth()
  for (let i = 0; i < turns; i++) await page.getByRole('button', { name: 'Later month' }).click()
  await page.getByRole('button', { name: `${WEEKDAYS[day.getDay()]}, ${MONTHS[day.getMonth()]} ${day.getDate()}`, exact: true }).click()
  await page.getByRole('button', { name: /^Until / }).click()
}
