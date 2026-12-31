// Capture: one line into the Inbox, or a pad, from anywhere that can send a POST. Every capture tool
// (a bookmarklet, a share sheet, a shortcut, a script) is a thin client of this.
//
//   POST /functions/v1/capture
//   Authorization: Bearer <a session's access token, or a capture token (hp_...)>
//   { "text": "a thought, or a page's title", "url": "https://...", "note": "what was selected" }
//
// text or url, or both. The answer is { id, text, duplicate }, and for a session (an app,
// never a token) `rows`: the line and its note as they are stored, so the app shows the
// line's card with no sync in between.
//
// Where and when, all optional (2026-12-23; the rules are readPlace and when in shape.ts):
//   "pad": "Work"            a pad, by name or id. Left out, or "Inbox": the Inbox.
//   "day": "today"           the person's day: today, tomorrow or YYYY-MM-DD. No hour.
//   "hour": "now" | 14       the hour it is now, or an hour of `day` (today when left out);
//   "hours": 2               how many hours from there.
//   "night": true            the day's night.
//   "later": "2027-01-05"    a reminder: the line waits in Later until that day.
//   "doing": true            the line is being done.
// The answer then says them back: pad (its name), slot, later, doing, done. A time that is
// over makes the line done as it is made. A link caught before that is still open is left
// where it is.
//
// What it does (the rules are in shape.ts, tested from apps/web/src/capture.test.ts):
//   - The line is its words, then its link: the pad already draws a bare URL as a link.
//   - A link with no words gets its page's title, fetched here.
//   - It lands at the top of the Inbox (the root level), under the pins, with the dot of a
//     line not touched yet (`fresh`).
//   - A link's id is made from the account and the link. Caught again while its line is
//     alive and open, nothing is written (a note still goes under it); caught again after
//     it was crossed out or deleted, the same line comes back to the top of the Inbox.
//   - A note is a line under the captured one.
//
// Who is asking: a session's token is checked by the auth server, as in watch-token. A
// capture token is one made by create_capture_token (the capture_tokens migration): only
// its hash is kept, it can add lines and nothing else, and it can be revoked on its own.
// The rows are written with the service role, so every query here names the user.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { between } from '../../../packages/core/src/rank.ts'
import { clockIn, endRank, fetchable, findPad, laterRank, lineText, linkId, readInput, readPlace, titleFrom, tokenHash, topRank, when, type PadRow, type RootRow, type When } from './shape.ts'
import { readStart } from '../telegram/shape.ts'
import { watched } from '../_shared/report.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Max-Age': '86400',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// Who is asking, and for a connect token that names its pads, which ones: such a token
// puts a line in the Inbox or in a pad it reads, never in another.
interface Who { user: string; pads: string[] | null; app: boolean }
async function whoIs(admin: SupabaseClient, bearer: string): Promise<Who | null> {
  if (bearer.startsWith('hp_')) {
    const { data } = await admin.from('capture_tokens').select('id, user_id, pads')
      .eq('token_hash', await tokenHash(bearer)).is('revoked_at', null).maybeSingle()
    if (!data) return null
    await admin.from('capture_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', data.id)
    return { user: data.user_id as string, pads: (data.pads as string[] | null) ?? null, app: false }
  }
  const { data, error } = await admin.auth.getUser(bearer)
  return error || !data?.user ? null : { user: data.user.id, pads: null, app: true }
}

// The page's title, or '' when it cannot be had in a few seconds. Only the start of the
// page is read: the title is in the head.
async function unfurl(url: string): Promise<string> {
  if (!fetchable(url)) return ''
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; link-preview)', Accept: 'text/html,application/xhtml+xml' },
    })
    if (!res.ok || !res.body || !(res.headers.get('content-type') ?? '').includes('html')) {
      await res.body?.cancel()
      return ''
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let html = ''
    while (html.length < 200_000) {
      const { done, value } = await reader.read()
      if (done) break
      html += decoder.decode(value, { stream: true })
      if (/<\/title>/i.test(html) && /<\/head>/i.test(html)) break
    }
    await reader.cancel()
    return titleFrom(html)
  } catch {
    return ''
  }
}

// Every live row at the root level: the Inbox's lines and the pad rows. A page at a time,
// since the API hands out a thousand rows at most, and sorted in shape.ts, not by the
// database, whose collation is not the plain one ranks are compared with.
// `parent` is a pad's id for the live lines at that pad's top level, and `names` reads
// the root's pad rows well enough to find one by name.
async function roots(admin: SupabaseClient, user: string, parent: string | null = null, names = false): Promise<PadRow[]> {
  const out: PadRow[] = []
  for (let from = 0; ; from += 1000) {
    const q = admin.from('nodes').select(names ? 'id, rank, pinned, pad, text' : 'id, rank, pinned').eq('user_id', user)
    const { data, error } = await (parent === null ? q.is('parent_id', null) : q.eq('parent_id', parent))
      .is('deleted_at', null).order('id').range(from, from + 999)
    if (error) throw error
    out.push(...(data as unknown as PadRow[]))
    if (data.length < 1000) return out
  }
}

const TZ = Deno.env.get('TELEGRAM_TZ') || 'Asia/Manila' // the bot's: an account has no time zone of its own yet

// A whole row, so a line that comes back keeps nothing of its old life.
// `at` is the time of a captured line (a note under one has none) and `fresh` the dot of a
// line not touched yet.
const NO_TIME: When = { slot: null, later: null, doing: false, done: false }
const line = (id: string, user: string, parent: string | null, rank: string, text: string, now: string, fresh = false, at: When = NO_TIME, laterRank: string | null = null) => ({
  id, user_id: user, parent_id: parent, rank, text, done: at.done, done_at: at.done ? now : null, doing: at.doing, collapsed: false,
  numbered: false, header: false, divider: false, checkbox: false, pad: false, slot: at.slot, pinned: false,
  count_hidden: false, due: null, fresh, repeat: null, origin: null, cancelled: false, trashed: false, icon: null, color: null, hidden: false, pad_type: null, listed: null, home: null, later_until: at.later, later_rank: laterRank, slot_rank: null, repeat_plan: null, updated_at: now, deleted_at: null,
})

Deno.serve(watched('capture', async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!bearer) return json({ error: 'Not signed in' }, 401)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const who = await whoIs(admin, bearer)
  if (!who) return json({ error: 'Not signed in' }, 401)
  const user = who.user
  // A line from outside is a write to the account, as a device's is: an account whose sync
  // is not paid for is refused here as the tables' policies refuse it (can_sync()).
  const { data: plan } = await admin.rpc('sync_state', { uid: user })
  if ((plan as { state?: string } | null)?.state === 'lapsed') return json({ error: 'Sync is paused: the free days are over. Subscribe in Settings > Sync.' }, 402)

  const body = await req.json().catch(() => null)
  const input = readInput(body)
  if ('error' in input) return json(input, 400)
  const place = readPlace(body)
  if ('error' in place) return json(place, 400)

  try {
    const now = new Date().toISOString()
    // The rows as they are stored go back to an app with the answer, so it can show the
    // line's card at once, with no sync in between (state's takeCaptured). A token only adds
    // lines and is handed none.
    const rowsOf = (rows: unknown[]) => (who.app ? { rows } : {})
    const addNote = async (parent: string): Promise<unknown[]> => {
      if (!input.note) return []
      const { data } = await admin.from('nodes').select('rank').eq('user_id', user).eq('parent_id', parent).is('deleted_at', null)
      const rank = endRank((data ?? []).map((r) => r.rank as string), between)
      const { data: noted, error } = await admin.from('nodes').insert(line(crypto.randomUUID(), user, parent, rank, input.note, now)).select('*')
      if (error) throw error
      return noted ?? []
    }

    // A link caught before?
    const id = input.url ? await linkId(user, input.url) : crypto.randomUUID()
    const { data: had } = input.url
      ? await admin.from('nodes').select('*').eq('id', id).eq('user_id', user).maybeSingle()
      : { data: null }
    if (had && !had.done && had.deleted_at === null) {
      return json({ id, text: had.text, duplicate: true, ...rowsOf([had, ...(await addNote(id))]) })
    }

    // Where: the Inbox, or the pad that was named. A connect token that names its pads
    // reaches no other.
    const top = await roots(admin, user, null, true)
    const pad = findPad(top, place.pad)
    if (pad && 'error' in pad) return json(pad, 404)
    if (pad && who.pads && !who.pads.includes(pad.id)) return json({ error: 'This connection does not reach that pad' }, 403)
    // When: only a place with a time needs the account's clock.
    let at = { ...NO_TIME, doing: place.doing }
    let laterAt: string | null = null
    if (place.day || place.hour !== null || place.night || place.later) {
      const { data: set } = await admin.from('hour_settings').select('value').eq('user_id', user).eq('key', 'day.start').maybeSingle()
      const clock = clockIn(new Date(), TZ, readStart(set?.value))
      const got = when(place, clock)
      if ('error' in got) return json(got, 400)
      at = got
      if (at.later) {
        const { data: waiting, error } = await admin.from('nodes').select('later_until, later_rank').eq('user_id', user)
          .is('deleted_at', null).eq('pad', false).not('later_until', 'is', null).not('later_rank', 'is', null).limit(5000)
        if (error) throw error
        laterAt = laterRank(waiting as { later_until: string; later_rank: string }[], at.later, clock.today, between)
      }
    }

    const title = input.bare ? await unfurl(input.url!) : input.text
    const text = lineText(title, input.url)
    const rank = topRank(pad ? await roots(admin, user, pad.id) : top, between)
    // A line with a reminder has no dot, as the app's has none (core's boomerang).
    const row = line(id, user, pad?.id ?? null, rank, text, now, !at.later, at, laterAt)

    let written = false
    let stored: unknown[] = []
    if (had) {
      // It comes back. No row comes out when a device's clock is ahead of the server's and
      // the old row wins (nodes_before_write); the capture is then a new line.
      const { data } = await admin.from('nodes').update(row).eq('id', id).eq('user_id', user).select('*')
      stored = data ?? []
      written = stored.length > 0
    } else {
      const { data, error } = await admin.from('nodes').insert(row).select('*')
      if (error && error.code !== '23505') throw error // 23505: the id is taken by a row that is not this account's
      written = !error
      stored = data ?? []
    }
    if (!written) {
      row.id = crypto.randomUUID()
      const { data, error } = await admin.from('nodes').insert(row).select('*')
      if (error) throw error
      stored = data ?? []
    }
    return json({
      id: row.id, text, duplicate: false, ...rowsOf([...stored, ...(await addNote(row.id))]),
      ...(pad ? { pad: pad.text } : {}), ...(at.slot ? { slot: at.slot } : {}), ...(at.later ? { later: at.later } : {}),
      ...(at.doing ? { doing: true } : {}), ...(at.done ? { done: true } : {}),
    })
  } catch (e) {
    console.error('capture failed', e)
    return json({ error: 'Could not save the line' }, 500)
  }
}))
