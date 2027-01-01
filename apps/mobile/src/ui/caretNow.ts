// Where the caret is in the line being typed in, for the store (`setCaretReader`): a toolbar's
// new line splits the line there, and a sheet that opens over the lines gives the caret back
// where it was. The row notes it as its input reports it, since nothing can ask a native
// input where its caret is.
import { usePad } from '@hissypad/state'

let last: { id: string; at: number } | null = null

export function noteCaret(id: string, at: number) {
  last = { id, at }
}

export function caretNow(): number | null {
  const id = usePad.getState().editing?.id ?? null
  return last && last.id === id ? last.at : null
}
