// The phone's bottom nav as the device has it set (Kevin, 2026-12-29): each screen of the
// app is either a cell of the nav or a button on Settings, never both and never neither.
// The + (a new item) and Settings itself are always in the nav and are no choice. The order
// is fixed, the web's: only which ones are in is chosen. Kept per device.

// (Sort since 2026-12-31: the Sort view, which deals every pad's lines or the pads picked.)
export const NAV_ITEMS = ['hours', 'blocks', 'today', 'pad', 'diary', 'sort'] as const
export type NavItem = (typeof NAV_ITEMS)[number]

export const NAV_NAME: Record<NavItem, string> = { hours: 'Hours', blocks: 'Timeblock', today: 'Today', pad: 'Pads', diary: 'Diary', sort: 'Sort' }
// What each is, for a screen reader and under a button.
export const NAV_SAYS: Record<NavItem, string> = {
  hours: 'The day, one hour at a time',
  blocks: 'The day as blocks of hours, each given to a pad',
  today: 'The lines given to the day, and what is to come',
  pad: 'The Inbox and each pad',
  diary: 'Free writing, a paragraph at a time',
  sort: 'Lines of every pad or the pads picked, one card at a time',
}

// The nav as it was before it could be set: Hours, Today, +, Pads, Settings.
export const NAV_DEFAULT: readonly NavItem[] = ['hours', 'today', 'pad']

const isItem = (word: unknown): word is NavItem => (NAV_ITEMS as readonly unknown[]).includes(word)
// In the fixed order, each once.
const ordered = (items: readonly NavItem[]): NavItem[] => NAV_ITEMS.filter((item) => items.includes(item))

// The kept choice: the words of the ones in the nav, with commas. Nothing kept is the
// default; an empty text is a nav with none (the + and Settings alone). A word this build
// does not know is left out.
export function parseNav(text: string | null | undefined): NavItem[] {
  if (text === null || text === undefined) return [...NAV_DEFAULT]
  return ordered(text.split(',').map((word) => word.trim()).filter(isItem))
}
export const formatNav = (items: readonly NavItem[]): string => ordered(items).join(',')

// One taken out of the nav or put in.
export function toggleNav(items: readonly NavItem[], item: NavItem): NavItem[] {
  return ordered(items.includes(item) ? items.filter((it) => it !== item) : [...items, item])
}

// The ones that are buttons on Settings: every one that is not in the nav.
export const navRest = (items: readonly NavItem[]): NavItem[] => NAV_ITEMS.filter((item) => !items.includes(item))

// The nav's cells around the +, which stays in the middle: with an odd count the extra one
// is before it (Hours, Today, +, Pads).
export function navSides(items: readonly NavItem[]): { before: NavItem[]; after: NavItem[] } {
  const all = ordered(items)
  const half = Math.ceil(all.length / 2)
  return { before: all.slice(0, half), after: all.slice(half) }
}
