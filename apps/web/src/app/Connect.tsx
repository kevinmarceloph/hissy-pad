import { useEffect, useMemo, useRef, useState } from 'react'
import { listPads } from '@hissypad/core'
import { usePad } from '@hissypad/state'
import type { SupabaseClient } from '@supabase/supabase-js'
import { copyText } from '../platform/clipboard'
import { supabase } from '../platform/supabase'
import { claudeCodeLine, connect, connections, connectorLink, connectorUrl, disconnect, INBOX_ID, readsWords, usedWords, type Connection } from './connections'

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''

// Settings > Connect an AI: let an AI app read the pads picked here, as context for what
// it is asked (./connections.ts, supabase/functions/mcp). A connection is made with a name and
// the pads it reads, and its address is shown once: the server keeps only a hash.
// The top bar mounts it when asked for, and it opens itself.
export function ConnectDialog({ onClose, client = supabase, url = SUPABASE_URL }: { onClose: () => void; client?: Pick<SupabaseClient, 'rpc' | 'from'> | null; url?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const all = usePad((s) => s.all)
  const pads = useMemo(() => [{ id: INBOX_ID, name: 'Inbox' }, ...listPads(all).map((p) => ({ id: p.id, name: p.text }))], [all])
  const names = useMemo(() => new Map(pads.map((p) => [p.id, p.name])), [pads])
  const [list, setList] = useState<Connection[] | null>(null)
  const [label, setLabel] = useState('')
  const [some, setSome] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [token, setToken] = useState<string | null>(null)
  const [copied, setCopied] = useState('')
  const [said, setSaid] = useState('')
  const [busy, setBusy] = useState(false)

  const read = async () => { if (client) setList(await connections(client)) }
  useEffect(() => {
    dialog.current?.showModal?.()
    void read()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client])

  const make = async () => {
    if (!client) return
    if (some && picked.size === 0) { setSaid('Pick at least one pad.'); return }
    setBusy(true)
    const made = await connect(client, label || 'AI app', some ? [...picked] : null)
    setBusy(false)
    setToken(made)
    setCopied('')
    setSaid(made ? '' : 'Could not make a connection. Are you signed in and online?')
    if (made) { setLabel(''); void read() }
  }
  const end = async (c: Connection) => {
    if (!client) return
    const ok = await disconnect(client, c.id)
    setSaid(ok ? `Disconnected ${c.label || 'the connection'}: its address no longer works.` : 'Could not disconnect. Are you online?')
    if (ok) { setToken(null); void read() }
  }
  const toggle = (id: string) => setPicked((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next })
  const copy = (what: string, text: string) => void copyText(text).then((ok) => setCopied(ok ? what : ''))

  return (
    <dialog ref={dialog} className="import connect" aria-labelledby="connect-title" onClose={onClose}>
      <form method="dialog">
        <h2 id="connect-title">Connect an AI</h2>
        <p>Let an AI app (Claude, Cursor, anything that takes an MCP connector) read your lines as context: "what is in my Projects pad?", "draft a plan from my notes on this". It reads the pads you pick and can add lines to your Inbox or to one of those pads, with a day, an hour or a reminder. When you ask it to, it can also do to the lines of those pads what you can: cross out, cancel, mark as doing, archive and bring back, move and pin, reword, change a line's type, and give a day, an hour or a reminder. A connection to every pad can also make a pad or change one, declare an hour lost and give hours to a pad in Timeblock. It cannot delete a line or change a recurring item.</p>
        <p>The lines it reads are sent to that app, and kept as that app keeps a conversation.</p>
        <p>A site you connected to HissyPad is listed here too, under its address. It can do the same things, and Disconnect ends it. A script can use a connection as well: see <a href="https://github.com/kevinmarceloph/hissy-pad/blob/main/docs/API.md" target="_blank" rel="noopener">the API</a>.</p>

        {list && list.length > 0 && (
          <ul className="connections" aria-label="Connections">
            {list.map((c) => (
              <li key={c.id}>
                <span><strong>{c.label || 'AI app'}</strong> reads {readsWords(c.pads, names)}, {usedWords(c.last_used_at)}</span>
                <button type="button" className="link" onClick={() => void end(c)} aria-label={`Disconnect ${c.label || 'AI app'}`}>Disconnect</button>
              </li>
            ))}
          </ul>
        )}

        {token ? (
          <div className="connection-made">
            <p><strong>Copy this now: it is shown once.</strong> Anyone who has it can read what this connection reads, so treat it like a password.</p>
            <p>Where an app asks for a connector's address (in Claude: Settings, Connectors, Add custom connector), paste this.</p>
            <textarea readOnly rows={3} aria-label="Connector address" value={connectorLink(url, token)} onFocus={(e) => e.currentTarget.select()} />
            <p>Claude Code: run this line. Other apps that take a header: the address is <code>{connectorUrl(url)}</code> and the header is <code>Authorization: Bearer</code> then the part after the last slash above.</p>
            <div className="actions">
              <button type="button" onClick={() => copy('address', connectorLink(url, token))}>{copied === 'address' ? 'Copied' : 'Copy the address'}</button>
              <button type="button" onClick={() => copy('line', claudeCodeLine(url, token))}>{copied === 'line' ? 'Copied' : 'Copy the Claude Code line'}</button>
            </div>
          </div>
        ) : (
          <>
            <label className="field">
              <span>A name for it, so you can tell your connections apart</span>
              <input type="text" value={label} maxLength={64} placeholder="Claude" onChange={(e) => setLabel(e.target.value)} />
            </label>
            <label className="field check-field"><input type="radio" name="connect-reads" checked={!some} onChange={() => setSome(false)} /> It reads every pad</label>
            <label className="field check-field"><input type="radio" name="connect-reads" checked={some} onChange={() => setSome(true)} /> It reads only the pads I pick</label>
            {some && (
              <ul className="connect-pads" aria-label="Pads it reads">
                {pads.map((p) => (
                  <li key={p.id}><label className="field check-field"><input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} /> {p.name}</label></li>
                ))}
              </ul>
            )}
          </>
        )}
        {said && <p role="status">{said}</p>}
        <div className="actions">
          {token
            ? <button type="button" onClick={() => setToken(null)}>Make another</button>
            : <button type="button" onClick={() => void make()} disabled={busy || !client}>Make a connection</button>}
          <button type="submit" className="primary">Close</button>
        </div>
      </form>
    </dialog>
  )
}
