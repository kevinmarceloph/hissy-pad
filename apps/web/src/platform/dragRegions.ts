// The Mac app's window has no title bar of its own: the page draws under it, and a web view
// never moves its window. So the page tells the shell where a title bar would be (the strip
// under the window's buttons, the top of the sidebar down to its tools, the column's title),
// with holes for whatever is pressed there, and a press in one moves the window
// (PageView in apps/mac/Sources/HissyPad/main.swift): dragged to a screen's edge it tiles.
import { macAsk } from './os'

type Rect = [number, number, number, number]
export type Regions = { areas: Rect[]; holes: Rect[] }

// The window's own strip: its buttons sit in it and nothing on the page is pressed there.
export const TITLE_STRIP = 28
// The same in a window that is only the new item's card, which starts lower (styles.css).
export const CARD_STRIP = 40

const PRESSED = 'button, a, input, select, textarea, label, [role="button"], [contenteditable="true"], .more-menu, .side-grip'

const box = (r: DOMRect): Rect => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]

export function dragRegions(doc: Document = document): Regions {
  const width = doc.documentElement.clientWidth
  // A dialog is up: everything under it is out of reach, so nothing moves the window. But a
  // window that is the new item's card and nothing else (`.is-card`) always has one up, and
  // keeps its top free: the strip there still moves it.
  if (doc.querySelector('dialog[open]')) return { areas: doc.querySelector('.app.is-card') ? [[0, 0, width, CARD_STRIP]] : [], holes: [] }
  const areas: Rect[] = [[0, 0, width, TITLE_STRIP]]
  const places: Element[] = []
  const side = doc.querySelector('.top.side')
  if (side) {
    // From the top down to the bottom of its first row: the name and the tools, or the rail's.
    const s = side.getBoundingClientRect()
    const head = side.querySelector('.side-top, .side-rail')
    const bottom = head ? (head.classList.contains('side-rail') ? head.firstElementChild ?? head : head).getBoundingClientRect().bottom : s.top
    if (bottom > s.top) areas.push(box(new DOMRect(s.left, s.top, s.width, bottom - s.top)))
    places.push(side)
  }
  doc.querySelectorAll('.desk-head').forEach((head) => {
    areas.push(box(head.getBoundingClientRect()))
    places.push(head)
  })
  const holes: Rect[] = []
  const reach = (r: DOMRect) => areas.some(([x, y, w, h]) => r.right > x && r.left < x + w && r.bottom > y && r.top < y + h)
  for (const place of places) {
    place.querySelectorAll(PRESSED).forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && reach(r)) holes.push(box(r))
    })
  }
  // A menu that is open over the page (the tools' More) can reach up into the strip.
  doc.querySelectorAll('.more-menu').forEach((el) => {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && reach(r)) holes.push(box(r))
  })
  return { areas, holes: holes.filter((h, i) => holes.findIndex((o) => o.join() === h.join()) === i) }
}

// Keeps the shell's regions current: on a resize, a scroll, or any change to the page,
// measured once a frame at most and sent only when they moved.
export function bindDragRegions(): () => void {
  let frame = 0
  let sent = ''
  const send = () => {
    frame = 0
    const regions = dragRegions()
    const said = JSON.stringify(regions)
    if (said === sent) return
    sent = said
    void macAsk({ type: 'dragRegions', ...regions })
  }
  const soon = () => { if (!frame) frame = requestAnimationFrame(send) }
  const watch = new MutationObserver(soon)
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'class', 'style', 'hidden'] })
  window.addEventListener('resize', soon)
  window.addEventListener('scroll', soon, true)
  soon()
  return () => {
    if (frame) cancelAnimationFrame(frame)
    watch.disconnect()
    window.removeEventListener('resize', soon)
    window.removeEventListener('scroll', soon, true)
    void macAsk({ type: 'dragRegions', areas: [], holes: [] })
  }
}
