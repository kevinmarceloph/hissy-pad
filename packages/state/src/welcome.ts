// The first run: the welcome sample's way out, and the one nudge to sign in.
//
// The sample itself is in sample.ts and is seeded by the store (`loadPad`). Here: whether
// any of it is left on this device, the command that takes the untouched lines away, and a
// nudge, shown once per device, for someone who has typed real lines and is not signed in.
import { create } from 'zustand'
import { insertAt, isBlank, remove, type Rows } from '@hissypad/core'
import { applyAll, forgetSeed, getLocalStore, seedRows, usePad } from './store'
import { sampleAsMade, untouchedSeed } from './sample'
import { log } from './log'

// The intro card a first run starts with (Kevin, 2026-12-16: "Intro card, then the pad"): the
// pitch in three lines and one button, over the welcome. Each app draws it its own way (the
// web a dialog, the phone a sheet) while `isFirstRun()` holds and until Start is pressed; the
// web leaves it out on a device that came through the lander, which says the same.
export const INTRO = {
  title: 'Welcome to HissyPad',
  says: 'One place for everything on your mind, and a way to get through it.',
  points: [
    ['Pads hold it', 'Put anything in the Inbox. Move a line to a pad when it has a home.'],
    ['Today and Sort decide', 'Give a line a day or an hour, or let Sort deal your lines to you one at a time.'],
    ['Hours do it', 'Each hour of the day shows the lines you gave it, one at a time.'],
  ],
  foot: 'No account needed. Your lines stay on this device until you sign in.',
  start: 'Start',
} as const

// How many sample lines nobody has touched are still here. Read it with the rows, so it
// follows them: usePad((s) => welcomeLeft(s.all)).
export function welcomeLeft(all: Rows = usePad.getState().all): number {
  const seed = seedRows()
  return seed ? untouchedSeed(all, seed).length : 0
}

// Settings > Clear the welcome: the sample's untouched lines are deleted (they are listed
// under Deleted, and one undo brings them back; a line the person edited stays, with
// whatever holds it. The device then forgets which rows were the sample.
export function cmdClearWelcome(): number {
  const seed = seedRows()
  if (!seed) return 0
  const ids = untouchedSeed(usePad.getState().all, seed)
  if (ids.length) {
    applyAll((r, ctx) => {
      const out = remove(r, ctx, ids, true)
      // An Inbox left with nothing gets its blank first line in the same step, so one undo
      // brings the welcome back as it was.
      const left = Object.values(out).some((x) => x.deletedAt === null && x.parentId === null && !x.pad)
      return left ? out : insertAt(out, ctx, { parentId: null, afterId: null }, '').rows
    }, { label: 'clearWelcome' })
  }
  void forgetSeed()
  // The rows did not change if nothing was left: say that the sample is gone anyway.
  useWelcome.setState((s) => ({ tick: s.tick + 1 }))
  log('seed:cleared', { n: ids.length })
  return ids.length
}

// Lines of the person's own before the nudge shows (Kevin's call; the proposal says ten).
export const NUDGE_AFTER = 10
const NUDGE_KEY = 'nudge.sync'

// `nudge`: null until this device's answer is read, then whether the nudge may still show.
// `tick` moves when the sample is forgotten with no row changed.
export const useWelcome = create<{ nudge: boolean | null; tick: number }>(() => ({ nudge: null, tick: 0 }))

// Lines the person typed: live, with words, no pad row, and no line of the sample as made.
export function ownLines(all: Rows = usePad.getState().all): number {
  const seed = seedRows() ?? {}
  let n = 0
  for (const r of Object.values(all)) {
    if (r.deletedAt !== null || r.pad || isBlank(r) || sampleAsMade(r, seed)) continue
    n++
  }
  return n
}

// Whether to show "saved on this device only, sign in": not signed in, never answered on
// this device, and enough lines typed to be worth keeping. Whether the build has a server
// to sign in to is the app's to check.
export function syncNudgeDue(s: { all: Rows; session: unknown; load: string } = usePad.getState(), w = useWelcome.getState()): boolean {
  return s.load === 'ready' && w.nudge === true && !s.session && ownLines(s.all) >= NUDGE_AFTER
}

// "Not now", or the way to the sign-in taken: either is this device's last word.
export function cmdDismissSyncNudge() {
  useWelcome.setState({ nudge: false })
  void getLocalStore().setMeta(NUDGE_KEY, 'off').catch(() => {})
}

// Read this device's answer once the pad is loaded (and again for another store: a test's,
// or the one an account's deletion leaves).
export async function loadWelcome(): Promise<void> {
  const raw = await getLocalStore().getMeta(NUDGE_KEY).catch(() => null)
  useWelcome.setState({ nudge: raw !== 'off' })
}
let was = usePad.getState().load
usePad.subscribe((s) => {
  if (s.load === was) return
  was = s.load
  if (s.load === 'ready') void loadWelcome()
  else useWelcome.setState({ nudge: null })
})
