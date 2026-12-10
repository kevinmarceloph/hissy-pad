// A file the page made, handed to the person: a download in a browser, a save panel in the
// Mac app (a WKWebView does not download a blob link). Answers whether it went out:
// 'saved', 'cancelled', or 'old-app' for a Mac app from before it learned to save.
import { isMacApp, macAsk } from './os'

export type Saved = 'saved' | 'cancelled' | 'old-app'

export async function saveFile(name: string, body: string, type: string): Promise<Saved> {
  if (isMacApp()) {
    const said = await macAsk({ type: 'save', name, body })
    return said === 'saved' || said === 'cancelled' ? said : 'old-app'
  }
  const url = URL.createObjectURL(new Blob([body], { type: `${type};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'saved'
}
