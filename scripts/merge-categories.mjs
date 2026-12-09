#!/usr/bin/env node
// The one-time move from categories to pads, for one account (PLAN.md under "Pads and
// categories become one"; the rule itself is packages/core/src/merge.ts, with its tests).
// It reads the account, prints the plan, and writes nothing unless told to.
//
//   node scripts/merge-categories.mjs --user <email or id>                 the plan, printed
//   node scripts/merge-categories.mjs --user <...> --map scripts/.merge/kevin.json
//                                                                          with the account's exceptions
//   node scripts/merge-categories.mjs --user <...> [--map ...] --apply     save a dump, then write
//   node scripts/merge-categories.mjs --user <...> --revert <moment>       put the rows back as they
//                                                                          stood at that moment (ISO)
//   node scripts/merge-categories.mjs --all                                 every account that has
//                                                                          categories, counts only
//
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. `--today YYYY-MM-DD` sets the day a
// reminder for now is given (the day in Manila when left out). `--lines` lists every move.
// Dumps and mapping files go in scripts/.merge/, which git ignores: they hold pad content.
//
// The write is one request, so one statement: all of it lands or none. Every changed row
// carries one stamp, later than any the account has, so each device pulls it as a unit.
// Run it with the apps closed, or sync them first: a device holding an unsent edit to a
// moved line would send it after and win.
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const die = (msg) => { console.error(msg); process.exit(1) }

for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) if (!process.env[k]) die(`Set ${k} first.`)
if (!flag('all') && !value('user')) die('Name the account: --user <email or id>, or --all for the counts of every account.')

// Core is TypeScript with no build step: Vite (the web app's) loads it as it is.
const web = createRequire(resolve(root, 'apps/web/package.json'))
const { createServer } = await import(pathToFileURL(web.resolve('vite')).href)
const vite = await createServer({ root: resolve(root, 'packages/core'), configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } })
const core = await vite.ssrLoadModule(resolve(root, 'packages/core/src/index.ts'))
const { createClient } = await import('@supabase/supabase-js')
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

async function everything(table, user, order) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select('*').eq('user_id', user).order(order).range(from, from + 999)
    if (error) throw error
    out.push(...data)
    if (data.length < 1000) return out
  }
}
async function userId(who) {
  if (/^[0-9a-f-]{36}$/i.test(who)) return who
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const hit = data.users.find((u) => u.email?.toLowerCase() === who.toLowerCase())
    if (hit) return hit.id
    if (data.users.length < 200) die(`No account with the address ${who}.`)
  }
}
const table = (wire) => Object.fromEntries(wire.map((w) => [w.id, core.fromWire(w).row]))
const ctxFrom = (start) => {
  let t = start
  return { now: () => new Date(++t).toISOString(), newId: () => crypto.randomUUID() }
}
// One stamp, later than anything the account holds (a device's clock may run ahead).
const momentAfter = (wire) => new Date(Math.max(Date.now(), ...wire.map((w) => Date.parse(w.updated_at) + 1))).toISOString()
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const short = (t) => (t.length > 70 ? `${t.slice(0, 67)}…` : t).replace(/\n/g, ' ')

async function plan(user, map) {
  const wire = await everything('nodes', user, 'id')
  const cats = await everything('hour_categories', user, 'position')
  const all = table(wire)
  const moment = momentAfter(wire)
  const { rows, report } = core.planMerge(all, cats, map, ctxFrom(Date.parse(moment)), value('today') ?? manila(), moment)
  return { wire, cats, all, rows, report, moment }
}

function print(report, cats, all, rows) {
  const live = Object.values(all).filter((r) => r.deletedAt === null)
  console.log(`${cats.length} categories (${cats.filter((c) => c.archived).length} archived), ${live.filter((r) => r.category && !r.pad).length} live lines with a category, ${Object.values(all).filter((r) => r.deletedAt !== null && r.category).length} archived ones.`)
  const list = (title, items) => { if (items.length) console.log(`\n${title} (${items.length})\n${items.map((i) => `  ${i}`).join('\n')}`) }
  list('Categories, and where each one\'s lines go', report.categories.map((c) => `${c.icon || '·'} ${c.label}  (${c.lines} lines)  →  ${c.to}`))
  list('Renamed', report.renamed)
  list('Pads made', report.padsMade)
  list('Sub-pads made', report.subsMade)
  list('Looks given', report.looks)
  list('Pads hidden', report.hidden)
  const by = new Map()
  for (const m of report.moves) {
    const key = `${m.from}  →  ${m.to}${m.remind ? '  (reminder: Now)' : ''}  [${m.kind}]`
    by.set(key, [...(by.get(key) ?? []), m])
  }
  console.log(`\nLines moved (${report.moves.length})`)
  for (const [key, moves] of by) {
    console.log(`  ${moves.length}  ${key}`)
    if (flag('lines')) for (const m of moves) console.log(`       ${short(m.text)}`)
  }
  const inbox = Object.entries(report.inbox).filter(([, n]) => n)
  console.log(`\nOut of the Inbox: ${inbox.map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}.`)
  console.log(`Left where they are: ${report.stayed.nested} under another line, ${report.stayed.kept} kept by the mapping, ${report.stayed.headers} headers and dividers, ${report.stayed.noPlace} whose category has no place, ${report.stayed.archived} archived.`)
  const lost = core.lostFromInbox(all, rows)
  console.log(lost.length ? `\nCHECK: ${lost.length} Inbox lines would be in a pad with no reminder, day or hour:\n${lost.map((r) => `  ${short(r.text)}`).join('\n')}` : '\nCheck: every line that was in the Inbox is in the Inbox, in Later or in Today.')
  list('Warnings', report.warnings)
  console.log(`\n${report.changed} rows would change.`)
}

async function write(user, rows) {
  const { error } = await db.from('nodes').upsert(rows.map((r) => ({ ...core.toWire(r), user_id: user })))
  if (error) throw error
  // The server drops a write older than what it has, without a word: read them back.
  const now = table(await everything('nodes', user, 'id'))
  return rows.filter((r) => now[r.id]?.updatedAt !== r.updatedAt)
}

try {
  if (flag('all')) {
    const { data, error } = await db.from('hour_categories').select('user_id')
    if (error) throw error
    const users = [...new Set(data.map((d) => d.user_id))]
    console.log(`${users.length} accounts have categories.`)
    for (const user of users) {
      const { report, cats } = await plan(user, {})
      console.log(`  ${user}: ${cats.length} categories, ${report.padsMade.length} pads to make, ${report.moves.length} lines to move, ${report.changed} rows to change${report.warnings.length ? `, ${report.warnings.length} warnings` : ''}.`)
    }
  } else if (value('revert')) {
    const user = await userId(value('user'))
    const at = new Date(value('revert'))
    if (Number.isNaN(at.getTime())) die('--revert takes a moment, like 2026-12-09T04:00:00Z.')
    const { data, error } = await db.rpc('nodes_as_of', { at: at.toISOString() }).eq('user_id', user).limit(100000)
    if (error) throw error
    const then = table(data)
    const wire = await everything('nodes', user, 'id')
    const now = table(wire)
    const moment = momentAfter(wire)
    const back = []
    for (const id in now) {
      const was = then[id]
      // A row made since then (a new pad, a new sub-pad) is deleted; any other goes back as it was.
      if (!was) { if (now[id].deletedAt === null) back.push({ ...now[id], deletedAt: moment, trashed: true, updatedAt: moment }) }
      else if (!core.sameRow({ ...was, updatedAt: '' }, { ...now[id], updatedAt: '' })) back.push({ ...was, updatedAt: moment })
    }
    console.log(`${back.length} rows differ from ${at.toISOString()}.`)
    if (!flag('apply')) console.log('Nothing written. Add --apply to put them back.')
    else {
      const missed = await write(user, back)
      console.log(missed.length ? `${missed.length} rows were not taken by the server.` : 'Written.')
    }
  } else {
    const user = await userId(value('user'))
    const map = value('map') ? JSON.parse(readFileSync(resolve(value('map')), 'utf8')) : {}
    const { wire, cats, all, rows, report, moment } = await plan(user, map)
    print(report, cats, all, rows)
    if (!flag('apply')) console.log('Nothing written. This was the dry run; add --apply to write.')
    else if (report.changed === 0) console.log('Nothing to write.')
    else {
      const dir = resolve(root, 'scripts/.merge')
      mkdirSync(dir, { recursive: true })
      const before = new Date().toISOString()
      const dump = resolve(dir, `dump-${user}-${before.replace(/[:.]/g, '-')}.json`)
      writeFileSync(dump, JSON.stringify({ user, before, nodes: wire, hour_categories: cats }))
      console.log(`\nDump saved: ${dump}`)
      const missed = await write(user, core.changedRows(all, rows))
      console.log(missed.length ? `${missed.length} rows were not taken by the server (a newer write was there): run the dry run again.` : `Written, stamped ${moment}.`)
      console.log(`To undo: node scripts/merge-categories.mjs --user ${user} --revert ${before} --apply`)
    }
  }
} finally {
  await vite.close()
}
