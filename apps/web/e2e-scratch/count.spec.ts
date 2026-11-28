import { test } from '@playwright/test'

const S = '/private/tmp/claude-501/-Users-kevin-Personal-hissy-pad/c879067b-2f83-4687-8cf1-104e2630a27a/scratchpad'

test('today count', async ({ page }) => {
  await page.goto('/#pads')
  const tab = page.getByRole('tab', { name: /^Today/ })
  await tab.click()
  await page.screenshot({ path: `${S}/a0.png` })
  await page.locator('.pad').click({ position: { x: 200, y: 300 } }).catch(() => {})
  await page.keyboard.type('one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await page.keyboard.press('Escape')
  await page.screenshot({ path: `${S}/a.png` })
  console.log('TITLE1', await tab.getAttribute('title'), '|', await tab.innerText())
  await page.getByRole('button', { name: 'Select line' }).first().click()
  await page.getByRole('button', { name: 'Hour…' }).click()
  await page.screenshot({ path: `${S}/b.png` })
})
