// Paid sync, the apps' side (PLAN.md, "Paid sync"): what the account's sync stands on, as
// the server says it (sync_status(), the subscriptions migration), the checkout's order
// for Paddle and the way to Paddle's customer portal (supabase/functions/paddle). The app
// keeps nothing of this: the server has it all, and Paddle's webhook is what writes it.
// Nothing is bought in the phone's app: an account paid for on the web is signed in to.
import type { SupabaseClient } from '@supabase/supabase-js'
import { create } from 'zustand'
import { SITE } from '@hissypad/core'

// The site as a reader would type it.
const SITE_NAME = SITE.replace(/^https?:\/\//, '')

// The price, as the lander and the terms say it. Paddle charges what its own price says
// (the price id); this is only the word for it.
export const SYNC_PRICE = '$6.99 a month'
// The plan over it (Kevin, 2026-12-29): sync and the chat with Claude (chat.ts). The terms
// say it too.
export const CHAT_PRICE = '$19.99 a month'
// Each plan can be paid for by the year (Kevin, 2027-01-01): Paddle has a yearly price beside
// each monthly one. The lander and the terms say these too.
export const SYNC_YEAR_PRICE = '$69.99 a year'
export const CHAT_YEAR_PRICE = '$199.99 a year'

// 'free' is "billing has not opened": sync costs nothing and nobody is on a trial's clock.
export type SyncState = 'free' | 'trial' | 'active' | 'lapsed'
export interface SyncStatus {
  state: SyncState
  until: string | null // the trial's end, or the end of the period paid for
  ends: string | null // when a cancellation that was asked for takes effect
  late: boolean // a payment failed and Paddle is trying the card again
  chat?: boolean // the plan has the chat with Claude (chat.ts); a server from before it says nothing, which is a no
  source?: SyncSource // who was paid, for a subscription; a server from before the stores says nothing, which is Paddle
}

// Who a subscription was bought from: Paddle on the web, or a store in a phone's app
// through RevenueCat (supabase/functions/revenuecat). A store's is managed and cancelled
// in the store, by the buyer alone: nothing of ours can.
export type SyncSource = 'paddle' | 'app_store' | 'play_store' | 'test_store'
const SOURCES: readonly SyncSource[] = ['paddle', 'app_store', 'play_store', 'test_store']
// The store a subscription is in, null for Paddle's and for an account with none.
export const storeOf = (status: SyncStatus | null): Exclude<SyncSource, 'paddle'> | null =>
  status?.state === 'active' && status.source !== undefined && status.source !== 'paddle' ? status.source : null
export const storeName = (source: SyncSource) => (source === 'app_store' ? 'the App Store' : source === 'play_store' ? 'Google Play' : source === 'test_store' ? 'the test store' : 'Paddle')
// Where the buyer manages a store's subscription.
export const storeManage = (source: SyncSource) =>
  source === 'app_store' ? "your Apple account's subscriptions" : source === 'play_store' ? "Google Play's subscriptions" : 'the test store'

const STATES: readonly SyncState[] = ['free', 'trial', 'active', 'lapsed']
const day = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)

export function readSyncStatus(data: unknown): SyncStatus | null {
  if (data === null || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  const state = STATES.find((s) => s === d.state)
  const source = SOURCES.find((s) => s === d.source)
  return state ? { state, until: day(d.until), ends: day(d.ends), late: d.late === true, chat: d.chat === true, ...(source ? { source } : {}) } : null
}

type Client = Pick<SupabaseClient, 'rpc'>

// Null when it could not be read (offline, signed out, a server from before the table).
export async function syncStatus(client: Client): Promise<SyncStatus | null> {
  const { data, error } = await client.rpc('sync_status')
  return error ? null : readSyncStatus(data)
}

// What this device last heard of the account's plan. Null until it is read, and after a
// sign-out. A lapsed account's devices still read the account and send nothing (the server
// refuses its writes: can_sync(), the sync_needs_a_plan migration): the engines ask
// syncPaused() before every push, and the changes wait on the device.
export const useSyncPlan = create<{ status: SyncStatus | null }>(() => ({ status: null }))
export const syncPaused = () => useSyncPlan.getState().status?.state === 'lapsed'
export const useSyncPaused = () => useSyncPlan((s) => s.status?.state === 'lapsed')
// Whether the account's plan has the chat with Claude, as the server last said.
export const useChatPlan = () => useSyncPlan((s) => s.status?.chat === true)
// The plan as it was just read (the dialog reads it itself). Answers whether sync was
// paused and no longer is, which is when the waiting changes are to be sent.
export function setSyncPlan(status: SyncStatus | null): boolean {
  const was = syncPaused()
  useSyncPlan.setState({ status })
  return was && !syncPaused()
}

const onDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
const daysLeft = (iso: string, now: number) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000))

// What Settings says under Sync. The phone's and the Mac's builds say it with no price
// (`priced` false): nothing is sold in them, and a price in a store build is not ours to
// add in passing (CLAUDE.md, "Paid sync").
export function syncSaid(status: SyncStatus | null, now = Date.now(), priced = true): string {
  const then = priced ? `, then ${SYNC_PRICE}` : ''
  // A plan with the chat says so, once billing has opened (before that every account has it).
  const withChat = status?.state === 'active' && status.chat === true
  // No price for a subscription: it is paid by the month or by the year, and the server
  // does not say which. Paddle's portal (Manage) does.
  const at = withChat ? ' with Claude' : ''
  if (!status) return 'Could not read your subscription. Are you online?'
  if (status.state === 'free') return 'Sync is free for now. You will be asked before anything is charged.'
  if (status.state === 'trial') {
    if (!status.until) return `Sync is free for your first 30 days${then}.`
    const n = daysLeft(status.until, now)
    return `Sync is free until ${onDay(status.until)} (${n} ${n === 1 ? 'day' : 'days'} left)${then}.`
  }
  if (status.state === 'active') {
    const store = storeOf(status)
    if (store) {
      const where = `It was bought in ${storeName(store)}: manage it in ${storeManage(store)}.`
      if (status.late) return `Your last payment did not go through. ${storeName(store)[0]!.toUpperCase()}${storeName(store).slice(1)} will try again; update how you pay in ${storeManage(store)}.`
      if (status.ends) return `Subscribed. Cancelled: sync stops on ${onDay(status.ends)}. ${where}`
      return `Subscribed${at}.${status.until ? ` Renews on ${onDay(status.until)}.` : ''} ${where}`
    }
    if (status.late) return 'Your last payment did not go through. Paddle will try again; update your card under Manage.'
    if (status.ends) return `Subscribed. Cancelled: sync stops on ${onDay(status.ends)}.`
    return status.until ? `Subscribed${at}. Renews on ${onDay(status.until)}.` : `Subscribed${at}.`
  }
  return priced
    ? `Your free days are over. Subscribe to keep syncing, ${SYNC_PRICE}. Your lines stay on this device either way.`
    : `Your free days are over, and this device has stopped sending its changes. Sync is subscribed to on ${SITE_NAME}. Your lines stay on this device either way.`
}

// The phone's menu has a Sync row only for an account whose plan has something to say:
// not before it is read, and not while billing has not opened.
export const syncRowShown = (status: SyncStatus | null) => status !== null && status.state !== 'free'
// That row's one line.
export function syncBrief(status: SyncStatus | null, now = Date.now()): string {
  if (!status || status.state === 'free') return 'Free for now'
  if (status.state === 'trial') {
    if (!status.until) return 'Free for your first 30 days'
    const n = daysLeft(status.until, now)
    return `Free for ${n} more ${n === 1 ? 'day' : 'days'}`
  }
  if (status.state === 'active') return status.late ? 'The last payment did not go through' : status.ends ? `Cancelled: stops on ${onDay(status.ends)}` : status.chat === true ? 'Subscribed with Claude' : 'Subscribed'
  return 'Paused: your free days are over'
}
// The line under Sync in the web's Settings (Kevin, 2027-01-01: it said the price to a
// subscribed account): the account's plan once it has one to say, and until then what
// sync costs. It names no price for a subscription, as syncSaid does not.
export function syncRowSays(status: SyncStatus | null, now = Date.now()): string {
  if (!status || status.state === 'free') return `Every device shows the same pads and hours: ${SYNC_PRICE} after 30 free days`
  if (status.state === 'trial') return `${syncBrief(status, now)}, then ${SYNC_PRICE}`
  return syncBrief(status, now)
}

// Whether the account can be offered the checkout (it has nothing live at Paddle) or the
// portal (it has).
export const canSubscribe = (status: SyncStatus | null) => status !== null && status.state !== 'active'
// A store's subscription has no portal of ours: syncSaid says where it is managed.
export const canManage = (status: SyncStatus | null) => status !== null && status.state === 'active' && storeOf(status) === null
// A subscription to sync alone that is not on its way out can be moved up to the plan with
// the chat, where the build has that price.
export const canUpgrade = (status: SyncStatus | null, keys: PaddleKeys | null) =>
  status !== null && status.state === 'active' && storeOf(status) === null && status.chat !== true && !status.ends && !status.late && keys?.chat !== undefined

// The build's Paddle keys: the client-side token and the price's id, both public. With
// either missing there is no Sync row at all.
// `chat` is the price of the plan with the chat, where the build has one: without it that
// plan is not offered. `year` and `chatYear` are the same two plans paid by the year: each
// is offered only where the build has it, and the second only with the chat's own price.
// A price named twice is left out the second time, so no button buys another's plan.
export interface PaddleKeys { token: string; price: string; chat?: string; year?: string; chatYear?: string }
export function paddleKeys(token: string | undefined | null, price: string | undefined | null, chat?: string | null, year?: string | null, chatYear?: string | null): PaddleKeys | null {
  const t = (token ?? '').trim()
  const p = (price ?? '').trim()
  const id = /^pri_[0-9a-z]+$/
  if (!/^(test|live)_[0-9a-f]+$/.test(t) || !id.test(p)) return null
  const seen = new Set([p])
  const take = (v: string | undefined | null): string | undefined => {
    const s = (v ?? '').trim()
    if (!id.test(s) || seen.has(s)) return undefined
    seen.add(s)
    return s
  }
  const c = take(chat)
  const y = take(year)
  const cy = c ? take(chatYear) : undefined
  return { token: t, price: p, ...(c ? { chat: c } : {}), ...(y ? { year: y } : {}), ...(cy ? { chatYear: cy } : {}) }
}
// Whether the build can sell a plan by the year.
export const sellsYearly = (keys: PaddleKeys | null) => keys?.year !== undefined || keys?.chatYear !== undefined
// A sandbox token (test_…) opens the sandbox's checkout.
export const paddleSandbox = (keys: PaddleKeys) => keys.token.startsWith('test_')

// The order handed to Paddle.Checkout.open. The account's id rides in customData: Paddle
// keeps it on the subscription and sends it back with every event, which is how the
// webhook knows whose row to write (readEvent in the function's shape.ts).
export type Tier = 'sync' | 'chat'
export type Cycle = 'month' | 'year'
// The price of a plan for a cycle. A plan the build cannot sell by the year is sold by the
// month, and one with no chat price is sync's.
export function priceFor(keys: PaddleKeys, tier: Tier = 'sync', cycle: Cycle = 'month'): string {
  const withChat = tier === 'chat' && keys.chat !== undefined
  if (cycle === 'year') {
    const yearly = withChat ? keys.chatYear : keys.year
    if (yearly) return yearly
  }
  return withChat ? keys.chat! : keys.price
}
export function checkoutOrder(keys: PaddleKeys, user: { id: string; email?: string | null }, tier: Tier = 'sync', cycle: Cycle = 'month') {
  return {
    items: [{ priceId: priceFor(keys, tier, cycle), quantity: 1 }],
    customData: { user_id: user.id },
    ...(user.email ? { customer: { email: user.email } } : {}),
    settings: { displayMode: 'overlay' as const, allowLogout: false },
  }
}

// The account's page on Paddle's customer portal, from the function. Null when it has
// none or the function did not answer.
export async function portalLink(client: Pick<SupabaseClient, 'functions'>): Promise<string | null> {
  try {
    const { data, error } = await client.functions.invoke('paddle', { method: 'POST', body: {} })
    const url = error ? null : (data as { url?: unknown } | null)?.url
    return typeof url === 'string' && /^https:\/\/([a-z0-9-]+\.)*paddle\.com\//.test(url) ? url : null
  } catch {
    return null
  }
}

// Move a subscription to sync up to the plan with the chat (the function, with
// { upgrade: true }): Paddle charges the difference for the rest of the period at once. The
// server hears of the new price from Paddle's webhook a moment later, as after a checkout.
export async function upgradeToChat(client: Pick<SupabaseClient, 'functions'>): Promise<boolean> {
  try {
    const { data, error } = await client.functions.invoke('paddle', { method: 'POST', body: { upgrade: true } })
    return !error && (data as { upgraded?: unknown } | null)?.upgraded === true
  } catch {
    return false
  }
}

// Before an account is deleted: its subscription, if it has one that is not cancelled, is
// cancelled at Paddle at once (the function, with { cancel: true }). The account's row is
// what knows the subscription, and it goes with the account, so this comes first.
// 'none': nothing to cancel. 'failed': it could not be read or Paddle did not cancel it,
// and the account must not be deleted, or the card would be charged for nothing.
// 'store': it was bought in a phone's app, and only the buyer can cancel it, in the
// store. The account is deleted all the same (a store asks that an account can always be
// deleted in the app), and the dialog says beforehand that the store goes on charging
// until it is cancelled there (storeKeepsCharging).
export type CancelOutcome = 'none' | 'cancelled' | 'store' | 'failed'
export async function cancelSubscription(client: Pick<SupabaseClient, 'from' | 'functions'>): Promise<CancelOutcome> {
  try {
    const { data: row, error: unread } = await client.from('subscriptions').select('status').maybeSingle()
    if (unread) return 'failed'
    if (!row || (row as { status?: unknown }).status === 'canceled') return 'none'
    const { data, error } = await client.functions.invoke('paddle', { method: 'POST', body: { cancel: true } })
    const said = error ? null : (data as { cancelled?: unknown } | null)?.cancelled
    return said === 'now' || said === 'already' ? 'cancelled' : said === 'none' ? 'none' : said === 'store' ? 'store' : 'failed'
  } catch {
    return 'failed'
  }
}

// What a delete-account dialog says before it deletes an account whose subscription is a
// store's: deleting it does not cancel that one. Null when there is nothing to say.
export function storeKeepsCharging(status: SyncStatus | null): string | null {
  const store = storeOf(status)
  if (!store || status?.ends) return null
  const name = storeName(store)
  return `Your subscription was bought in ${name}, and deleting your account does not cancel it: ${name} goes on charging until you cancel it in ${storeManage(store)}. Cancel it there first.`
}
