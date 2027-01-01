// A spot: a place in the app, as an address: what the web app keeps after the # (and the Mac app, in
// its page), so a link, a bookmark, a reload and the browser's Back all end on the same
// screen. One codec for every client, with no DOM and no store: the web's shell says where it
// is with `spotHash` and reads where to go with `parseSpot`.
//
//   #hours                    the hour the clock is in
//   #hours/2026-12-13T14      one hour of one day (the calendar's, as a slot says it)
//   #timeblock                the day as blocks of hours, each given to a pad (the code's `blocks`)
//   #diary                    the Diary: free writing, a paragraph at a time
//   #today  #future  #remind  the day, and Later's two halves
//   #pads                     the list of pads
//   #pad/inbox  #pad/<id>     a pad (#pad alone: the one this device had open)
//   #line/<id>                a line, wherever it lives now: its pad, Today or the Archive
//   #archive                  the Archive
//   #all                      All Items: every pad's lines, pad after pad
//   #sort/inbox  #sort/<id>   Sort over a pad (#sort alone: the open pad; #sort/today: today's lines; #sort/all: every pad's;
//                             #sort/mix: the Sort view of the nav, dealing what the device has it set to)
//   #search                   Search, over whatever was open
//   #focus/<id>,<id>          those lines alone on the screen, each with what is under it
//   #focus                    the Focus view: every line that is being done
//   #deleted  #tree  #settings
//
// In a browser the same words are the address's path since 2026-12-15 (/pad/inbox: `spotPath`,
// `parseSpotPath`); after the # they are the Mac app's, and every link of before.
//
// An address that was ever written stays readable: #later is Remind, #categories the pads.
// Anything else (a sign-in's #access_token=…, a typo) is no place, and the shell leaves it.

// `pad`: null is the Inbox, undefined the pad the device had open.
export type Spot =
  | { to: 'hours'; at: { day: string; hour: number } | null }
  | { to: 'today' | 'future' | 'remind' | 'pads' | 'archive' | 'all' | 'deleted' | 'tree' | 'settings' | 'search' | 'doing' | 'blocks' | 'diary' }
  | { to: 'pad'; pad?: string | null }
  | { to: 'line'; id: string }
  | { to: 'sort'; pad?: string | null; day?: boolean; all?: boolean; mix?: boolean }
  | { to: 'focus'; ids: string[] }

export const INBOX_WORD = 'inbox'
const TODAY_WORD = 'today'
const ALL_WORD = 'all'
const MIX_WORD = 'mix'
// A row's id: a UUID, or whatever a test or an old build made. Nothing an address would break on.
const ID = /^[\w-]{1,64}$/
// The most lines an address focuses on: past that it says none, and the app stays where it is.
const FOCUS_MAX = 50
const HOUR = /^(\d{4}-\d{2}-\d{2})T(\d{2})$/
const PLAIN: Record<string, Spot> = {
  today: { to: 'today' },
  future: { to: 'future' },
  remind: { to: 'remind' },
  later: { to: 'remind' },
  pads: { to: 'pads' },
  categories: { to: 'pads' },
  archive: { to: 'archive' },
  all: { to: 'all' },
  deleted: { to: 'deleted' },
  tree: { to: 'tree' },
  settings: { to: 'settings' },
  search: { to: 'search' },
  timeblock: { to: 'blocks' },
  diary: { to: 'diary' },
}

function realDay(day: string): boolean {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const at = new Date(Date.UTC(y, m - 1, d))
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d
}

const padOf = (word: string): string | null | undefined => (word === INBOX_WORD ? null : ID.test(word) ? word : undefined)

// The place a fragment names ('#pad/…', with or without the #), or null for none.
export function parseSpot(hash: string): Spot | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  // A trailing slash is a hand's: #pads/ is #pads.
  const parts = raw.replace(/\/+$/, '').split('/')
  const head = parts[0] ?? ''
  const rest = parts[1]
  if (parts.length > 2) return null
  if (head === 'hours') {
    if (rest === undefined) return { to: 'hours', at: null }
    const m = HOUR.exec(rest)
    const hour = m ? Number(m[2]) : -1
    // An hour that cannot be is the hour it is now, not a dead link.
    return { to: 'hours', at: m && hour < 24 && realDay(m[1]!) ? { day: m[1]!, hour } : null }
  }
  if (head === 'pad') {
    if (rest === undefined) return { to: 'pad' }
    const pad = padOf(rest)
    return pad === undefined ? { to: 'pads' } : { to: 'pad', pad }
  }
  if (head === 'sort') {
    if (rest === undefined) return { to: 'sort' }
    if (rest === TODAY_WORD) return { to: 'sort', day: true }
    if (rest === ALL_WORD) return { to: 'sort', all: true }
    if (rest === MIX_WORD) return { to: 'sort', mix: true }
    const pad = padOf(rest)
    return pad === undefined ? { to: 'sort' } : { to: 'sort', pad }
  }
  if (head === 'focus') {
    // Alone, it is the Focus view (the code's `doing`): the lines being done.
    if (rest === undefined) return { to: 'doing' }
    const ids = rest.split(',')
    return ids.length > 0 && ids.length <= FOCUS_MAX && ids.every((id) => ID.test(id)) ? { to: 'focus', ids } : null
  }
  if (head === 'line') return rest !== undefined && ID.test(rest) ? { to: 'line', id: rest } : null
  if (rest !== undefined) return null
  return PLAIN[head] ?? null
}

// The fragment for a place, # included. A place that says no pad is written with none.
export function spotHash(place: Spot): string {
  if (place.to === 'hours') return place.at ? `#hours/${place.at.day}T${String(place.at.hour).padStart(2, '0')}` : '#hours'
  if (place.to === 'pad') return place.pad === undefined ? '#pad' : `#pad/${place.pad ?? INBOX_WORD}`
  if (place.to === 'line') return `#line/${place.id}`
  if (place.to === 'focus') return `#focus/${place.ids.join(',')}`
  if (place.to === 'doing') return '#focus'
  if (place.to === 'blocks') return '#timeblock'
  if (place.to === 'sort') return place.day ? `#sort/${TODAY_WORD}` : place.all ? `#sort/${ALL_WORD}` : place.mix ? `#sort/${MIX_WORD}` : place.pad === undefined ? '#sort' : `#sort/${place.pad ?? INBOX_WORD}`
  return `#${place.to}`
}

// The same as a path, / included: what a browser's address has since 2026-12-15 (Kevin: "No
// more fragments"). `parseSpot` reads one too, with its first / taken off.
export function spotPath(place: Spot): string {
  return '/' + spotHash(place).slice(1)
}

// The place a path names ('/pad/inbox'), or null for none ('/' is none).
export function parseSpotPath(pathname: string): Spot | null {
  return pathname.startsWith('/') ? parseSpot(pathname.slice(1)) : null
}

// A link to a place for outside the app (the clipboard, a message): the site's address, so
// it opens in a browser anywhere. The Mac app's own address (app://) is nobody else's.
export function spotUrl(site: string, place: Spot): string {
  return site + spotPath(place)
}
