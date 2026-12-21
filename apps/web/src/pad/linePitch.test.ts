import { describe, expect, it } from 'vitest'
import { grownHeight, linePitch } from './linePitch'

describe('the height of an edited line', () => {
  it('is whole lines where wrapped lines are a line-height apart (Chrome)', () => {
    expect(grownHeight(26, 25.5, 25.5)).toBe(25.5)
    expect(grownHeight(51, 25.5, 25.5)).toBe(51)
    expect(grownHeight(77, 25.5, 25.5)).toBe(76.5)
  })

  it('is what the words take as a div where wrapped lines are a whole number apart (WebKit)', () => {
    expect(grownHeight(25, 25.5, 25)).toBe(25.5) // one line: the min-height
    expect(grownHeight(50, 25.5, 25)).toBe(50)
    expect(grownHeight(75, 25.5, 25)).toBe(75)
    expect(grownHeight(58, 29.4, 29)).toBe(58) // an hour's card, 21px * 1.4
  })

  it('is one line for an empty box', () => {
    expect(grownHeight(0, 25.5, 25.5)).toBe(25.5)
  })

  it('takes the line-height where nothing is laid out', () => {
    const el = document.createElement('textarea')
    document.body.appendChild(el)
    expect(linePitch(el, 25.5)).toBe(25.5)
    el.remove()
  })
})
