// The box the Diary's paragraph is written in: rich text, of our own (agos's pen.js as it was
// on 2026-12-29, typed; a fix here may be worth taking back there). The words are kept as
// core's diarydoc.ts has them and the page follows them. Plain typing is left to the
// browser, so that spell check, autocorrect and a phone's keyboard work, and is read back
// after it. Everything else (Enter, lists, styles, pasting, undo) is done to the words first
// and then drawn. Imperative on purpose: React hands it the element and never draws in it.
// @ts-nocheck: the body is agos's JavaScript as it is, so a fix can go either way; what it gives back is typed.
import {
  EMPTY_DOC, docBare, docChanged, docEnter, docFinish, docHas, docInList, docLines, docNest, docPart, docPaste, docRenumber, docSplice, docStarts, docTidy, docToggle, docUnsign, docUsual, stylesAt,
  type Doc, type DocStyle,
} from '@hissypad/core'

const D = {
  empty: EMPTY_DOC, bare: docBare, changed: docChanged, enter: docEnter, finish: docFinish, has: docHas, inList: docInList, lines: docLines, nest: docNest, part: docPart, paste: docPaste,
  renumber: docRenumber, splice: docSplice, starts: docStarts, tidy: docTidy, toggle: docToggle, unsign: docUnsign, usual: docUsual, styles: (doc: Doc, at: number) => stylesAt(doc.styles, at),
}
export interface Pen {
  readonly doc: Doc
  selection(): [number, number] | null
  toggle(style: DocStyle): void
  key(e: KeyboardEvent): boolean
  styleOf(e: KeyboardEvent): DocStyle | undefined
  has(style: DocStyle): boolean
  show(words: Doc, at?: number): void
  focus(): void
  atEnd(): boolean
  put(words: Doc, at: number): void
  close(): void
}

const el = (tag: string, cls = '', text = ''): HTMLElement => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n }

// Calls `lock(doc)` for a paragraph that is done, and then `said()` once for whatever changed.
export function pen(box: HTMLElement, { lock, said }: { lock: (doc: Doc) => void; said: () => void }): Pen {
  let doc = D.empty
  // Every listener goes with the box: the Diary is a screen that closes.
  const gone = new AbortController()
  const hear = (target, type, fn, capture = false) => target.addEventListener(type, fn, { capture, signal: gone.signal })
  let next = null;    // the styles the next letter gets, if Cmd+B was pressed with nothing selected: { at, on }
  let kept = null;    // where the cursor was, for coming back to it
  let composing = false
  let shift = false;  // the Shift key itself. A phone says Shift is down when it is about to write a capital.
  let past = [], ahead = [], last = { kind: '', time: 0 }

  // ---- drawing
  function drawLine(line) {
    const { kind, depth, n } = line, row = el('div', `line ${kind ?? ''}`.trim())
    row.dataset.sign = doc.text.slice(line.from, line.start)
    if (kind === 'number') row.dataset.n = `${n}.`
    if (depth) row.dataset.depth = depth
    for (let at = line.start; at < line.to;) {
      const on = D.styles(doc, at)
      let end = at + 1
      while (end < line.to && D.styles(doc, end).join() === on.join()) end++
      row.append(on.length ? el('span', on.join(' '), doc.text.slice(at, end)) : doc.text.slice(at, end))
      at = end
    }
    if (line.start === line.to) row.append(el('br'))
    return row
  }
  // How a line looks on the page, to see if the browser drew it as we would.
  const look = (row) => {
    if (row.nodeType !== 1) return ''
    const runs = []
    for (const n of row.childNodes) {
      const cls = n.nodeType === 3 ? '' : n.nodeName === 'SPAN' && !n.firstElementChild ? n.className : n.nodeName
      if (n.nodeType === 3 && !n.data) continue
      if (runs.length && runs.at(-1)[0] === cls) runs.at(-1)[1] += n.textContent; else runs.push([cls, n.textContent])
    }
    return JSON.stringify([row.nodeName, row.className, row.dataset.sign, row.dataset.n, runs])
  }
  // Lines that are right already are left alone: a new one loses its spelling marks.
  function draw(from, to = from) {
    const rows = D.lines(doc.text).map(drawLine)
    let drawn = false
    rows.forEach((row, i) => {
      const old = box.childNodes[i]
      if (old && look(old) === look(row)) return
      if (old) old.replaceWith(row); else box.append(row)
      drawn = true
    })
    while (box.childNodes.length > rows.length) { box.lastChild.remove(); drawn = true; }
    if (from === undefined) return
    kept = [from, to]
    if (drawn || selection()?.join() !== kept.join()) select(from, to)
  }

  // ---- the page's words and places as ours
  const signOf = (row) => row.dataset?.sign ?? ''
  const read = () => [...box.childNodes].map((row) => signOf(row) + row.textContent.replace(/\n/g, '')).join('\n')
  function placeOf(node, offset) {
    if (node === box) {
      const rows = [...box.childNodes].slice(0, offset), all = read().length
      return offset >= box.childNodes.length ? all : rows.reduce((n, row) => n + signOf(row).length + row.textContent.length + 1, 0) + signOf(box.childNodes[offset]).length
    }
    let row = node, at = 0
    while (row.parentNode !== box) row = row.parentNode
    for (const before of box.childNodes) { if (before === row) break; at += signOf(before).length + before.textContent.length + 1; }
    const range = document.createRange()
    range.setStart(row, 0)
    range.setEnd(node, offset)
    return at + signOf(row).length + range.toString().length
  }
  function selection() {
    const sel = getSelection()
    if (!sel.rangeCount || !box.contains(sel.anchorNode) || !box.contains(sel.focusNode)) return null
    const r = sel.getRangeAt(0)
    return [placeOf(r.startContainer, r.startOffset), placeOf(r.endContainer, r.endOffset)]
  }
  function spot(at) {
    const i = D.lines(doc.text).findLastIndex((line) => line.from <= at), line = D.lines(doc.text)[i], row = box.childNodes[i]
    let left = Math.max(0, at - line.start)
    const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) { if (left <= walk.currentNode.length) return [walk.currentNode, left]; left -= walk.currentNode.length; }
    return [row, 0]
  }
  function select(from, to = from) {
    if (document.activeElement !== box) return
    getSelection().setBaseAndExtent(...spot(from), ...spot(to))
  }

  // ---- changing
  // Undo goes back by stretches of typing, and past each thing that was done by itself.
  function remember(kind, words = '') {
    const time = Date.now()
    if (!['type', 'erase'].includes(kind) || last.kind !== kind || time - last.time > 1000 || /^\s/.test(words)) past.push([doc, ...(before ?? selection() ?? [doc.text.length, doc.text.length])])
    last = { kind, time }
    ahead = []
  }
  let before = null; // the selection before what the browser is doing
  function put(change, at, to = at) {
    doc = change
    next = null
    draw(at, to)
    said()
  }
  // Locks what is done and goes on with the rest.
  function go({ lock: done, doc: rest, at }) {
    if (done.length) {
      for (const part of done) lock(part)
      past = []; ahead = []
    }
    put(rest, at)
  }
  function step(from, to) {
    const was = from.pop()
    if (!was) return
    to.push([doc, ...(selection() ?? [doc.text.length, doc.text.length])])
    last = { kind: '', time: 0 }
    put(...was)
  }
  const enter = (from, to) => { remember('enter'); go(D.enter(doc, from, to)); }
  const paste = (from, to, words) => { remember('paste'); go(D.paste(doc, from, to, words)); }
  function newLine(from, to) {
    if (D.bare(doc)) return
    remember('line')
    put(...Object.values(D.renumber(D.splice(doc, from, to, '\n'), from + 1)))
  }
  function nest(by) {
    const at = selection(), moved = at && D.nest(doc, ...at, by)
    if (moved) { remember('nest'); put(moved.doc, moved.at, moved.to); }
    return Boolean(moved)
  }
  function unsign() {
    const [from, to] = selection() ?? [0, 1], bare = from === to && D.unsign(doc, from)
    if (bare) { remember('sign'); put(bare.doc, bare.at); }
    return Boolean(bare)
  }
  function toggle(style) {
    const at = selection()
    if (!at) return
    if (at[0] === at[1]) {
      const on = next?.on ?? D.usual(doc, at[0])
      next = { at: at[0], on: on.includes(style) ? on.filter((s) => s !== style) : [...on, style] }
      return
    }
    remember('style')
    put(D.toggle(doc, ...at, style), ...at)
  }
  const over = ([from, to]) => doc.text.slice(from, to).includes('\n')
  function drop(from, to, words = '') {
    remember('drop')
    const on = D.usual(doc, from, to), r = D.renumber(D.splice(doc, from, to, words, on), from + words.length)
    put(r.doc, r.at)
  }

  // What the browser has done to the page.
  function heard() {
    const text = read(), at = selection()?.[1] ?? text.length
    if (text === doc.text) { if (!composing) draw(at); return; }
    const [from, to, words] = D.changed(doc.text, text, at)
    // A keyboard that says nothing before its Enter.
    if (/^\n *(?:- |\d+\. |# )?$/.test(words)) return enter(from, to)
    if (words.includes('\n')) return paste(from, to, D.tidy(words))
    remember(words ? 'type' : 'erase', words)
    const on = next && next.at === from ? next.on : D.usual(doc, from, to)
    let now = { doc: D.splice(doc, from, to, words, on), at }
    // Still in the middle of a word on a phone: the page is not touched until that is over.
    if (composing) { doc = now.doc; if (next) next.at = at; return said(); }
    next = next && next.at === from ? { at, on } : null
    const done = words && D.finish(now.doc, now.at)
    // Undo first gives the symbols back.
    if (done) { past.push([now.doc, at, at]); last.kind = 'finish'; now = done; }
    doc = now.doc
    if (done && done.off.length) next = { at: now.at, on: D.usual(doc, now.at).filter((s) => !done.off.includes(s)) }
    now = D.renumber(doc, now.at)
    doc = now.doc
    draw(now.at)
    said()
  }

  hear(box, 'compositionstart', () => { composing = true; before = selection(); })
  hear(box, 'compositionend', () => { composing = false; before = null; heard(); })
  hear(box, 'input', () => { heard(); before = null; })
  hear(box, 'beforeinput', (e) => {
    const type = e.inputType, at = selection()
    before = at
    if (composing || !at) return
    const mine = (does) => { e.preventDefault(); does(); before = null; }
    if (type === 'insertParagraph') return mine(() => enter(...at))
    if (type === 'insertLineBreak') return mine(() => newLine(...at))
    if (type === 'historyUndo') return mine(() => step(past, ahead))
    if (type === 'historyRedo') return mine(() => step(ahead, past))
    if (type.startsWith('format')) return mine(() => { const style = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike' }[type]; if (style) toggle(style); })
    if (type === 'insertFromPaste' || type === 'insertFromDrop') return mine(() => {})
    if (type === 'insertText' && e.data === ' ' && at[0] === at[1] && D.starts(doc, at[0]) && D.nest(doc, ...at, 1)) return mine(() => nest(1))
    if (type.startsWith('delete')) {
      if (type.endsWith('Backward') && at[0] === at[1] && D.unsign(doc, at[0])) return mine(unsign)
      const r = e.getTargetRanges?.()[0], gone = r && box.contains(r.startContainer) && box.contains(r.endContainer) ? [placeOf(r.startContainer, r.startOffset), placeOf(r.endContainer, r.endOffset)] : at
      if (over(gone)) mine(() => drop(...gone))
      return
    }
    if (over(at)) mine(() => drop(...at, e.data ?? e.dataTransfer?.getData('text/plain').replace(/\s*\n\s*/g, ' ') ?? ''))
  })

  // ---- keys. True when the key was ours.
  const STYLE = { b: 'bold', i: 'italic', u: 'underline' }, SHIFTED = { h: 'highlight', x: 'strike' }
  const styleOf = (e) => ((e.metaKey || e.ctrlKey) && !e.altKey ? (e.shiftKey ? SHIFTED : STYLE)[e.key.toLowerCase()] : undefined)
  function key(e) {
    const cmd = e.metaKey || e.ctrlKey, style = styleOf(e), at = selection()
    if (!at || composing || e.keyCode === 229) return false; // 229: a keyboard that is still making a word
    const mine = (does) => { e.preventDefault(); does(); return true; }
    if (style) return mine(() => toggle(style))
    if (cmd && !e.altKey && e.key.toLowerCase() === 'z') return mine(() => (e.shiftKey ? step(ahead, past) : step(past, ahead)))
    if (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'y') return mine(() => step(ahead, past))
    if (e.key === 'Enter') return mine(() => (shift && e.shiftKey ? newLine : enter)(...at))
    // Tab moves items. In plain words, and at the first level, it goes on to the next button as it always does.
    if (e.key === 'Tab' && !cmd && !e.altKey && D.inList(doc, at[0])) { if (nest(e.shiftKey ? -1 : 1) || !e.shiftKey) { e.preventDefault(); return true; } return false; }
    if (e.key === 'Backspace' && !cmd && !e.altKey && at[0] === at[1] && D.unsign(doc, at[0])) return mine(unsign)
    return false
  }
  hear(window, 'keydown', (e) => { if (e.key === 'Shift') shift = true; }, true)
  hear(window, 'keyup', (e) => { if (e.key === 'Shift') shift = false; })
  hear(window, 'blur', () => { shift = false; })
  // Coming back to the box, also when a window that closes gives the focus back, is coming back to the same place.
  // A click says itself where it wants the cursor.
  let pressed = false
  const back = () => { const end = doc.text.length; select(...(kept ?? [end]).map((at) => Math.min(at, end))); }
  hear(box, 'pointerdown', () => { pressed = true; })
  hear(window, 'pointerup', () => { pressed = false; })
  hear(window, 'pointercancel', () => { pressed = false; })
  hear(box, 'focus', () => { if (!pressed) back(); })
  // The browser says that the cursor moved a moment later. A key pressed before that may open a window.
  hear(box, 'keydown', () => { if (!composing) kept = selection() ?? kept; })
  hear(document, 'selectionchange', () => {
    if (composing || document.activeElement !== box) return
    // A cursor on the box itself, between its lines, is put in the line: words typed there would be no line's.
    const sel = getSelection()
    if (sel.isCollapsed && sel.anchorNode === box && box.firstChild) { const at = selection(); if (at) select(at[0]) }
    kept = selection() ?? kept
    if (next && kept && kept[0] !== next.at) next = null
  })

  // ---- the clipboard: the words as text, and beside them the same with their styles for pasting here
  const OURS = 'application/x-agos'
  const copy = (e) => {
    const at = selection()
    if (!at || at[0] === at[1]) return
    e.preventDefault()
    const some = D.part(doc, ...at)
    e.clipboardData.setData('text/plain', some.text)
    e.clipboardData.setData(OURS, JSON.stringify(some))
    if (e.type === 'cut') drop(...at)
  }
  const take = (data) => { try { const some = JSON.parse(data.getData(OURS)); if (typeof some.text === 'string') return D.part({ text: some.text, styles: some.styles }, 0, some.text.length); } catch { /* from elsewhere */ } return D.tidy(data.getData('text/plain')); }
  hear(box, 'copy', copy)
  hear(box, 'cut', copy)
  hear(box, 'paste', (e) => { e.preventDefault(); const at = selection(), some = take(e.clipboardData); if (at && some.text) paste(...at, some); })
  hear(box, 'dragstart', (e) => e.preventDefault())
  hear(box, 'drop', (e) => {
    e.preventDefault()
    const some = D.tidy(e.dataTransfer.getData('text/plain'))
    box.focus({ preventScroll: true })
    if (some.text) paste(doc.text.length, doc.text.length, some)
  })

  draw()
  return {
    get doc() { return doc; },
    selection, toggle, key, styleOf,
    has: (style) => { const at = selection(); return Boolean(at && D.has(doc, ...at, style)); },
    // Shows other words, with the cursor after them.
    show(words, at = words.text.length) {
      doc = words; next = null; past = []; ahead = []
      draw(at)
    },
    // Other words in place of these, as one step undo can take back: a line named with "@".
    put(words, at) { remember('put'); put(words, at) },
    close: () => gone.abort(),
    focus() {
      if (document.activeElement === box) return
      box.focus({ preventScroll: true })
      back()
    },
    atEnd: () => { const at = selection(); return !at || at[1] === doc.text.length; },
  }
}
