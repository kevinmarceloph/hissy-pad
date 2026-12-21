// How tall an edited line's textarea has to be to stand exactly where its words do when they
// are not edited (a div). A line is 25.5px (17px * 1.5) and Chrome stacks wrapped lines 25.5px
// apart, but WebKit (the Mac app, Safari) stacks them a whole number apart, 25px, while one
// line alone is still the 25.5px of its min-height. So a wrapped line was 50px as words and
// 51px as a textarea there, and arrowing onto it nudged every row under it (2026-12-21).
// The distance is measured as the browser lays it out, never worked out from the style.

const pitches = new Map<string, number>()

/** The distance between two lines of wrapped text in `el`'s font, as this browser lays it out. */
export function linePitch(el: HTMLElement, lineHeight: number): number {
  const cs = getComputedStyle(el)
  const key = `${cs.fontFamily}|${cs.fontSize}|${cs.lineHeight}`
  const known = pitches.get(key)
  if (known !== undefined) return known
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;white-space:pre;padding:0;border:0;margin:0'
  probe.style.fontFamily = cs.fontFamily
  probe.style.fontSize = cs.fontSize
  probe.style.lineHeight = cs.lineHeight
  document.body.appendChild(probe)
  probe.textContent = 'x'
  const one = probe.getBoundingClientRect().height
  probe.textContent = 'x\nx'
  const two = probe.getBoundingClientRect().height
  probe.remove()
  const measured = two - one
  // Nothing is laid out (a test's DOM), or a number that makes no sense: the style's own.
  const pitch = measured > lineHeight - 1 && measured < lineHeight + 1 ? measured : lineHeight
  pitches.set(key, pitch)
  return pitch
}

/** The height of a text box that holds `scrollHeight` of wrapped text: what the same words take as a div with a min-height of one line. */
export function grownHeight(scrollHeight: number, lineHeight: number, pitch: number): number {
  const lines = Math.max(1, Math.round(scrollHeight / pitch))
  return Math.max(lineHeight, lines * pitch)
}
