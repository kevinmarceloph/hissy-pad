import { useEffect, useRef, useState, type RefObject } from 'react'
import { SITE } from '@hissypad/core'
import { captureDefaultsLabel, captureDefaultsSet, cmdCaptureDefaultsReset, loadCaptureDefaults, useCaptureDefaults } from '@hissypad/state'
import { bookmarklet } from '../capture/share'
import { copyText } from '../platform/clipboard'
import { isMacApp } from '../platform/os'


// Settings > Capture: the ways to send a link or a thought to the Inbox from outside the app.
// For now the bookmarklet (src/capture/share.ts) and, on Android, Share.
export function CaptureDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const link = useRef<HTMLAnchorElement>(null)
  const [copied, setCopied] = useState(false)
  // The Mac app's page is served from the app itself; a browser has to be sent to the site.
  const code = bookmarklet(isMacApp() ? SITE : location.origin)

  // React will not draw a javascript: link, and this one is the point: it is set by hand.
  useEffect(() => {
    link.current?.setAttribute('href', code)
  }, [code])

  // What the last captured line's card was set to, which the next one opens with.
  const defaults = useCaptureDefaults()
  useEffect(() => { void loadCaptureDefaults() }, [])

  return (
    <dialog ref={dialog} className="import" aria-labelledby="capture-title" onClose={() => setCopied(false)}>
      <form method="dialog">
        <h2 id="capture-title">Capture</h2>
        <p>Send the page you are on to your Inbox: its title, its link, and what you have selected as a line under it. A link you already have is not added twice.</p>
        <p>Drag this to your browser's bookmarks bar, then press it on any page:</p>
        <a ref={link} className="bookmarklet" title="Drag me to the bookmarks bar" onClick={(e) => e.preventDefault()}>Add to HissyPad</a>
        <p>It sends as the account signed in to HissyPad in that browser. On an Android phone with HissyPad installed from the browser, HissyPad is also in Share.</p>
        {captureDefaultsSet(defaults) && (
          <p>A captured line's card opens as the last one was set: {captureDefaultsLabel(defaults)}. <button type="button" className="link" onClick={() => cmdCaptureDefaultsReset()}>Reset to defaults</button></p>
        )}
        <div className="actions">
          <button type="button" onClick={() => void copyText(code).then(setCopied)}>{copied ? 'Copied' : 'Copy the bookmarklet'}</button>
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}
