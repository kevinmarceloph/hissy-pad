// All there is on screen while the server has said this build is too old to sync (`block`
// in state's floor.ts): what is needed, and one button. Nothing behind it can be reached,
// since this build would read the account's rows wrongly.
import { blockSaid, type Block } from '@hissypad/core'
import { clientBuild, refreshFloor, useGate } from '@hissypad/state'

export function UpdateNeeded({ block }: { block: Block }) {
  const updating = useGate((s) => s.updating)
  const build = clientBuild()
  const said = blockSaid(block, build, updating)
  // A browser gets the new build by loading the page again; the Mac app's shell brings it.
  const act = () => (block.why === 'data' && build.platform === 'web' ? window.location.reload() : void refreshFloor())
  return (
    <main className="joining update-needed" aria-busy={updating}>
      <div role="alert">
        {updating && <span className="joining-ring" aria-hidden="true" />}
        <h1>{said.title}</h1>
        <p>{said.body}</p>
        <p><button type="button" className="link" onClick={act}>{said.action}</button></p>
      </div>
    </main>
  )
}
