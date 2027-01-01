// What the two functions that take a connect token share (mcp and api): who is asking, the
// rows that token reads, the account's day, and the two ways either writes. A connect token
// is made in Settings > Connect an AI, or on the site's connect page (connect.html).
//
// Everything here is with the service role, so every query names the user.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { tokenHash } from '../capture/shape.ts'
import { readStart, todayIn } from '../telegram/shape.ts'
import { slotWords, type Line, type Table } from '../telegram/lines.ts'
import { INBOX, scoped, table, type Context, type Hours, type NewRow, type Write } from '../mcp/shape.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const TZ = env('TELEGRAM_TZ') || 'Asia/Manila' // the bot's: an account has no time zone of its own yet
const MAX_ROWS = 20_000
export const LAPSED = 'Sync is paused: the free days are over. Subscribe in Settings > Sync.'

export interface Who { id: string; user: string; label: string; pads: string[] | null }

export async function whoIs(admin: SupabaseClient, bearer: string): Promise<Who | null> {
  const { data } = await admin.from('capture_tokens').select('id, user_id, label, pads')
    .eq('token_hash', await tokenHash(bearer)).eq('scope', 'connect').is('revoked_at', null).maybeSingle()
  if (!data) return null
  await admin.from('capture_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', data.id)
  return { id: data.id as string, user: data.user_id as string, label: (data.label as string | null) ?? '', pads: (data.pads as string[] | null) ?? null }
}

// Every row of the account that is not deleted, as the bot loads them, then only what the
// token may read.
export async function load(admin: SupabaseClient, who: Who): Promise<Table> {
  const rows: Line[] = []
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error } = await admin.from('nodes')
      .select('id, parent_id, rank, text, done, done_at, doing, cancelled, header, divider, numbered, checkbox, pad, pad_type, listed, hidden, slot, icon, color, pinned, later_until, later_rank, repeat_plan, origin, collapsed, home, trashed, deleted_at')
      .eq('user_id', who.user).order('id').range(from, from + 999)
    if (error) throw error
    // The tools read the day and the rule by their old names (see the bot's load).
    rows.push(...(data as (Line & { later_until: string | null; repeat_plan: string | null })[]).map((r) => ({ ...r, out_until: r.later_until, repeat_rule: r.repeat_plan })))
    if (data.length < 1000) break
  }
  return table(scoped(rows, who.pads))
}

export async function clock(admin: SupabaseClient, who: Who): Promise<{ tz: string; start: number; today: string }> {
  const { data } = await admin.from('hour_settings').select('value').eq('user_id', who.user).eq('key', 'day.start').maybeSingle()
  const start = readStart(data?.value)
  return { tz: TZ, start, today: todayIn(new Date(), TZ, start) }
}

// What capture says of the line: where and when it went are there only when they were asked for.
export interface Captured { id?: string; text?: string; duplicate?: boolean; error?: string; pad?: string; slot?: string; later?: string; doing?: boolean; done?: boolean }

// The capture function does the adding, with the same token: one place writes a line.
export async function capture(bearer: string, input: unknown): Promise<{ status: number; body: Captured | null }> {
  const res = await fetch(`${env('SUPABASE_URL')}/functions/v1/capture`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

// The writes these functions make themselves: patches of done, of doing, of cancelled, of
// the archive's columns, of a line's place or of its words, on rows `change`, `cancel`,
// `moveLines` and `edit` (mcp/shape.ts) or `move` (api/shape.ts) took from what the token
// reads. A change from outside is a write to the account, as a device's is, so a lapsed
// account is refused as capture refuses it. The server's trigger keeps a row a device
// stamped later, so what comes back with a patch's stamp is what took.
export async function writes(admin: SupabaseClient, who: Who, list: readonly Write[]): Promise<string[] | { error: string }> {
  const { data: plan } = await admin.rpc('sync_state', { uid: who.user })
  if ((plan as { state?: string } | null)?.state === 'lapsed') return { error: LAPSED }
  const took: string[] = []
  for (const { ids, patch } of list) {
    const stamp = Date.parse(patch.updated_at as string)
    for (let from = 0; from < ids.length; from += 100) {
      const { data, error } = await admin.from('nodes').update(patch)
        .eq('user_id', who.user).in('id', ids.slice(from, from + 100)).select('id, updated_at')
      if (error) throw error
      for (const r of data ?? []) if (Date.parse(r.updated_at as string) === stamp) took.push(r.id as string)
    }
  }
  return took
}

export const write = (admin: SupabaseClient, who: Who, w: Write) => writes(admin, who, [w])

// Whether the account may be written to: a lapsed one reads and does not write.
async function lapsed(admin: SupabaseClient, who: Who): Promise<boolean> {
  const { data: plan } = await admin.rpc('sync_state', { uid: who.user })
  return (plan as { state?: string } | null)?.state === 'lapsed'
}

// New rows, whole (mcp/shape.ts's rowOf: add_lines and create_pad), for the account that
// asks and no other. One statement, so an outline is added whole or not at all; the row cap
// holds the service role too.
export async function inserts(admin: SupabaseClient, who: Who, rows: readonly NewRow[]): Promise<string[] | { error: string }> {
  if (await lapsed(admin, who)) return { error: LAPSED }
  const { data, error } = await admin.from('nodes').insert(rows.map((r) => ({ ...r, user_id: who.user }))).select('id')
  if (error) {
    if (error.code === '54000') return { error: 'The account is at its limit of lines' }
    throw error
  }
  return (data ?? []).map((r) => r.id as string)
}

// What Hours keeps beside the lines (hour_entries' lost, hour_settings' blocks), read and
// written for the account that asks. The hours tables keep their stamp in ms, and their
// trigger drops a write that is not newer than the row it would replace.
export function hoursFor(admin: SupabaseClient, who: Who): Hours {
  return {
    lost: async (days) => {
      const { data, error } = await admin.from('hour_entries').select('day, hour').eq('user_id', who.user).in('day', [...days]).eq('lost', true)
      if (error) throw error
      return (data ?? []) as { day: string; hour: number }[]
    },
    settings: async (prefix) => {
      const { data, error } = await admin.from('hour_settings').select('key, value').eq('user_id', who.user).like('key', `${prefix.replace(/[%_\\]/g, '')}%`)
      if (error) throw error
      return (data ?? []) as { key: string; value: string }[]
    },
    setLost: async (day, hour, lost, at) => {
      if (await lapsed(admin, who)) return { error: LAPSED }
      const { error } = await admin.from('hour_entries').upsert({ user_id: who.user, day, hour, lost, updated_at: at }, { onConflict: 'user_id,day,hour' })
      if (error) throw error
      return true
    },
    setSettings: async (rows, at) => {
      if (await lapsed(admin, who)) return { error: LAPSED }
      const { error } = await admin.from('hour_settings').upsert(rows.map((r) => ({ user_id: who.user, key: r.key, value: r.value, updated_at: at })), { onConflict: 'user_id,key' })
      if (error) throw error
      return true
    },
  }
}

// Everything the tools need (mcp/shape.ts's Context), for whoever asks: the connector, the
// API's tools and the chat build theirs here, so a tool is one thing everywhere. `bearer` is
// what the capture function is asked with: a connect token, or a session's access token for
// someone signed in (capture takes both). `who.pads` null is the whole account.
export function context(admin: SupabaseClient, who: Who, bearer: string): Context {
  let rows: Promise<Table> | null = null // read once a request, and only when a tool asks
  return {
    rows: () => (rows ??= load(admin, who)),
    inbox: !who.pads || who.pads.includes(INBOX),
    whole: !who.pads,
    clock: () => clock(admin, who),
    add: async (input) => {
      const { status, body } = await capture(bearer, input)
      if (status >= 400 || !body?.id) return { error: body?.error ?? 'Could not save the line' }
      // A link caught before and still open is left where it is, as it is.
      if (body.duplicate) return { added: body.text, id: body.id, already_there: true }
      return {
        added: body.text, id: body.id, where: body.pad ?? 'Inbox',
        ...(body.slot ? { scheduled: slotWords(body.slot) ?? body.slot } : {}), ...(body.later ? { later_until: body.later } : {}),
        ...(body.doing ? { state: 'doing' } : {}), ...(body.done ? { state: 'done' } : {}),
      }
    },
    write: (w) => write(admin, who, w),
    writes: (w) => writes(admin, who, w),
    insert: (r) => inserts(admin, who, r),
    hours: hoursFor(admin, who),
  }
}
