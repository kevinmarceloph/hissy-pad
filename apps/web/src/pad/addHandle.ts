// The floating + of Today and Later is drawn by the shared screen (packages/ui), and the
// drag that carries it onto the lines is the pad's own (useDrag, in the embedded Pad under
// it). This is how the one reaches the other: the pad on screen leaves its handle here, and
// the screen's + is given `addDragHost` (panels/Hours.tsx).
export interface AddHandle {
  down(e: { button: number; clientX: number; clientY: number; pointerId: number }): void
  dragged(): boolean
}
let handle: AddHandle | null = null
export function setAddHandle(h: AddHandle): () => void {
  handle = h
  return () => {
    if (handle === h) handle = null
  }
}
export const addDragHost = {
  props: { onPointerDown: (e: { button: number; clientX: number; clientY: number; pointerId: number }) => handle?.down(e) },
  dragged: () => handle?.dragged() ?? false,
}
