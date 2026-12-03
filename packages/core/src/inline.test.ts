import { describe, expect, it } from 'vitest'
import { inlineSpans, linkHost, shortLinks, smallCapsRuns, URL_RE } from './inline'

// "b:**x**" style shorthand: each styled span as flags:text, plain spans as the text.
const show = (text: string) =>
  inlineSpans(text).map((s) => {
    const f =
      (s.bold ? 'b' : '') + (s.italic ? 'i' : '') + (s.underline ? 'u' : '') + (s.strike ? 's' : '') +
      (s.highlight ? 'h' : '') + (s.code ? 'c' : '')
    return f ? `${f}:${s.text}` : s.text
  })

describe('inline marks', () => {
  it('bold, italic, underline and strikethrough, symbols kept in the text', () => {
    expect(show('a **b** c')).toEqual(['a ', 'b:**b**', ' c'])
    expect(show('*i* and _i_')).toEqual(['i:*i*', ' and ', 'i:_i_'])
    expect(show('__u__ ~~s~~')).toEqual(['u:__u__', ' ', 's:~~s~~'])
    expect(show('**two words**, then.')).toEqual(['b:**two words**', ', then.'])
    expect(inlineSpans('**b** x').map((s) => s.text).join('')).toBe('**b** x')
  })

  it('marks nest, and three stars are bold and italic', () => {
    expect(show('**a _b_ c**')).toEqual(['b:**a ', 'bi:_b_', 'b: c**'])
    expect(show('***x***')).toEqual(['b:**', 'bi:*x*', 'b:**'])
    expect(show('~~__x__~~')).toEqual(['s:~~', 'us:__x__', 's:~~'])
  })

  it('stray symbols stay plain', () => {
    for (const t of [
      '2 * 3 * 4', '5*3*2', 'snake_case_name', 'a_b and c_d', '*.txt and *.md', '* a list item * here',
      '**', '****', '** **', '*', 'a ** b ** c', '~tilde~', '1 ~ 2 ~ 3', '~/code and ~/docs', '_ _', '**open only', 'close only**',
      'mid*word*mid', '* spaced *', '****x****',
    ]) expect(show(t), t).toEqual([t])
    expect(show('')).toEqual([])
  })

  it('a mark does not reach across a line break or out of order', () => {
    expect(show('*a\nb*')).toEqual(['*a\nb*'])
    expect(show('*a **b* c**')).toEqual(['i:*a **b*', ' c**'])
    expect(show('*a *b*')).toEqual(['*a ', 'i:*b*'])
  })

  it('marks inside a URL are not marks, and a URL stops before a closing mark', () => {
    expect(show('https://x.com/_a_/b_c_d and _e_')).toEqual(['https://x.com/_a_/b_c_d and ', 'i:_e_'])
    expect(show('**see https://x.com/a_b**')).toEqual(['b:**see https://x.com/a_b**'])
    expect('**see https://x.com/a_b**'.match(URL_RE)).toEqual(['https://x.com/a_b'])
  })

  it('works beside punctuation and other scripts', () => {
    expect(show('("*quoted*")')).toEqual(['("', 'i:*quoted*', '")'])
    expect(show('está_bien_así')).toEqual(['está_bien_así'])
    expect(show('**日本語**')).toEqual(['b:**日本語**'])
  })

  it('==highlight== follows the same rules as the other marks', () => {
    expect(show('a ==b== c')).toEqual(['a ', 'h:==b==', ' c'])
    expect(show('**==x==**')).toEqual(['b:**', 'bh:==x==', 'b:**'])
    for (const t of ['a == b', 'x==y==z', '=== x ===', '==>', 'a = b = c', '=x=', '==open only'])
      expect(show(t), t).toEqual([t])
  })

  it('`code` keeps everything inside it literal', () => {
    expect(show('run `ls -la` now')).toEqual(['run ', 'c:`ls -la`', ' now'])
    expect(show('`snake_case_name` and `**kwargs`')).toEqual(['c:`snake_case_name`', ' and ', 'c:`**kwargs`'])
    expect(show('`*a*` *b*')).toEqual(['c:`*a*`', ' ', 'i:*b*'])
    expect(show('foo`bar`baz')).toEqual(['foo', 'c:`bar`', 'baz'])
    expect(show('`\\*`')).toEqual(['c:`\\*`'])
  })

  it('code closes on a run of the same length, on the same line', () => {
    expect(show('`` a ` b ``')).toEqual(['c:`` a ` b ``'])
    expect(show('``a` b``')).toEqual(['c:``a` b``'])
    for (const t of ['`', 'a ` b', '``', '````', '`a\nb`', '``a`', 'it`s'])
      expect(show(t), t).toEqual([t])
  })

  it('code nests inside marks, and a mark can reach over a code span', () => {
    expect(show('**`x`**')).toEqual(['b:**', 'bc:`x`', 'b:**'])
    expect(show('_see `a_b` here_')).toEqual(['i:_see ', 'ic:`a_b`', 'i: here_'])
    expect(show('*a `b* c`')).toEqual(['*a ', 'c:`b* c`'])
  })

  it('a URL inside code is part of the code', () => {
    expect(show('`https://x.com/a_b_`')).toEqual(['c:`https://x.com/a_b_`'])
    expect('see `https://x.com`'.match(URL_RE)).toEqual(['https://x.com'])
  })

  it('a backslash makes the next punctuation plain, and stays in the text', () => {
    expect(show('\\*not italic\\*')).toEqual(['\\*not italic\\*'])
    expect(show('\\**b** \\_\\_u\\_\\_')).toEqual(['\\**b** \\_\\_u\\_\\_'])
    expect(show('**a\\*b**')).toEqual(['b:**a\\*b**'])
    expect(show('\\`not code`')).toEqual(['\\`not code`'])
    expect(show('\\\\*i*')).toEqual(['\\\\', 'i:*i*'])
    expect(show('a\\b *i*')).toEqual(['a\\b ', 'i:*i*'])
    expect(show('\\==x==')).toEqual(['\\==x=='])
  })
})

describe('smallCapsRuns', () => {
  it('cuts the text into capitals kept full size and lower case drawn as small capitals', () => {
    expect(smallCapsRuns('Part One: 2026')).toEqual([
      { text: 'P', small: false }, { text: 'ART', small: true }, { text: ' O', small: false }, { text: 'NE', small: true }, { text: ': 2026', small: false },
    ])
    expect(smallCapsRuns('')).toEqual([])
  })
})

describe('linkHost', () => {
  it('is the host, without a leading www.', () => {
    expect(linkHost('https://www.example.com/a?b=c#d')).toBe('example.com')
    expect(linkHost('https://docs.google.com/document/d/1')).toBe('docs.google.com')
    expect(linkHost('http://localhost:5180/x')).toBe('localhost')
  })
  it('keeps a www inside the host', () => {
    expect(linkHost('https://wwwfoo.com')).toBe('wwwfoo.com')
    expect(linkHost('https://a.www.b.com')).toBe('a.www.b.com')
  })
  it('leaves out a user, a port and the case', () => {
    expect(linkHost('https://me:pw@Sub.Example.COM:8443/p')).toBe('sub.example.com')
    expect(linkHost('https://x.com?q=1')).toBe('x.com')
  })
  it('shows a URL it cannot parse whole', () => {
    expect(linkHost('https://')).toBe('https://')
  })
})

describe('shortLinks', () => {
  it('cuts every link in a text to its host', () => {
    expect(shortLinks('Read https://www.example.com/a?b and https://docs.google.com/d/1 too')).toBe('Read example.com and docs.google.com too')
    expect(shortLinks('no links here')).toBe('no links here')
  })
})
