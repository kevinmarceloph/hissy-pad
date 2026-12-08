import { useEffect, useState } from 'react'
import { cmdSetLook, usePad } from '@hissypad/state'
import { COLORS, cleanIcon } from '@hissypad/core/hours'
import { CatMark } from '../pad/CatMark'

// A pad's or a sub-pad's own look (the pad is the category, 2026-12-09): one emoji or a short
// code, and a color of the palette, each optional. Its lines are drawn with it wherever pads
// mix (an hour, a day). The color is picked by name, with the mark beside it as it will be
// drawn: nothing rests on the color alone.
export function LookFields({ id, label }: { id: string; label: string }) {
  const icon = usePad((s) => s.all[id]?.icon ?? '')
  const color = usePad((s) => s.all[id]?.color ?? '')
  const [typed, setTyped] = useState(icon)
  useEffect(() => setTyped(icon), [icon])
  const commit = () => {
    const next = cleanIcon(typed)
    setTyped(next)
    if (next !== icon) cmdSetLook(id, { icon: next })
  }
  return (
    <div className="field look">
      <span>{label}</span>
      <div>
        {(icon || color) && <CatMark id={id} />}
        <input value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} placeholder="Icon" aria-label={`Icon, ${label}`} />
        <select value={color} onChange={(e) => cmdSetLook(id, { color: e.target.value || null })} aria-label={`Color, ${label}`}>
          <option value="">No color</option>
          {COLORS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </div>
    </div>
  )
}
