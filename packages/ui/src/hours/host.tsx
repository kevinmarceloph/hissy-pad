import { createContext, useContext, type ReactNode } from 'react';

// What the host app hands the Hours screens for the top of the screen. The phone has no top
// bar (its modes are a bottom nav), so each screen's first row starts with the app's name
// and has the screen's own control at the right; Hours' screens draw that row themselves,
// with the name the host gave them. With a brand, Hours also leaves out its own menu: the
// host has the settings in its menu screen. The web hands nothing
// and gets the headers as they were.
export const BrandContext = createContext<ReactNode>(null);
export const useBrand = (): ReactNode => useContext(BrandContext);

// The floating + of Today and Later as something to drag (Kevin, 2026-12-11): the lines
// under it are the host's own editor, and so is the drag that carries the + to where the
// new line should go. A host that has one hands the button's extra props (the web: a
// pointer handler) and says whether the press that just ended was a drag, which is no tap.
// With none, the + only takes a tap.
export interface AddDragHost {
  props: object;
  dragged(): boolean;
}
export const AddDragContext = createContext<AddDragHost | null>(null);
export const useAddDrag = (): AddDragHost | null => useContext(AddDragContext);
