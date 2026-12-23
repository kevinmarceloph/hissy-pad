// Settings > Connect an AI: connections an AI app (Claude, ChatGPT, Cursor, anything that
// speaks MCP) reads the account's lines through (supabase/functions/mcp). A connection is
// a connect token: made by create_connect_token(), shown once, kept by the server as a
// hash, and ended by revoke_capture_token(). The app keeps nothing of it.
import type { SupabaseClient } from '@supabase/supabase-js'

export const INBOX_ID = '00000000-0000-0000-0000-000000000000' // the Inbox in a token's pads

type Client = Pick<SupabaseClient, 'rpc' | 'from'>

export interface Connection {
  id: string
  label: string
  pads: string[] | null // null: every pad
  last_used_at: string | null
}

// The account's live connections, newest first. Null when they could not be read.
export async function connections(client: Client): Promise<Connection[] | null> {
  const { data, error } = await client.from('capture_tokens').select('id, label, pads, last_used_at, created_at')
    .eq('scope', 'connect').is('revoked_at', null).order('created_at', { ascending: false })
  if (error || !Array.isArray(data)) return null
  return data.map((r) => ({ id: String(r.id), label: String(r.label ?? ''), pads: Array.isArray(r.pads) ? r.pads.map(String) : null, last_used_at: r.last_used_at ?? null }))
}

// A new connection's token, or null when the server said no. `pads` null is every pad.
export async function connect(client: Client, label: string, pads: string[] | null): Promise<string | null> {
  const { data, error } = await client.rpc('create_connect_token', { label: label.trim().slice(0, 64), pads })
  return error || typeof data !== 'string' || !/^hp_[0-9a-f]{64}$/.test(data) ? null : data
}

export async function disconnect(client: Client, id: string): Promise<boolean> {
  const { data, error } = await client.rpc('revoke_capture_token', { token_id: id })
  return !error && data === true
}

// Where the connector is: the one place that knows, for the day it moves to the site's own name.
export const connectorUrl = (supabaseUrl: string) => `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/mcp`
// The address with the token in it, for an app that takes an address and nothing else.
export const connectorLink = (supabaseUrl: string, token: string) => `${connectorUrl(supabaseUrl)}/${token}`
// Where the API is (supabase/functions/api): the same token, for a site or a script.
export const apiUrl = (supabaseUrl: string) => `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/api`
export const claudeCodeLine = (supabaseUrl: string, token: string) =>
  `claude mcp add --transport http hissypad ${connectorUrl(supabaseUrl)} --header "Authorization: Bearer ${token}"`

// What a connection reads, in words: "every pad", or the names of its pads.
export function readsWords(pads: string[] | null, names: ReadonlyMap<string, string>): string {
  if (!pads) return 'every pad'
  const known = pads.map((id) => (id === INBOX_ID ? 'Inbox' : names.get(id))).filter((n): n is string => !!n)
  const gone = pads.length - known.length
  if (known.length === 0) return 'pads that are gone'
  return known.join(', ') + (gone ? ` and ${gone} that ${gone === 1 ? 'is' : 'are'} gone` : '')
}

export function usedWords(last: string | null, now = new Date()): string {
  if (!last) return 'not used yet'
  const days = Math.floor((now.getTime() - new Date(last).getTime()) / 86_400_000)
  return days <= 0 ? 'used today' : days === 1 ? 'used yesterday' : `used ${days} days ago`
}
