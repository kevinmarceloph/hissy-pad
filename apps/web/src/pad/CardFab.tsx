// A card's own round buttons: hour, Later, move. A row in the page, over the card at its
// right and never on it (Kevin, 2026-12-08 for Sort; 2026-12-11 for every card: Sort's, the
// new item's and the current item of an open hour). Not floating, so they stay whatever is
// edited, and Move to… opens under its button. Last, at the right end, Focus: the card's line
// and what is under it, alone on the screen (Kevin, 2026-12-16).
import { dueWords, slotWords, type MoveFace, type PlaceItem } from '@hissypad/state'
import { HoursIcon, LineIcon } from '../app/icons'
import { BarMenu, MoveFaceMark } from './SelectionBar'

export function CardFab({ slot, due, onHour, onBoomerang, places, onMove, onFocus, face }: {
  face?: MoveFace // where the card's line is now: Move to…'s icon and name; left out, the Inbox's icon alone
  slot: string | null | undefined
  due: string | null | undefined
  onHour: () => void
  onBoomerang: () => void
  places: PlaceItem[]
  onMove: (place: PlaceItem) => void
  onFocus?: () => void
}) {
  return (
    <div className="fab card-fab">
      <button type="button" className="round" onClick={onHour} title="Put in an hour" aria-label={slot ? `Hour: ${slotWords(slot)}, change` : 'Put in an hour'}><HoursIcon /></button>
      <button type="button" className="round" onClick={onBoomerang} title="Later: remind me now or on a later day" aria-label={due ? `In Later until ${dueWords(due)}, change` : 'Later: remind me now or on a later day'}><LineIcon icon="boomerang" /></button>
      {places.length > 0 && (
        <BarMenu className="fab-menu" below buttonClass={face ? 'round named' : 'round'} name="Move to…" title="Move to another pad or a sub-pad" menuLabel="Move to pad" items={places.map((p) => ({ key: p.key, label: p.label, category: p.category, className: p.subId ? 'sub' : undefined, run: () => onMove(p) }))}>
          {face ? <MoveFaceMark face={face} /> : <LineIcon icon="move" />}
        </BarMenu>
      )}
      {onFocus && <button type="button" className="round" onClick={onFocus} title="Focus: this line and what is under it, alone on the screen" aria-label="Focus"><LineIcon icon="focus" /></button>}
    </div>
  )
}
