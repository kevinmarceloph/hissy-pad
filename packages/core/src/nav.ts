// The phone's bottom nav as the device has it set (Kevin, 2026-12-29): each screen of the
// app, and the + (a new item), is either a cell of the nav or a button on Settings, never
// both and never neither. The cells are in the order the device has them, and one of them
// can be the big button (the filled circle the + has by default), wherever it is in the
// row. Settings itself is always the nav's last cell and is no choice: it is where the
// choice is made. Kept per device.

// (Sort since 2026-12-31: the Sort view, which deals every pad's lines or the pads picked.)
export const NAV_ITEMS = ['hours', 'blocks', 'today', 'new', 'pad', 'diary', 'sort'] as const
export type NavItem = (typeof NAV_ITEMS)[number]

export const NAV_NAME: Record<NavItem, string> = { hours: 'Hours', blocks: 'Timeblock', today: 'Today', new: 'New item', pad: 'Pads', diary: 'Diary', sort: 'Sort' }
// What each is, for a screen reader and under a button.
export const NAV_SAYS: Record<NavItem, string> = {
  hours: 'The day, one hour at a time',
  blocks: 'The day as blocks of hours, each given to a pad',
  today: 'The lines given to the day, and what is to come',
  new: 'A line with its pad and hour',
  pad: 'The Inbox and each pad',
  diary: 'Free writing, a paragraph at a time',
  sort: 'Lines of every pad or the pads picked, one card at a time',
}

// The nav as it was before it could be set: Hours, Today, +, Pads, Settings, the + big.
export const NAV_DEFAULT: readonly NavItem[] = ['hours', 'today', 'new', 'pad']
export const NAV_BIG_DEFAULT: NavItem = 'new'

const isItem = (word: unknown): word is NavItem => (NAV_ITEMS as readonly unknown[]).includes(word)
// The known words of a kept list, in its order, each once.
const read = (text: string): NavItem[] => [...new Set(text.split(',').map((word) => word.trim()).filter(isItem))]

// The kept choice: the words of the cells, in their order, with commas. Nothing kept is the
// default; an empty text is a nav with none (Settings alone). A word this build does not
// know is left out. `before` is what a build of the same day kept, when only which screens
// were in could be chosen: its + was in the middle, the extra cell before it.
export function parseNav(text: string | null | undefined, before?: string | null): NavItem[] {
  if (text !== null && text !== undefined) return read(text)
  if (before === null || before === undefined) return [...NAV_DEFAULT]
  const screens = NAV_ITEMS.filter((item) => item !== 'new' && read(before).includes(item))
  const half = Math.ceil(screens.length / 2)
  return [...screens.slice(0, half), 'new', ...screens.slice(half)]
}
export const formatNav = (items: readonly NavItem[]): string => read(items.join(',')).join(',')

// One taken out of the nav, or put in as its last cell.
export function toggleNav(items: readonly NavItem[], item: NavItem): NavItem[] {
  return items.includes(item) ? items.filter((it) => it !== item) : [...items, item]
}

// A cell moved one place: -1 toward the start of the row, 1 toward its end. At the edge,
// or for one that is no cell, nothing changes.
export function moveNav(items: readonly NavItem[], item: NavItem, by: -1 | 1): NavItem[] {
  const at = items.indexOf(item)
  const to = at + by
  if (at < 0 || to < 0 || to >= items.length) return [...items]
  const next = [...items]
  next[at] = items[to]!
  next[to] = item
  return next
}

// The ones that are buttons on Settings: every one that is not in the nav.
export const navRest = (items: readonly NavItem[]): NavItem[] => NAV_ITEMS.filter((item) => !items.includes(item))

// Which one is the big button, as kept: nothing kept is the +, an empty text is none.
export function parseNavBig(text: string | null | undefined): NavItem | null {
  if (text === null || text === undefined) return NAV_BIG_DEFAULT
  return isItem(text) ? text : text === '' ? null : NAV_BIG_DEFAULT
}
// The cell drawn big: the chosen one while it is in the nav. Taken out, none is, and it is
// big again when it is put back.
export const navBig = (items: readonly NavItem[], big: NavItem | null): NavItem | null => (big !== null && items.includes(big) ? big : null)
