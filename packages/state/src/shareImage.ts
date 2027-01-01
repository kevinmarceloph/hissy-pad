// The toolbar's Share (2026-12-15): the targets as a picture, with HissyPad's name under
// them, handed to the share sheet. What the picture holds is core's (`shareLines`); making
// it and handing it over is each platform's, registered here: the web paints a canvas and
// asks the browser's share sheet (or shows the picture to copy or save where there is
// none), the phone takes a shot of the lines laid out as views.
//
// Since 2027-01-01 (Kevin: "add option to share text or image") the share screen of each
// platform asks which: the picture, or the same lines as an outline of text (`text` on the
// card, what Copy writes). The choice is `useShareKind`, the last one made while the app runs.
import { create } from 'zustand'
import { homeNumbers, shareLines, type ShareLine } from '@hissypad/core'
import { copyPayload } from './commands'
import { targets } from './selection'
import { usePad } from './store'

export interface ShareCard {
  lines: ShareLine[]
  // The same lines as an outline: what is sent as text, and all a platform that cannot make
  // the picture has (a phone's build from before it could).
  text: string
}

// What the share screen is set to send: the picture, as it always was, until text is picked.
export type ShareKind = 'image' | 'text'
export const SHARE_KINDS: readonly { kind: ShareKind; label: string }[] = [
  { kind: 'image', label: 'Image' },
  { kind: 'text', label: 'Text' },
]
export const useShareKind = create<{ kind: ShareKind }>(() => ({ kind: 'image' }))
export function setShareKind(kind: ShareKind) {
  useShareKind.setState({ kind })
}

// Answers with a line to show the user, or nothing.
export type ImageSharer = (card: ShareCard) => Promise<string | void> | string | void
let sharer: ImageSharer | null = null
export function setImageSharer(fn: ImageSharer | null) {
  sharer = fn
}

export function shareCard(ids: readonly string[] = targets()): ShareCard | null {
  const { rows, all, slotId } = usePad.getState()
  const numbers = slotId !== null ? homeNumbers(all) : undefined
  const lines = shareLines(rows, ids, numbers)
  if (lines.length === 0) return null
  return { lines, text: copyPayload(rows, ids, numbers).text }
}

export async function cmdShareImage(ids: readonly string[] = targets()): Promise<string | void> {
  const card = shareCard(ids)
  if (!card) return 'Nothing to share: the lines are blank.'
  if (!sharer) return 'Sharing is not set up here.'
  return sharer(card)
}
