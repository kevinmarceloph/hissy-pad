// The toolbar's Share (2026-12-15): the targets as a picture, with HissyPad's name under
// them, handed to the share sheet. What the picture holds is core's (`shareLines`); making
// it and handing it over is each platform's, registered here: the web paints a canvas and
// asks the browser's share sheet (or shows the picture to copy or save where there is
// none), the phone takes a shot of the lines laid out as views.
import { homeNumbers, shareLines, type ShareLine } from '@hissypad/core'
import { copyPayload } from './commands'
import { targets } from './selection'
import { usePad } from './store'

export interface ShareCard {
  lines: ShareLine[]
  // The same lines as an outline, for a platform that cannot make the picture (a phone's
  // build from before it could).
  text: string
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
