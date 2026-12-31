import { afterEach, describe, expect, it } from 'vitest'
import { CARD_STRIP, TITLE_STRIP, dragRegions } from './dragRegions'

// jsdom lays nothing out: each element says where it is through data-at="x y w h".
function at(html: string) {
  document.body.innerHTML = html
  document.querySelectorAll<HTMLElement>('[data-at]').forEach((el) => {
    const [x, y, w, h] = el.dataset.at!.split(' ').map(Number) as [number, number, number, number]
    el.getBoundingClientRect = () => new DOMRect(x, y, w, h)
  })
}

afterEach(() => { document.body.innerHTML = '' })

describe('dragRegions', () => {
  it('moves the window from the strip, the top of the sidebar and the column title, not from their buttons', () => {
    at(`
      <header class="top side" data-at="0 0 240 800">
        <div class="side-top" data-at="8 38 224 32"><h1>HissyPad</h1><button data-at="170 39 30 30"></button></div>
        <div class="side-nav"><button data-at="8 120 224 30"></button></div>
      </header>
      <div class="desk-head" data-at="260 0 700 80"><h2>Inbox</h2><button class="desk-sort" data-at="400 40 28 28"></button></div>`)
    const { areas, holes } = dragRegions()
    expect(areas[0]).toEqual([0, 0, expect.any(Number), TITLE_STRIP])
    expect(areas).toContainEqual([0, 0, 240, 70])
    expect(areas).toContainEqual([260, 0, 700, 80])
    expect(holes).toEqual([[170, 39, 30, 30], [400, 40, 28, 28]])
  })

  it('folded, the sidebar moves the window down to its first button', () => {
    at(`<header class="top side is-closed" data-at="0 0 52 800"><div class="side-rail" data-at="0 38 52 300"><button data-at="10 38 32 32"></button></div></header>`)
    expect(dragRegions().areas).toContainEqual([0, 0, 52, 70])
  })

  it('moves nothing while a dialog is up', () => {
    at(`<header class="top side" data-at="0 0 240 800"><div class="side-top" data-at="8 38 224 32"></div></header><dialog open></dialog>`)
    expect(dragRegions()).toEqual({ areas: [], holes: [] })
  })

  // A window that is the new item's card and nothing else always has a dialog up.
  it('a card\'s window is still moved by its top strip', () => {
    at(`<main class="app is-desk is-card"><dialog open></dialog></main>`)
    const { areas, holes } = dragRegions()
    expect(areas).toHaveLength(1)
    expect(areas[0]!.slice(0, 2)).toEqual([0, 0])
    expect(areas[0]![3]).toBe(CARD_STRIP)
    expect(holes).toEqual([])
  })
})
