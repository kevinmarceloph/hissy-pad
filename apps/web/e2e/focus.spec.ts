import { expect, test } from '@playwright/test'

// Focus: the toolbar's full-screen button shows the selected line and what is under it
// alone on the page, the sidebar or the top bar away; Escape, or the button at the top
// right, goes back.
test('focus shows a line and its sub items alone, and Escape leaves', async ({ page }) => {
  await page.goto('/pad/inbox')
  await page.locator('.row .text').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await page.locator('.row .text').first().click()
  await page.keyboard.type('Groceries')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Essay')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Opening')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Closing')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  await page.locator('.row', { hasText: 'Essay' }).locator('.bullet').click()
  await page.getByRole('toolbar').getByRole('button', { name: 'Focus' }).click()
  const focus = page.getByRole('dialog', { name: 'Focus' })
  await expect(focus).toBeVisible()
  await expect(focus.locator('.row')).toHaveText(['Essay', 'Opening', 'Closing'])
  await expect(page).toHaveURL(/\/focus\/[\w-]+$/)
  // Nothing else of the app is on the page: the dialog covers the window.
  const box = await focus.boundingBox()
  const view = page.viewportSize()!
  expect(box).toMatchObject({ x: 0, y: 0, width: view.width, height: view.height })

  // Writing there: a new line after the last, with the pad's own keys.
  await focus.locator('.row', { hasText: 'Closing' }).locator('.text').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('One more thought')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // Nothing typed in and nothing selected: Escape leaves the focus.
  await page.keyboard.press('Escape')
  await expect(focus).toBeHidden()
  await expect(page.locator('.row')).toHaveText(['Groceries', 'Essay', 'Opening', 'Closing', 'One more thought'])
  await expect(page).toHaveURL(/\/pad\/inbox$/)

  // The browser's Back is in the focus again, and the button at its top right leaves.
  await page.goBack()
  await expect(focus).toBeVisible()
  await focus.getByRole('button', { name: 'Leave focus' }).click()
  await expect(focus).toBeHidden()
})
