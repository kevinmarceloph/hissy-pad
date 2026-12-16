// Crash reports: what may leave a device, or a function, when something breaks. A report
// says where the code broke (the kind of error, the stack, the build, the browser or the
// phone's model) and nothing of what was typed: no line's words, no pad's name, no email,
// no account id, no address beyond the screen's name. Every reporter (the web's, the
// phone's, the functions') hands its event to `scrubEvent` before it is sent, so the rule
// is in one place and `report.test.ts` holds it.
//
// This file has no import and no DOM: the Supabase functions import it by path, like rank.ts.

export interface ReportFrame {
  filename?: string
  abs_path?: string
  vars?: unknown
  [key: string]: unknown
}

export interface ReportException {
  type?: string
  value?: string
  stacktrace?: { frames?: ReportFrame[]; [key: string]: unknown }
  [key: string]: unknown
}

// The shape of a Sentry event, as much of it as is read here. Structural, so core needs no SDK.
export interface ReportEvent {
  message?: string | { message?: string; formatted?: string; params?: unknown }
  logentry?: { message?: string; formatted?: string; params?: unknown }
  exception?: { values?: ReportException[] }
  request?: { url?: string; headers?: Record<string, string>; [key: string]: unknown }
  user?: unknown
  breadcrumbs?: unknown
  extra?: unknown
  contexts?: Record<string, Record<string, unknown> | undefined>
  transaction?: string
  server_name?: string
  [key: string]: unknown
}

const MESSAGE_MAX = 300

// An error's words with whatever might be the user's taken out. Errors quote what they
// choked on (`Unexpected token 'b', "buy milk" is not valid JSON`; Postgres's "Failing row
// contains (...)"), so everything in quotes goes, and a failing row, an email and a link's
// query with it. The kind of error and the stack say where it broke.
export function scrubMessage(text: string): string {
  let out = text
    .replace(/(failing row contains|key \(|detail:)[\s\S]*$/i, '$1 …')
    .replace(/"(?:[^"\\]|\\.)*"/g, '"…"')
    .replace(/`[^`]*`/g, '`…`')
    .replace(/“[^”]*”/g, '“…”')
    // A single quote is also an apostrophe: only a pair that starts after a space or an
    // opening bracket and ends before one is a quotation.
    .replace(/(^|[\s(\[{:=,])'[^'\n]*'(?=$|[\s)\]}.,:;!?])/g, "$1'…'")
    .replace(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi, '…@…')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1')
  if (out.length > MESSAGE_MAX) out = out.slice(0, MESSAGE_MAX) + '…'
  return out
}

// An address with only its page and the screen's name: `#line/<id>` is `#line`, a query is
// gone (a sign-in's tokens and a capture's line are in those).
export function scrubUrl(url: string): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)?([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/i.exec(url)
  if (!m) return ''
  const word = /^[a-z-]+/.exec(m[3] ?? '')?.[0] ?? ''
  // A fragment that is not a screen's name (access_token=...) is left out whole.
  const screen = word && /^[a-z-]+(\/|$)/.test(m[3] ?? '') ? '#' + word : ''
  return (m[1] ?? '') + (m[2] ?? '') + screen
}

// What a report may say about the machine. A device's name is its owner's ("Kevin's iPhone").
const CONTEXTS = ['os', 'browser', 'device', 'app', 'runtime', 'react_native_context', 'expo_updates', 'ota_updates'] as const
const DEVICE_KEYS = ['family', 'model', 'model_id', 'arch', 'manufacturer', 'brand', 'simulator', 'memory_size', 'free_memory', 'low_memory', 'orientation', 'screen_width_pixels', 'screen_height_pixels', 'screen_density', 'processor_count'] as const

export interface ScrubOptions {
  // The Mac app serves the site's build from app://hissypad/: its frames are said as the
  // site's, where the source maps are.
  site?: string
}

const MAC_ROOT = 'app://hissypad/'

function scrubFrame(f: ReportFrame, site: string | undefined): ReportFrame {
  const { vars: _vars, ...rest } = f
  const out: ReportFrame = rest
  for (const k of ['filename', 'abs_path'] as const) {
    const v = out[k]
    if (typeof v !== 'string') continue
    out[k] = site && v.startsWith(MAC_ROOT) ? site.replace(/\/$/, '') + '/' + v.slice(MAC_ROOT.length) : v.replace(/[?#].*$/, '')
  }
  return out
}

// The event that may be sent. Whatever is not known to be safe is left out, so a field an
// SDK starts to fill later does not go by default.
export function scrubEvent<E extends ReportEvent>(event: E, opts: ScrubOptions = {}): E {
  const out: ReportEvent = { ...event }
  delete out.user
  delete out.breadcrumbs
  delete out.extra
  delete out.server_name
  delete out.transaction
  delete out.logentry

  if (typeof out.message === 'string') out.message = scrubMessage(out.message)
  else if (out.message) out.message = scrubMessage(out.message.formatted ?? out.message.message ?? '')

  if (out.exception?.values) {
    out.exception = {
      values: out.exception.values.map((x) => ({
        ...x,
        ...(typeof x.value === 'string' ? { value: scrubMessage(x.value) } : {}),
        ...(x.stacktrace ? { stacktrace: { ...x.stacktrace, frames: (x.stacktrace.frames ?? []).map((f) => scrubFrame(f, opts.site)) } } : {}),
      })),
    }
  }

  if (out.request) {
    const agent = out.request.headers?.['User-Agent']
    out.request = {
      ...(typeof out.request.url === 'string' ? { url: scrubUrl(out.request.url) } : {}),
      ...(agent ? { headers: { 'User-Agent': agent } } : {}),
    }
  }

  if (out.contexts) {
    const kept: Record<string, Record<string, unknown>> = {}
    for (const name of CONTEXTS) {
      const c = out.contexts[name]
      if (!c) continue
      if (name !== 'device') { kept[name] = c; continue }
      const device: Record<string, unknown> = {}
      for (const k of DEVICE_KEYS) if (c[k] !== undefined) device[k] = c[k]
      kept[name] = device
    }
    out.contexts = kept
  }
  return out as E
}

// What is not worth a report: the network being away (the app is offline-first, so that is
// an ordinary day), a request given up on, and a browser's own layout chatter.
const NOISE = [
  /failed to fetch/i,
  /load failed/i,
  /networkerror/i,
  /network request failed/i,
  /the internet connection appears to be offline/i,
  /the network connection was lost/i,
  /aborterror|the operation was aborted|signal is aborted/i,
  /resizeobserver loop/i,
  /^script error\.?$/i,
]

export function isNoise(type: string | undefined, message: string | undefined): boolean {
  const text = `${type ?? ''}: ${message ?? ''}`
  return NOISE.some((re) => re.test(text))
}

// Whether an event is noise by its first exception, or by its message when it has none.
export function eventIsNoise(event: ReportEvent): boolean {
  const first = event.exception?.values?.[0]
  if (first) return isNoise(first.type, first.value)
  const m = event.message
  return isNoise(undefined, typeof m === 'string' ? m : m?.formatted ?? m?.message)
}
