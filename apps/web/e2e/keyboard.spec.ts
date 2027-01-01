import { expect, test, type Page } from '@playwright/test'

// The app by keyboard alone (the plan: "Full keyboard navigation", 2026-12-24). After the
// page has loaded and a first line is clicked into, no test here touches the mouse. The rule
// each one holds the app to: the keyboard always has somewhere to act, a caret in a line or
// a line selected, and never falls to the empty page.

// Whether the keyboard has a place: a line being typed in, lines selected, or the cursor on a line.
const placed = (page: Page) => page.evaluate(() => {
  const el = document.activeElement
  return (el instanceof HTMLTextAreaElement && !!el.closest('.row')) || document.querySelectorAll('.pad .row.is-selected, .pad .row.is-cursor').length > 0
})

test('Esc from Search gives the caret back where it was', async ({ page }) => {
  await page.goto('/#pad')
  await page.locator('.pad .row .text').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('one two')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
  // Cmd+K from a line being typed in, then Esc: the caret is where it was, so what is typed
  // next lands there.
  await page.keyboard.press('ControlOrMeta+k')
  const search = page.getByRole('dialog', { name: 'Search' })
  await expect(search).toBeVisible()
  await page.keyboard.type('two')
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  expect(await placed(page)).toBe(true)
  await page.keyboard.type('and ')
  await expect(page.locator('.pad .row textarea.text')).toHaveValue('one and two')

  // A line gone to from Search is selected, and the caret is not put back in the old one.
  // (On a Mac End scrolls and leaves the caret: Cmd+Right is the end of the line there.)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('somewhere else')
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('one and')
  await page.keyboard.press('Enter')
  await expect(search).toBeHidden()
  await expect(page.locator('.pad .row.is-selected')).toHaveText(/one and two/)
  await expect(page.locator('.pad .row textarea.text')).toHaveCount(0)
})

// Whatever opens over the lines gives the caret back (phase 2). Until the toolbar has keys of
// its own (phase 7) its buttons are pressed with the mouse here; the way back is the keyboard's.
test('the hour picker, Share and the new item\'s card give the caret back where it was', async ({ page }) => {
  await page.goto('/#pad')
  await page.locator('.pad .row .text').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('one two')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
  const line = page.locator('.pad .row textarea.text')

  await page.getByRole('button', { name: 'Put in an hour', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Pick an hour' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(line).toBeFocused()
  await page.keyboard.type('a')
  await expect(line).toHaveValue('one atwo')

  await page.getByRole('button', { name: 'Copy, cut and paste' }).click()
  await page.getByRole('menuitem', { name: 'Share…' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(line).toBeFocused()
  await page.keyboard.type('b')
  await expect(line).toHaveValue('one abtwo')

  await page.getByRole('button', { name: 'New item' }).first().click()
  await expect(page.getByRole('dialog', { name: 'New item' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(line).toBeFocused()
  await page.keyboard.type('c')
  await expect(line).toHaveValue('one abctwo')
  expect(await placed(page)).toBe(true)
})

// Normal mode (phase 3): the cursor is on a line from the start, so the mouse is never used.
test('Normal, Select and Insert: the cursor, Space and Esc, with no mouse at all', async ({ page }) => {
  await page.goto('/#pad')
  const rows = page.locator('.pad .row')
  const cursor = page.locator('.pad .row.is-cursor')
  const selected = page.locator('.pad .row.is-selected')
  await expect(rows.first()).toBeVisible()
  const words = await rows.evaluateAll((els) => els.map((el) => el.textContent ?? ''))

  // The screen opens in Normal mode: the cursor on the first line, nothing selected.
  await expect(cursor).toHaveCount(1)
  await expect(cursor).toHaveText(words[0]!)
  await expect(selected).toHaveCount(0)

  // Arrows move the cursor; Space selects the line under it, and lines that are apart.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await expect(selected).toHaveCount(2)
  await expect(selected.first()).toHaveText(words[1]!)
  await expect(selected.last()).toHaveText(words[3]!)
  await expect(page.getByRole('toolbar', { name: 'Selected lines' })).toBeVisible()

  // Esc: back to Normal mode, the cursor where it was. A second Esc changes nothing.
  await page.keyboard.press('Escape')
  await expect(selected).toHaveCount(0)
  await expect(cursor).toHaveText(words[3]!)
  await page.keyboard.press('Escape')
  await expect(cursor).toHaveText(words[3]!)

  // Enter: Insert mode in the line under the cursor. Esc: Normal mode on that line.
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await expect(page.locator('.pad .row textarea.text')).toBeFocused()
  await page.keyboard.type(' typed')
  await page.keyboard.press('Escape')
  await expect(page.locator('.pad .row textarea.text')).toHaveCount(0)
  await expect(cursor).toHaveText(words[0]! + ' typed')
  await expect(selected).toHaveCount(0)

  // A command acts on the line under the cursor, and the cursor stays where that line was
  // (the last line here, so the one before it).
  await page.keyboard.press('End')
  await expect(cursor).toHaveText(words.at(-1)!)
  await page.keyboard.press('Backspace')
  await expect(rows).toHaveCount(words.length - 1)
  await expect(cursor).toHaveText(words.at(-2)!)
  expect(await placed(page)).toBe(true)
})

// "/" finds a line on this screen (phase 4).
test('"/" finds a line on the screen: Enter stays, Esc goes back, Cmd+G goes on', async ({ page }) => {
  await page.goto('/#pad')
  const cursor = page.locator('.pad .row.is-cursor')
  await expect(cursor).toHaveCount(1)
  const first = (await cursor.textContent())!
  const find = page.getByRole('textbox', { name: 'Find a line on this screen' })

  await page.keyboard.press('/')
  await expect(find).toBeFocused()
  await page.keyboard.type('eggs')
  await expect(cursor).toHaveText('Eggs')
  await expect(page.getByRole('search').getByRole('status')).toHaveText('1 of 1')
  // Esc: the cursor is back where it was, and the field is gone.
  await page.keyboard.press('Escape')
  await expect(find).toHaveCount(0)
  await expect(cursor).toHaveText(first)

  // Enter stays on the line found, in Normal mode: Enter again types in it.
  await page.keyboard.press('/')
  await page.keyboard.type('line')
  const one = (await cursor.textContent())!
  expect(one.toLowerCase()).toContain('line')
  await page.keyboard.press('ArrowDown')
  const two = (await cursor.textContent())!
  expect(two).not.toBe(one)
  await page.keyboard.press('Enter')
  await expect(find).toHaveCount(0)
  await expect(cursor).toHaveText(two)
  // Cmd+G goes on to the next line that holds the words, with the field closed.
  await page.keyboard.press('ControlOrMeta+g')
  const three = (await cursor.textContent())!
  expect(three.toLowerCase()).toContain('line')
  expect(three).not.toBe(two)
  await page.keyboard.press('ControlOrMeta+Shift+g')
  await expect(cursor).toHaveText(two)
  await page.keyboard.press('Enter')
  await expect(page.locator('.pad .row textarea.text')).toBeFocused()
  await expect(page.locator('.pad .row textarea.text')).toHaveValue(two)
})

// Left and Right, as a tree has them (phase 5).
test('Left folds a line or goes to the line it is under, Right opens it or goes in', async ({ page }) => {
  await page.goto('/#pad')
  const cursor = page.locator('.pad .row.is-cursor')
  await expect(cursor).toHaveCount(1)
  await page.keyboard.press('/')
  await page.keyboard.type('eggs')
  await page.keyboard.press('Enter')
  await expect(cursor).toHaveText('Eggs')
  await page.keyboard.press('ArrowLeft')
  await expect(cursor).toHaveText('Groceries')
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.pad .row', { hasText: 'Eggs' })).toHaveCount(0)
  await expect(cursor).toHaveText(/Groceries/)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pad .row', { hasText: 'Eggs' })).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await expect(cursor).toHaveText('Oat milk')
})

// F6 goes between the areas of the window (phase 6).
test('F6 goes to the nav and back: arrows go through it, Esc and F6 come back to the lines', async ({ page }) => {
  await page.goto('/#pad')
  const cursor = page.locator('.pad .row.is-cursor')
  await expect(cursor).toHaveCount(1)
  await page.keyboard.press('ArrowDown')
  const line = (await cursor.textContent())!
  const rows = await page.locator('.pad .row').count()

  // To the nav: a control there has the focus, and the lines' keys do nothing to the lines.
  await page.keyboard.press('F6')
  const nav = page.locator('header.top')
  await expect(nav.locator(':focus')).toHaveCount(1)
  const first = await nav.locator(':focus').evaluate((el) => el.outerHTML)
  await page.keyboard.press('ArrowDown')
  expect(await nav.locator(':focus').evaluate((el) => el.outerHTML)).not.toBe(first)
  await page.keyboard.press('Backspace')
  await expect(page.locator('.pad .row')).toHaveCount(rows)
  await expect(cursor).toHaveText(line)
  // Esc is back in the lines, on the line the cursor was on.
  await page.keyboard.press('Escape')
  await expect(page.locator('header.top :focus')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await expect(cursor).not.toHaveText(line)
  await page.keyboard.press('ArrowUp')

  // From a line being typed in: the caret comes back where it was.
  await page.keyboard.press('Enter')
  const field = page.locator('.pad .row textarea.text')
  await expect(field).toBeFocused()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  const caret = await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)
  await page.keyboard.press('F6')
  await expect(nav.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Shift+F6')
  await expect(field).toBeFocused()
  expect(await placed(page)).toBe(true)
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(caret)

  // With a line selected the toolbar is an area too, the first after the lines.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  await page.keyboard.press('F6')
  await expect(page.locator('.bar.selbar :focus')).toHaveCount(1)
  await page.keyboard.press('Shift+F6')
  await expect(page.locator('.bar.selbar :focus')).toHaveCount(0)
  await expect(page.locator('.pad .row.is-selected')).toHaveCount(1)
})

// Letters act on the line under the cursor, or on the selected lines (phase 7).
test('letters act on the line under the cursor: D, T, O, M, H and Shift+Backspace', async ({ page }) => {
  await page.goto('/#pad')
  const cursor = page.locator('.pad .row.is-cursor')
  const rows = page.locator('.pad .row')
  await expect(cursor).toHaveCount(1)
  await page.keyboard.press('/')
  await page.keyboard.type('eggs')
  await page.keyboard.press('Enter')
  await expect(cursor).toHaveText('Eggs')

  // D crosses it out and opens it again; nothing is selected by it.
  await page.keyboard.press('d')
  await expect(cursor).toHaveClass(/is-done/)
  await page.keyboard.press('d')
  await expect(cursor).not.toHaveClass(/is-done/)
  await expect(page.locator('.pad .row.is-selected')).toHaveCount(0)

  // T: the line's type, from a list. Type to narrow it, Enter picks.
  await page.keyboard.press('t')
  const types = page.getByRole('dialog', { name: 'Line type' })
  await expect(types.getByRole('combobox')).toBeFocused()
  await page.keyboard.type('check')
  await page.keyboard.press('Enter')
  await expect(types).toHaveCount(0)
  await expect(cursor).toHaveClass(/is-checkbox/)
  // Esc closes the list and changes nothing.
  await page.keyboard.press('t')
  await expect(types.getByRole('combobox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(types).toHaveCount(0)
  await expect(cursor).toHaveClass(/is-checkbox/)

  // O: a new line below, typed in at once. Esc is back in Normal mode on it.
  const n = await rows.count()
  await page.keyboard.press('o')
  await expect(page.locator('.pad .row textarea.text')).toBeFocused()
  await page.keyboard.type('Butter')
  await page.keyboard.press('Escape')
  await expect(rows).toHaveCount(n + 1)
  await expect(cursor).toHaveText('Butter')

  // H opens the hour picker for it; Esc closes it with the cursor where it was.
  await page.keyboard.press('h')
  await expect(page.getByRole('dialog', { name: 'Pick an hour' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Pick an hour' })).toHaveCount(0)
  await expect(cursor).toHaveText('Butter')

  // Shift+Backspace deletes it: the cursor is on the next line, and nothing is selected.
  await page.keyboard.press('Shift+Backspace')
  await expect(rows).toHaveCount(n)
  await expect(page.locator('.pad .row', { hasText: 'Butter' })).toHaveCount(0)
  await expect(cursor).toHaveCount(1)
  await expect(page.locator('.pad .row.is-selected')).toHaveCount(0)
})

// Going places (phase 8).
test('G and a letter goes to a screen, N opens the new item\'s card, Shift+S is Sort, [ and ] step the hour', async ({ page }) => {
  await page.goto('/#pad')
  await expect(page.locator('.pad .row.is-cursor')).toHaveCount(1)
  const at = () => page.evaluate(() => location.pathname)

  await page.keyboard.press('g')
  await page.keyboard.press('h')
  await expect.poll(at).toBe('/hours')
  await expect(page.getByRole('navigation', { name: 'Hours and days' })).toBeVisible()
  await page.keyboard.press(']')
  await expect.poll(at).toMatch(/^\/hours\/\d{4}-\d\d-\d\dT\d\d$/)
  await page.keyboard.press('[')
  await expect.poll(at).toBe('/hours')

  await page.keyboard.press('g')
  await page.keyboard.press('t')
  await expect.poll(at).toBe('/today')
  await page.keyboard.press('g')
  await page.keyboard.press('b')
  await expect.poll(at).toBe('/timeblock')
  await expect(page.getByRole('heading', { name: 'Timeblock' })).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press('d')
  await expect.poll(at).toBe('/diary')
  // The Diary opens with the caret in its box; Esc leaves it, and the letters go places again.
  await expect(page.getByRole('textbox', { name: 'Write' })).toBeFocused()
  await page.keyboard.press('Escape')
  // The Sort view: a place of the nav, which G leaves like any other.
  await page.keyboard.press('g')
  await page.keyboard.press('s')
  await expect.poll(at).toBe('/sort/mix')
  await expect(page.getByRole('heading', { name: 'Sort' })).toBeVisible()
  await page.keyboard.press('g')
  await page.keyboard.press(',')
  await expect.poll(at).toBe('/settings')
  await page.keyboard.press('g')
  await page.keyboard.press('i')
  await expect.poll(at).toMatch(/^\/pad\//)
  await expect(page.locator('.pad .row.is-cursor')).toHaveCount(1)
  // G then C is Claude: its suggestions here, where no account's plan has the chat.
  await page.keyboard.press('g')
  await page.keyboard.press('c')
  await expect(page.getByRole('dialog', { name: /Suggestions/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: /Suggestions/ })).toHaveCount(0)

  // A letter after G is no line action: H did not open the hour picker.
  await expect(page.getByRole('dialog', { name: 'Pick an hour' })).toHaveCount(0)

  // Shift+S is Sort for the pad; Esc comes back.
  await page.keyboard.press('Shift+S')
  await expect.poll(at).toMatch(/^\/sort\//)
  await page.keyboard.press('Escape')
  await expect.poll(at).toMatch(/^\/pad\//)

  // N: the new item's card, typed in at once.
  await page.keyboard.press('n')
  await expect(page.locator('dialog.create')).toBeVisible()
  await expect(page.locator('dialog.create textarea, dialog.create input').first()).toBeFocused()
})

// The pickers by keyboard (phase 9).
test('the hour picker by keyboard: arrows go through it as a grid, Space picks an hour, Cmd+Enter says yes', async ({ page }) => {
  await page.goto('/#pad')
  const cursor = page.locator('.pad .row.is-cursor')
  await expect(cursor).toHaveCount(1)
  await page.keyboard.press('/')
  await page.keyboard.type('eggs')
  await page.keyboard.press('Enter')
  await page.keyboard.press('h')
  const picker = page.getByRole('dialog', { name: 'Pick an hour' })
  await expect(picker).toBeVisible()
  await expect(picker.getByRole('checkbox').first()).toBeVisible()
  const role = () => page.evaluate(() => document.activeElement?.getAttribute('role') ?? document.activeElement?.tagName ?? '')
  // Down until the focus is in the row of hours.
  for (let i = 0; i < 12 && (await role()) !== 'checkbox'; i++) await page.keyboard.press('ArrowDown')
  expect(await role()).toBe('checkbox')
  const first = await page.evaluate(() => document.activeElement!.getAttribute('aria-label'))
  // Right keeps to the row, to its end.
  for (let i = 0; i < 24; i++) await page.keyboard.press('ArrowRight')
  expect(await role()).toBe('checkbox')
  // (At phone width the hours are in rows: Down goes through them, and Up comes back from the buttons under them.)
  const label = () => page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? '')
  for (let i = 0; i < 6; i++) {
    const was = await label()
    await page.keyboard.press('ArrowDown')
    if ((await role()) === 'checkbox') continue
    await page.keyboard.press('ArrowUp')
    for (let j = 0; j < 24 && (await label()) !== was; j++) await page.keyboard.press('ArrowRight')
    break
  }
  expect(await role()).toBe('checkbox')
  const last = await page.evaluate(() => document.activeElement!.getAttribute('aria-label'))
  expect(last).not.toBe(first)
  expect(last).toContain('11pm')
  await page.keyboard.press('Space')
  await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(picker).toHaveCount(0)
  // The line has its hour, and the keyboard is back on it.
  await expect(page.locator('.pad .row', { hasText: 'Eggs' }).first()).toContainText('11pm')
})

// The Mac app's Line and Go menus reach the page as an event (phase 10).
test('the Mac menus\' events: a line action by its id, the two lists and the find field', async ({ page }) => {
  await page.goto('/#pad')
  const cursor = page.locator('.pad .row.is-cursor')
  await expect(cursor).toHaveCount(1)
  const menu = (detail: string) => page.evaluate((d) => { window.dispatchEvent(new CustomEvent('hissypad:menu', { detail: d })) }, detail)
  await menu('line:done')
  await expect(cursor).toHaveClass(/is-done/)
  await menu('line:done')
  await expect(cursor).not.toHaveClass(/is-done/)
  await menu('line:type')
  await expect(page.getByRole('dialog', { name: 'Line type' })).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('find')
  await expect(page.getByRole('textbox', { name: 'Find a line on this screen' })).toBeFocused()
  await page.keyboard.press('Escape')
  // In a line being typed in, the action is that line's.
  await page.keyboard.press('Enter')
  await expect(page.locator('.pad .row textarea.text')).toBeFocused()
  await menu('line:done')
  await expect(page.locator('.pad .row.is-done textarea.text')).toHaveCount(1)
})

test('P pulls a line in: Search finds it and it goes under the line the cursor is on', async ({ page }, info) => {
  await page.goto('/#pad')
  await page.locator('.pad .row .text').first().click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('errands')
  await page.keyboard.press('Escape')
  await expect(page.locator('.pad .row.is-cursor .text')).toHaveText('errands')
  await page.keyboard.press('p')
  const search = page.getByRole('dialog', { name: 'Find a line to pull in' })
  await expect(search).toBeVisible()
  // The line itself is not offered, nor a line that is under it already.
  await page.keyboard.type('errands')
  await expect(search.getByRole('option')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('this is your inbox')
  await expect(search.getByRole('option')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('kitchen tow')
  await expect(search.getByRole('option')).toHaveCount(1)
  if (process.env.PULL_SHOTS) await page.screenshot({ path: `${process.env.PULL_SHOTS}/search-${info.project.name}.png` })
  await page.keyboard.press('Enter')
  await expect(search).toBeHidden()
  // It left Groceries and is the last line under the first one, before the next top-level line.
  const texts = await page.locator('.pad .row .text').allTextContents()
  expect(texts.indexOf('Kitchen towels')).toBe(texts.indexOf('A line has a when and a where') - 1)
  expect(texts.indexOf('Eggs')).toBeGreaterThan(texts.indexOf('Kitchen towels'))
  expect(await placed(page)).toBe(true)
  // The toolbar has it too, for the one line selected.
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: 'Pull a line in as a sub item' })).toBeVisible()
  if (process.env.PULL_SHOTS) await page.screenshot({ path: `${process.env.PULL_SHOTS}/toolbar-${info.project.name}.png` })
})
