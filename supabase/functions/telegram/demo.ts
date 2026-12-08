// The demo account's pad: what a chat that is linked to no account asks about. Made up,
// small, and with one of everything the bot has to tell apart (pads, sub items, done and
// cancelled lines, hours, days, Later, a recurring item, an archived line, categories).
//
// Its days are written from today, so "what is on today" has an answer on any day: the
// function writes the rows again when the day has changed (ensureDemo in index.ts). The
// ids are made from the account and each line's key, so writing twice is writing over.
// No import and nothing of Deno's, so Vitest runs it (apps/web/src/telegram.test.ts) and
// the same rows are the fixture the bot's tools are tested on.

export const DEMO_CATEGORIES = [
  { id: 'work', label: 'Work', color: 'blue', icon: '' },
  { id: 'home', label: 'Home', color: 'moss', icon: '' },
  { id: 'errands', label: 'Errands', color: 'ochre', icon: '' },
  { id: 'reading', label: 'Reading', color: 'plum', icon: '' },
] as const

type Cat = (typeof DEMO_CATEGORIES)[number]['id']

interface Spec {
  key: string
  text: string
  pad?: true
  header?: true
  divider?: true
  doing?: true
  done?: number        // crossed out this many days ago
  cancelled?: true     // with done
  archived?: number    // archived this many days ago
  day?: number         // given to the day this many days from today, no hour
  hour?: [day: number, from: number, hours?: number]
  later?: number       // out until this many days from today
  repeat?: 'daily'     // a recurring item's template
  cat?: Cat
  pinned?: true
  kids?: Spec[]
}

// The line whose day says which day the rows were written for.
export const DEMO_MARKER = 'plan'

const TREE: Spec[] = [
  { key: DEMO_MARKER, text: 'Plan the day', day: 0, pinned: true },
  { key: 'mika', text: 'Reply to Mika about the Baguio dates', doing: true, day: 0 },
  { key: 'dentist', text: 'Call the dentist about the chipped tooth', hour: [0, 15], cat: 'errands' },
  { key: 'plants-today', text: 'Water the plants', hour: [0, 8], done: 0, cat: 'home' },
  { key: 'passport', text: 'Renew passport: book the DFA appointment', hour: [1, 10, 2], cat: 'errands',
    kids: [
      { key: 'passport-photo', text: 'Bring the old passport and a photocopy' },
      { key: 'passport-fee', text: 'Fee is 950 pesos for regular processing' },
    ] },
  { key: 'bill', text: 'Pay the electric bill', done: 1, cat: 'home' },
  { key: 'sqlite', text: 'A visual guide to SQLite indexes https://example.com/sqlite-indexes', cat: 'reading' },
  { key: 'gym', text: 'Cancel the gym trial', done: 2, cancelled: true },
  { key: 'internet', text: 'Compare internet plans', done: 6, archived: 5, cat: 'home' },
  { key: 'faucet', text: 'Ask the landlord about the leaking faucet', later: 2, cat: 'home' },
  { key: 'gift', text: 'Buy a birthday gift for Tita Cora', later: 5, cat: 'errands' },
  { key: 'plants', text: 'Water the plants', repeat: 'daily', cat: 'home' },

  { key: 'trip', text: 'Trip to Baguio', pad: true, kids: [
    { key: 'trip-before', text: 'Before we go', header: true },
    { key: 'trip-bus', text: 'Book the bus tickets (Friday night, 11pm trip)', done: 3 },
    { key: 'trip-house', text: 'Reserve the transient house', kids: [
      { key: 'trip-parking', text: 'Ask if parking is included' },
      { key: 'trip-deposit', text: 'Send the 50% deposit', day: 1 },
    ] },
    { key: 'trip-pack', text: 'Packing', kids: [
      { key: 'trip-jacket', text: 'Jacket', done: 1 },
      { key: 'trip-powerbank', text: 'Power bank' },
      { key: 'trip-umbrella', text: 'Umbrella' },
    ] },
    { key: 'trip-ideas', text: 'Ideas', divider: true },
    { key: 'trip-farm', text: 'Strawberry farm in La Trinidad' },
    { key: 'trip-market', text: 'Night market on Harrison Road' },
    { key: 'trip-cafe', text: 'Breakfast at Cafe by the Ruins' },
  ] },

  { key: 'read', text: 'Reading list', pad: true, kids: [
    { key: 'read-ddia', text: 'Designing Data-Intensive Applications: chapter 7, transactions', doing: true, cat: 'reading' },
    { key: 'read-hail', text: 'Project Hail Mary', cat: 'reading' },
    { key: 'read-planner', text: 'How Postgres chooses a query plan https://example.com/postgres-planner', cat: 'reading' },
    { key: 'read-pragmatic', text: 'The Pragmatic Programmer', done: 10, cat: 'reading' },
  ] },

  { key: 'work', text: 'Work', pad: true, kids: [
    { key: 'work-export', text: 'Ship the invoice export', hour: [0, 10, 2], cat: 'work', kids: [
      { key: 'work-csv', text: 'Add the CSV download', done: 1 },
      { key: 'work-empty', text: 'Handle months with no invoices' },
      { key: 'work-rounding', text: 'Write the test for rounding' },
    ] },
    { key: 'work-review', text: "Review Paolo's pull request on rate limits", day: 1, cat: 'work' },
    { key: 'work-planning', text: 'Quarterly planning notes', cat: 'work', kids: [
      { key: 'work-hiring', text: 'Hiring: one backend engineer' },
      { key: 'work-cron', text: 'Retire the old cron server by March' },
    ] },
    { key: 'work-login', text: 'Fix the flaky login test', done: 1, cat: 'work' },
    { key: 'work-slides', text: "Prepare slides for Monday's demo", cat: 'work' },
  ] },
]

// A uuid made from the account and a line's key (the shape of linkId in capture/shape.ts).
export async function demoId(user: string, key: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${user}|telegram-demo|${key}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export function addDays(day: string, n: number): string {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export interface DemoRow {
  id: string; user_id: string; parent_id: string | null; rank: string; text: string
  done: boolean; done_at: string | null; doing: boolean; cancelled: boolean; collapsed: boolean
  numbered: boolean; header: boolean; divider: boolean; pad: boolean; slot: string | null
  category: string | null; pinned: boolean; count_hidden: boolean; due: null; out_until: string | null
  fresh: boolean; repeat: null; repeat_rule: string | null; origin: string | null; trashed: boolean
  icon: string | null; color: string | null; hidden: boolean
  updated_at: string; deleted_at: string | null
}

// The whole pad as rows. `today` is the day they are written for ('YYYY-MM-DD'), `now`
// the moment, and `ranks` is ranksBetween from packages/core/src/rank.ts.
export async function demoRows(
  user: string, today: string, now: Date,
  ranks: (a: string | null, b: string | null, n: number) => string[],
): Promise<DemoRow[]> {
  const out: DemoRow[] = []
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString()
  const walk = async (specs: Spec[], parent: string | null) => {
    const rs = ranks(null, null, specs.length)
    for (const [i, s] of specs.entries()) {
      const id = await demoId(user, s.key)
      let slot: string | null = null
      if (s.hour) slot = `${addDays(today, s.hour[0])}T${String(s.hour[1]).padStart(2, '0')}${(s.hour[2] ?? 1) > 1 ? `+${s.hour[2]! - 1}` : ''}`
      else if (s.day !== undefined) slot = addDays(today, s.day)
      const rule = s.repeat === 'daily'
        ? JSON.stringify({ mode: 'every', n: 1, unit: 'd', keep: 'reuse', on: [], from: today, next: addDays(today, 1), slot: `${today}T08`, at: today })
        : null
      out.push({
        id, user_id: user, parent_id: parent, rank: rs[i]!, text: s.text,
        done: s.done !== undefined, done_at: s.done !== undefined ? ago(s.done) : null,
        doing: s.doing === true, cancelled: s.cancelled === true, collapsed: false, numbered: false,
        header: s.header === true, divider: s.divider === true, pad: s.pad === true, slot,
        category: s.cat ?? null, pinned: s.pinned === true, count_hidden: false, due: null,
        out_until: rule ? '9999-12-31' : s.later !== undefined ? addDays(today, s.later) : null,
        fresh: false, repeat: null, repeat_rule: rule,
        origin: s.key === 'plants-today' ? await demoId(user, 'plants') : null,
        trashed: false, icon: null, color: null, hidden: false, updated_at: now.toISOString(),
        deleted_at: s.archived !== undefined ? ago(s.archived) : null,
      })
      if (s.kids) await walk(s.kids, id)
    }
  }
  await walk(TREE, null)
  return out
}
