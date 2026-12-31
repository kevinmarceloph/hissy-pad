// A row that is listed (Kevin, 2026-12-31: the pads become one tree, and what makes a row a
// pad is that it is shown in the lists of pads and is a place lines can be moved to, whatever
// its depth and its type). `listed` on the row is that designation: true or false once it was
// said for the row, null while it was not, which is every row from before and every row a
// build from before writes. A row with nothing said is listed when it is what was always
// listed: a pad's row, or a sub-pad (a header at the top level of the Inbox or of a pad). So
// nothing has to be filled in, and no row is stamped for the column's sake: a device that
// stamped every pad's row as it learned the column would write its copy over whatever
// another device changed on that row meanwhile.
//
// Since step 2 (2026-12-31) a line is listed where it is by saying true (pads.ts: isSubPad,
// setListed), and a header made since says false, so the type alone lists nothing.
import { isLegacyPad, isPadNode, isSubPad } from './pads'
import type { NodeRow, Rows } from './types'

// Whether a live row is listed. The pad rows of before (Today, Later) are in no list.
export function isListed(all: Rows, r: NodeRow | undefined): boolean {
  if (!r || r.deletedAt !== null) return false
  // (isLegacyPad and isPadNode are type guards: asked in an if, they would narrow `r` away.)
  const legacy: boolean = isLegacyPad(r)
  const pad: boolean = isPadNode(r)
  // A pad's own row is listed whatever it says: a build from before makes one without a word
  // of the column, and the lists of pads are those rows.
  return !legacy && (pad || isSubPad(all, r))
}
