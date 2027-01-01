// The toolbar's Share on the web: a dialog that asks what to send, the lines as a picture (a
// PNG, share/paint.ts) or as an outline of text, shows it, and has what can be done with
// it: the browser's share sheet where it has one that takes it (a phone, Safari, Windows),
// a copy, and for the picture a download. Until 2027-01-01 there was only the picture, and
// it went straight to the share sheet where there was one. Built by hand like the
// clipboard's fallback, so it opens over whatever asked (the pad, a card's dialog, Hours).
import { SHARE_KINDS, setShareKind, useShareKind, type ShareCard, type ShareKind } from '@hissypad/state'
import { canvasPng, paintCard } from '../share/paint'
import { copyText } from './clipboard'
import { isMacApp } from './os'

const NAME = 'hissypad.png'

function fileOf(blob: Blob): File {
  return new File([blob], NAME, { type: 'image/png' })
}

function canShare(data: ShareData): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare(data)
  } catch {
    return false
  }
}

// Whether the sheet took it: 'no' is a browser that refused (it wants a fresher press, or
// cannot after all), which is not the user closing the sheet.
async function toSheet(data: ShareData): Promise<'shared' | 'closed' | 'no'> {
  try {
    await navigator.share(data)
    return 'shared'
  } catch (e) {
    return (e as { name?: string } | null)?.name === 'AbortError' ? 'closed' : 'no'
  }
}

async function copyImage(blob: Blob): Promise<boolean> {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch {
    return false
  }
}

function showDialog(card: ShareCard, blob: Blob | null) {
  document.querySelector('dialog.share-image')?.remove()
  const lines = card.lines.length
  const url = blob ? URL.createObjectURL(blob) : null
  const file = blob ? fileOf(blob) : null
  const dlg = document.createElement('dialog')
  dlg.className = 'share-image import'
  dlg.setAttribute('aria-labelledby', 'share-image-title')
  dlg.innerHTML = `
    <form method="dialog">
      <h2 id="share-image-title">Share</h2>
      <div class="kinds" role="group" aria-label="Share as">
        ${SHARE_KINDS.map((k) => `<button type="button" data-kind="${k.kind}" aria-pressed="false">${k.label}</button>`).join('')}
      </div>
      <div class="shot"><img alt="" /><pre class="words" tabindex="0"></pre></div>
      <p class="said" role="status"></p>
      <div class="actions">
        <button type="button" data-do="share">Share…</button>
        <button type="button" data-do="copy">Copy</button>
        <a class="save" data-do="save">Download</a>
        <button type="submit" class="primary">Close</button>
      </div>
    </form>`
  const img = dlg.querySelector('img')!
  if (url) img.src = url
  img.alt = `A picture of ${lines === 1 ? 'the line' : `the ${lines} lines`}, with HissyPad's name under ${lines === 1 ? 'it' : 'them'}`
  const words = dlg.querySelector<HTMLElement>('.words')!
  words.textContent = card.text
  words.setAttribute('aria-label', lines === 1 ? 'The line as text' : `The ${lines} lines as text`)
  const said = dlg.querySelector<HTMLElement>('.said')!
  const share = dlg.querySelector<HTMLButtonElement>('[data-do="share"]')!
  const copy = dlg.querySelector<HTMLButtonElement>('[data-do="copy"]')!
  const save = dlg.querySelector<HTMLAnchorElement>('[data-do="save"]')!
  const kinds = [...dlg.querySelectorAll<HTMLButtonElement>('[data-kind]')]

  // With no picture (the canvas could not make one) text is all there is.
  let kind: ShareKind = blob ? useShareKind.getState().kind : 'text'
  const sheetData = (): ShareData => (kind === 'image' ? { files: [file!] } : { text: card.text })
  function draw() {
    for (const b of kinds) {
      b.setAttribute('aria-pressed', String(b.dataset.kind === kind))
      if (b.dataset.kind === 'image') b.disabled = !blob
    }
    img.hidden = kind !== 'image'
    words.hidden = kind !== 'text'
    share.hidden = !canShare(sheetData())
    copy.textContent = kind === 'image' ? 'Copy image' : 'Copy text'
    copy.hidden = kind === 'image' && (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
    // The Mac app's web view has no downloads; its page offers the other two.
    save.hidden = kind !== 'image' || isMacApp()
  }
  for (const b of kinds) {
    b.onclick = () => {
      kind = b.dataset.kind as ShareKind
      setShareKind(kind)
      said.textContent = ''
      draw()
    }
  }
  share.onclick = () => void toSheet(sheetData()).then((out) => {
    if (out === 'shared') dlg.close()
    else if (out === 'no') said.textContent = `The share sheet did not open here. Copy the ${kind} instead.`
  })
  copy.onclick = () => {
    const what = kind
    const done = what === 'image' ? copyImage(blob!) : copyText(card.text)
    void done.then((ok) => {
      said.textContent = ok ? (what === 'image' ? 'Image copied.' : 'Text copied.') : `The clipboard did not take the ${what} here.`
    })
  }
  if (url) {
    save.href = url
    save.download = NAME
  }
  if (!blob) said.textContent = 'The picture could not be made here.'
  draw()
  dlg.addEventListener('close', () => {
    dlg.remove()
    if (url) URL.revokeObjectURL(url)
  })
  document.body.appendChild(dlg)
  dlg.showModal()
}

export async function shareImage(card: ShareCard): Promise<string | void> {
  let blob: Blob | null = null
  try {
    blob = canvasPng(paintCard(card.lines))
  } catch {
    blob = null
  }
  showDialog(card, blob)
}
