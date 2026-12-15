// Which shapes of data this build can read, and what the server asks of a build (Kevin,
// 2026-12-15: an old build read a month's weekdays as plain dates; PLAN.md, "Old builds
// leave new data alone"). No import, like rank.ts.
//
// DATA_VERSION is raised when what is stored takes a shape a build from before would read
// wrongly (not for a new column it merely does not know: PULL_EPOCH is for that). Every
// request to the server says it (dataHeaders), and data that needs a later version says so
// itself where it can (`v` in a repeat rule): a build leaves alone what is past its number.
// 1: every build before 2026-12-15, which says nothing.
// 2: 2026-12-15. A repeat rule can fall on weekdays of a month's weeks (`weeks`, `days`).
export const DATA_VERSION = 2
// The header is one supabase-js already sends (its own name and version, which the server
// has no use for) and so one every browser is already let send: a header of our own would
// have to be allowed by the server's CORS answer first, and sync would stop where it is not.
export const DATA_HEADER = 'X-Client-Info'
export const dataSaid = (version: number = DATA_VERSION): string => `hissypad-data/${version}`
export const dataHeaders = (): Record<string, string> => ({ [DATA_HEADER]: dataSaid() })

export type FloorPlatform = 'ios' | 'android' | 'mac' | 'web'

// What the server asks of a client (sync_floor(), the client_floor migration): `data` is the
// least DATA_VERSION that may sync, and each platform's entry the least version of the app
// around the bundle (the phone's build, the Mac's shell), which no update can bring.
export interface Floor {
  data: number
  native: Partial<Record<FloorPlatform, string>>
}

// This build, as each app says it once (configureBuild in state): `native` is the version
// of the app around the bundle, null where there is none (a browser, a development build).
export interface ClientBuild {
  platform: FloorPlatform
  native: string | null
}

// Why this build may not go on. 'native': the app itself is too old, and only a new build
// installed by hand ends it. 'data': the bundle is too old, which an update can end.
export type Block = { why: 'native'; needs: string } | { why: 'data' }

const VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/

// Whether dotted version `a` is before `b` ("0.2.0" before "0.10"). Anything that is no
// version is before nothing and after nothing.
export function versionBefore(a: string, b: string): boolean {
  if (!VERSION.test(a) || !VERSION.test(b)) return false
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d < 0
  }
  return false
}

// The server's answer, or null for anything else. A part that is not what it should be is
// left out, never guessed: a floor read wrongly would shut the app.
export function readFloor(data: unknown): Floor | null {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null
  const d = data as Record<string, unknown>
  const n = typeof d.data === 'number' ? d.data : typeof d.data === 'string' && /^\d{1,6}$/.test(d.data) ? Number(d.data) : 1
  const native: Floor['native'] = {}
  for (const p of ['ios', 'android', 'mac'] as const) {
    const v = d[p]
    if (typeof v === 'string' && VERSION.test(v)) native[p] = v
  }
  return { data: Number.isInteger(n) && n >= 1 ? n : 1, native }
}

// The app's version first: with both too old, the update would not help.
export function blockFor(floor: Floor | null, build: ClientBuild, version: number = DATA_VERSION): Block | null {
  if (!floor) return null
  const needs = floor.native[build.platform]
  if (needs && build.native !== null && versionBefore(build.native, needs)) return { why: 'native', needs }
  return floor.data > version ? { why: 'data' } : null
}

// What the screen says, and what its one button says. `updating`: an update is being looked for.
export function blockSaid(block: Block, build: ClientBuild, updating: boolean): { title: string; body: string; action: string } {
  const kept = 'Nothing typed here is lost: what waits on this device is sent once it is up to date.'
  if (block.why === 'native') {
    const where = build.platform === 'ios' ? 'Install the new version on this iPhone' : build.platform === 'android' ? 'Install the new version on this phone' : build.platform === 'mac' ? 'Install the new Mac app from hissypad.com' : 'Reload this page'
    return { title: 'HissyPad needs a new version', body: `This one is too old to read your pad as your other devices write it (version ${block.needs} or later is needed). ${where} to go on. ${kept}`, action: 'Check again' }
  }
  if (updating) return { title: 'Updating HissyPad…', body: `This version is too old to read your pad as your other devices write it. ${kept}`, action: 'Check again' }
  const how = build.platform === 'web' ? 'Reload this page' : build.platform === 'mac' ? 'Quit HissyPad and open it again' : 'Close HissyPad and open it again'
  return { title: 'HissyPad needs an update', body: `This version is too old to read your pad as your other devices write it. ${how} to get the new one. ${kept}`, action: build.platform === 'web' ? 'Reload' : 'Check again' }
}
