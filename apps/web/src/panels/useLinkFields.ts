// A captured line's name and link as two fields of its card (state/linkFields.ts has the
// rules). `text` is the line's text now, null while there is no line; `on` whether this
// card splits at all; `write` puts a new text on the line. null when the line had no link
// at its end as the card opened. The phone's card has the same hook (apps/mobile/src/ui).
import { useEffect, useRef, useState } from 'react'
import { linkFieldsFollow, linkFieldsOf, linkLine, type LinkFields } from '@hissypad/state'

export interface LinkControls extends LinkFields {
  setName(name: string): void
  setUrl(url: string): void
  setInclude(include: boolean): void
}

// `include` is whether the card opens with the link kept: the last captured card's choice
// (state/captureDefaults.ts). Opened without it, the line is written without its link once.
export function useLinkFields(text: string | null, on: boolean, write: (line: string) => void, include = true): LinkControls | null {
  const [fields, setFields] = useState<LinkFields | null>(() => {
    const first = on ? linkFieldsOf(text) : null
    return first ? { ...first, include } : null
  })
  const opened = useRef(false)
  useEffect(() => {
    if (!opened.current) {
      opened.current = true
      if (fields && !fields.include) write(linkLine(fields))
      return
    }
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
