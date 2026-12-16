// The toolbar's Share on the web: the lines as a PNG (share/paint.ts), handed to the
// browser's share sheet where it has one that takes a file (a phone, Safari, Windows).
// Where it has none, or it refused, the picture is shown in a dialog to copy or save: the
// desktop's way of sending a picture on. Built by hand like the clipboard's fallback, so
// it opens over whatever asked (the pad, a card's dialog, Hours).
import type { ShareCard } from '@hissypad/state'
import { canvasPng, paintCard } from '../share/paint'
import { isMacApp } from './os'

const NAME = 'hissypad.png'

function fileOf(blob: Blob): File {
  return new File([blob], NAME, { type: 'image/png' })
}

function canShare(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  } catch {
    return false
  }
}

// Whether the sheet took it: 'no' is a browser that refused (it wants a fresher press, or
// cannot after all), which is not the user closing the sheet.
async function toSheet(file: File): Promise<'shared' | 'closed' | 'no'> {
  try {
    await navigator.share({ files: [file] })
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

function showDialog(blob: Blob, lines: number) {
  document.querySelector('dialog.share-image')?.remove()
  const url = URL.createObjectURL(blob)
  const file = fileOf(blob)
  const dlg = document.createElement('dialog')
  dlg.className = 'share-image import'
  dlg.setAttribute('aria-labelledby', 'share-image-title')
  dlg.innerHTML = `
    <form method="dialog">
      <h2 id="share-image-title">Share as an image</h2>
      <div class="shot"><img alt="" /></div>
      <p class="said" role="status"></p>
      <div class="actions">
        <button type="button" data-do="share">Share…</button>
        <button type="button" data-do="copy">Copy image</button>
        <a class="save" data-do="save">Download</a>
        <button type="submit" class="primary">Close</button>
      </div>
    </form>`
  const img = dlg.querySelector('img')!
  img.src = url
  img.alt = `A picture of ${lines === 1 ? 'the line' : `the ${lines} lines`}, with HissyPad's name under ${lines === 1 ? 'it' : 'them'}`
  const said = dlg.querySelector<HTMLElement>('.said')!
  const share = dlg.querySelector<HTMLButtonElement>('[data-do="share"]')!
  const copy = dlg.querySelector<HTMLButtonElement>('[data-do="copy"]')!
  const save = dlg.querySelector<HTMLAnchorElement>('[data-do="save"]')!
  share.hidden = !canShare(file)
  share.onclick = () => void toSheet(file).then((out) => {
    if (out === 'shared') dlg.close()
    else if (out === 'no') said.textContent = 'The share sheet did not open here. Copy the image instead.'
  })
  copy.hidden = !navigator.clipboard?.write || typeof ClipboardItem === 'undefined'
  copy.onclick = () => void copyImage(blob).then((ok) => {
    said.textContent = ok ? 'Image copied.' : 'The clipboard did not take the image here.'
  })
  // The Mac app's web view has no downloads; its page offers the other two.
  save.hidden = isMacApp()
  save.href = url
  save.download = NAME
  dlg.addEventListener('close', () => {
    dlg.remove()
    URL.revokeObjectURL(url)
  })
  document.body.appendChild(dlg)
  dlg.showModal()
}

export async function shareImage(card: ShareCard): Promise<string | void> {
  let blob: Blob
  try {
    blob = canvasPng(paintCard(card.lines))
  } catch {
    return 'The picture could not be made here.'
  }
  const file = fileOf(blob)
  if (canShare(file) && (await toSheet(file)) !== 'no') return
  showDialog(blob, card.lines.length)
}
