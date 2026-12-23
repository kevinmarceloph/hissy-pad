// The foot of Settings: which build this is (2026-12-15), and under it whether the site has a
// newer one, with a link that brings it in (Kevin, 2026-12-23). It asks once when Settings
// opens. The words are core's (build.ts), the asking and the refresh platform/build.ts.
import { useCallback, useEffect, useState } from 'react'
import { checkWords, type BuildCheck } from '@hissypad/core'
import { applyUpdate, buildWords, canCheck, checkBuild, updateHow } from '../platform/build'

export function BuildLine() {
  const [check, setCheck] = useState<BuildCheck | null>(canCheck() ? 'checking' : null)
  // An older Mac shell cannot be asked for the update: say where its own way is.
  const [byMenu, setByMenu] = useState(false)
  const ask = useCallback(() => {
    setCheck('checking')
    void checkBuild().then(setCheck)
  }, [])
  useEffect(() => {
    if (!canCheck()) return
    let on = true
    void checkBuild().then((c) => { if (on) setCheck(c) })
    return () => { on = false }
  }, [])
  const words = check ? checkWords(check, updateHow()) : null
  const act = () => {
    if (words?.does === 'check') ask()
    else if (words?.does === 'update') void applyUpdate().then((ok) => setByMenu(!ok))
  }
  return (
    <p className="settings-foot settings-build" aria-label="Version">
      {buildWords().map((line) => <span key={line}>{line}</span>)}
      {words && (
        <span aria-live="polite">
          {byMenu ? 'A newer build is ready: HissyPad > Check for Updates… in the menu bar brings it in.' : words.says}
          {words.link && !byMenu && <> <button type="button" className="link" onClick={act}>{words.link}</button></>}
        </span>
      )}
    </p>
  )
}
