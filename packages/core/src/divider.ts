// The section divider, retired (Kevin, 2026-12-25). From 2026-11-27 a line could be one
// (`divider` on the row): a rule across the pad, its words centered and gray, with nothing
// under it and never done. No build makes one any more and no screen draws one. A row that
// still says it is one becomes an ordinary bullet whose words start with "--- ", so what it
// said and where it stood are kept, and it reads as the rule it was.
import { unread } from './repeat'
import type { NodeRow, OpCtx, Rows } from './types'

// What a divider's words become: "--- Words", or "---" alone for a rule that said nothing.
export function retiredText(text: string): string {
  return text.trim() === '' ? '---' : `--- ${text}`
}

// Every row that is still a divider, wherever it is (in a pad, archived, deleted), made a
// plain bullet and stamped, so the change is synced and the server's row says the same. Run
// with the other settles after a load and after every sync merge (a build from before can
// still make one), never on part of a pull. A row this build cannot read is left alone.
// Returns `all` itself when there was none.
export function retireDividers(all: Rows, ctx: OpCtx): Rows {
  let out: Record<string, NodeRow> | null = null
  for (const id in all) {
    const r = all[id]!
    if (!r.divider || unread(r)) continue
    out ??= { ...all }
    out[id] = { ...r, divider: false, text: retiredText(r.text), updatedAt: ctx.now() }
  }
  return out ?? all
}
