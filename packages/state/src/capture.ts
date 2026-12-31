// Capture from the phone's share sheet (PLAN.md, "Capture"). What another app shared goes
// to the capture function when there is an account and a network, since the server gives a
// bare link its title and keeps a link caught twice as one line; failing that it is added
// to the Inbox here, as typed, like any line made offline.
//
// Android hands the share to the app, which calls cmdCapture. On an iPhone the share
// extension (apps/mobile/targets/share) sends it itself, with a capture token the app
// gets it: shareTokenDue is the decision of when to get one, kept here so it can be tested.
import { isLive, URL_RE } from '@hissypad/core'
import { usePad } from './store'
import { requestSync, takeCaptured } from './sync'
import { cmdAddToPad, WIDGET_INBOX } from './widget'
import { loadCaptureDefaults as loadDefaults } from './captureDefaults'

export interface Shared {
  text: string   // words: a thought, a page's title, or text with a link in it
  url?: string
  note?: string  // what was selected: a line under the captured one
}

export type CaptureOutcome = 'added' | 'duplicate' | 'local' | 'nothing'
// How it went, and the line's id ('' when nothing was added): the row is here already when
// it was added here or the server handed it back (takeCaptured), else on its way by sync
// (whenLineHere).
export interface Captured { outcome: CaptureOutcome; id: string }

// What a share sheet handed over, as expo-sharing gives it: texts and links. Files and
// pictures are not lines.
export function sharedFrom(payloads: readonly { value: string; shareType: string }[]): Shared | null {
  const texts = payloads.filter((p) => p.shareType === 'text').map((p) => p.value.trim()).filter(Boolean)
  const url = payloads.find((p) => p.shareType === 'url' && /^https?:\/\//i.test(p.value.trim()))?.value.trim()
  const text = texts.join('\n')
  if (!text && !url) return null
  return url ? { text, url } : { text }
}

// The line as it is added here when the server cannot be asked: the words, then the link.
export function sharedLine(s: Shared): string {
  const text = s.text.trim()
  const url = s.url?.trim() ?? ''
  if (!url || text.includes(url)) return text
  return text ? `${text} ${url}` : url
}

export interface CaptureServer {
  url: string | undefined           // the Supabase project; undefined on a local-only build
  fetch?: typeof fetch
  timeoutMs?: number
}

// Send it to the capture function as the signed-in account; if that cannot be done (no
// account, no network, a refusal), add it to the top of the Inbox here.
export async function cmdCapture(shared: Shared, server: CaptureServer): Promise<Captured> {
  const line = sharedLine(shared)
  if (!line) return { outcome: 'nothing', id: '' }
  const token = usePad.getState().session?.access_token
  if (server.url && token) {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), server.timeoutMs ?? 8000)
    try {
      const body: Record<string, string> = {}
      if (shared.text.trim()) body.text = shared.text.trim()
      if (shared.url) body.url = shared.url
      if (shared.note) body.note = shared.note
      const res = await (server.fetch ?? fetch)(`${server.url}/functions/v1/capture`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: abort.signal,
      })
      if (res.ok) {
        const answer = (await res.json().catch(() => null)) as { id?: unknown; duplicate?: boolean; rows?: unknown } | null
        // The line is on the server: it is put here as the server has it, and where that
        // cannot be (a server from before, a device still reading its account) it is fetched.
        if (!(await takeCaptured(answer?.rows))) requestSync()
        return { outcome: answer?.duplicate ? 'duplicate' : 'added', id: typeof answer?.id === 'string' ? answer.id : '' }
      }
    } catch {
      // no network, or out of time: it is added here
    } finally {
      clearTimeout(timer)
    }
  }
  return { outcome: 'local', id: cmdAddToPad(WIDGET_INBOX, line) }
}

// Wait for a captured line to be in this device's table: at once when it was added here,
// after a sync when the server took it. False when it has not come in `ms`. The card that
// edits a captured line opens on this (the line is saved first, then it can be edited).
export function whenLineHere(id: string, ms = 12_000): Promise<boolean> {
  const here = () => isLive(usePad.getState().all[id])
  if (!id) return Promise.resolve(false)
  // What the last card was set to is read before this one can open (captureDefaults.ts).
  const ready = loadDefaults()
  if (here()) return ready.then(() => true)
  return new Promise((done) => {
    const end = (ok: boolean) => {
      clearTimeout(timer)
      clearInterval(ask)
      off()
      void ready.then(() => done(ok))
    }
    const off = usePad.subscribe(() => { if (here()) end(true) })
    const timer = setTimeout(() => end(false), ms)
    // The first sync may have started before the server had the line: ask again.
    const ask = setInterval(requestSync, 2000)
    requestSync()
  })
}

// hissypad://card?id=… (the iPhone's share extension, after Edit) or ?card=… on the web
// (the capture page): the id of the line whose card is asked for, or null.
export function cardIdFrom(url: string): string | null {
  const m = /[?&#](?:id|card)=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[&#]|$)/i.exec(url)
  return m ? m[1]!.toLowerCase() : null
}

export function captureSaid(outcome: CaptureOutcome): string {
  return outcome === 'duplicate' ? 'Already in your pad' : outcome === 'nothing' ? 'Nothing to add' : 'Added to Inbox'
}

// The capture token the iPhone's share extension sends with, as the app leaves it in the
// shared storage: {url, token, user}. 'mint' when the signed-in account has none there,
// 'clear' when what is there is another account's or nobody is signed in, 'keep' otherwise.
export function shareTokenDue(stored: string | null, userId: string | null): 'mint' | 'clear' | 'keep' {
  let user: unknown = null
  if (stored) {
    try {
      const got = JSON.parse(stored) as { user?: unknown; token?: unknown; url?: unknown } | null
      if (got && typeof got.token === 'string' && got.token && typeof got.url === 'string') user = got.user
    } catch {
      user = null
    }
  }
  if (!userId) return stored ? 'clear' : 'keep'
  return user === userId ? 'keep' : 'mint'
}

// A captured line on its card, as two fields: its name and its link (Kevin, 2026-12-01).
// The line itself stays one line, the name then the link, as a capture makes it. A line is
// split only when it ends in a link (or is one): a link in the middle of a sentence is part
// of the words. null for a line with no such link.
export function splitLink(text: string): { name: string; url: string } | null {
  const line = text.trim()
  let last: RegExpMatchArray | null = null
  for (const m of line.matchAll(URL_RE)) last = m
  if (!last || last.index! + last[0].length !== line.length) return null
  // The link has to stand apart from the words before it.
  if (last.index! > 0 && !/\s/.test(line[last.index! - 1]!)) return null
  return { name: line.slice(0, last.index!).trim(), url: last[0] }
}

// The two fields as one line again. With `include` false, or no link typed, the line is the
// name alone; with no name it is the link alone.
export function joinLink(name: string, url: string, include = true): string {
  const words = name.replace(/\s*\n\s*/g, ' ')
  const link = include ? url.trim().replace(/\s+/g, '') : ''
  if (!link) return words
  return words.trim() ? `${words.trim()} ${link}` : link
}
