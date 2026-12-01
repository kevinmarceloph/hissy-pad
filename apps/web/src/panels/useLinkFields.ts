// A captured line's name and link as two fields of its card (state/linkFields.ts has the
// rules). `text` is the line's text now, null while there is no line; `on` whether this
// card splits at all; `write` puts a new text on the line. null when the line had no link
// at its end as the card opened. The phone's card has the same hook (apps/mobile/src/ui).
import { useEffect, useState } from 'react'
import { linkFieldsFollow, linkFieldsOf, linkLine, type LinkFields } from '@hissypad/state'

export interface LinkControls extends LinkFields {
  setName(name: string): void
  setUrl(url: string): void
  setInclude(include: boolean): void
}

export function useLinkFields(text: string | null, on: boolean, write: (line: string) => void): LinkControls | null {
  const [fields, setFields] = useState<LinkFields | null>(() => (on ? linkFieldsOf(text) : null))
  useEffect(() => {
    if (fields && text !== null) setFields(linkFieldsFollow(fields, text))
  }, [text])
  if (!fields) return null
  const set = (next: LinkFields) => {
    setFields(next)
    write(linkLine(next))
  }
  return {
    ...fields,
    setName: (name) => set({ ...fields, name }),
    setUrl: (url) => set({ ...fields, url }),
    setInclude: (include) => set({ ...fields, include }),
  }
}
