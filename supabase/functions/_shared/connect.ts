// What the two functions that take a connect token share (mcp and api): who is asking, the
// rows that token reads, the account's day, and the two ways either writes. A connect token
// is made in Settings > Connect an AI, or on the site's connect page (connect.html).
//
// Everything here is with the service role, so every query names the user.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { tokenHash } from '../capture/shape.ts'
import { readStart, todayIn } from '../telegram/shape.ts'
import type { Line, Table } from '../telegram/lines.ts'
import { scoped, table, type Write } from '../mcp/shape.ts'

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
      .select('id, parent_id, rank, text, done, done_at, doing, cancelled, header, divider, pad, slot, icon, color, pinned, later_until, repeat_plan, home, trashed, deleted_at')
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
