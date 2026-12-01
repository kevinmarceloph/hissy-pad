// The card of a captured line shows its name and its link as two fields (Kevin,
// 2026-12-01), with a box to leave the link out. The line stays one line: every change to
// a field writes the two together again (joinLink in capture.ts). The rules are here; each
// app's card keeps the fields in its own state (useLinkFields beside its Create card),
// since this package has no React.
import { joinLink, splitLink } from './capture'

export interface LinkFields { name: string; url: string; include: boolean }

// The fields a card opens with: null when the line has no link at its end, and the card
// then has its one field.
export function linkFieldsOf(text: string | null): LinkFields | null {
  const first = text !== null ? splitLink(text) : null
  return first ? { ...first, include: true } : null
}

// The line the fields make.
export const linkLine = (f: LinkFields) => joinLink(f.name, f.url, f.include)

// The line changed from outside the fields (an undo): what they should say now, or the
// same object when they already say it. A link left out stays in its field, so the box can
// bring it back.
export function linkFieldsFollow(fields: LinkFields, text: string): LinkFields {
  if (text === linkLine(fields)) return fields
  const now = splitLink(text)
  return now ? { ...now, include: true } : { name: text, url: fields.url, include: false }
}
