// Settings, as a screen of its own (Kevin, 2026-12-01): the gear in the top bar, where the
// hamburger's menu was. Laid out like the phone's menu screen (apps/mobile/src/ui/
// MenuScreen.tsx): groups of rows, each a name and what it is for. A row that opens a
// dialog asks the top bar for it, the way the Mac app's menus do (the 'hissypad:menu'
// event, app/TopBar.tsx), since the dialogs live there.
import { useState, type ReactNode } from 'react'
import { COLOR_THEMES, FONTS, SITE as SITE_URL, type SchemeChoice } from '@hissypad/core'
import { cmdClearWelcome, cmdFullRefresh, logEnabled, setThemeChoice, suggestOpen, syncRowSays, useChatPlan, useSyncPlan, telegramReady, usePad, useSuggest, useThemeChoice, useWelcome, welcomeLeft } from '@hissypad/state'
import { showToast } from '../app/toast'
import { syncEnabled } from '../app/Account'
import { isMacApp } from '../platform/os'
import { BuildLine } from './BuildLine'
import { PADDLE_KEYS } from '../platform/paddle'

export const MENU_EVENT = 'hissypad:menu'
// The privacy and terms pages are files of the site (public/): the Mac app serves the page
// from its own folder, so it points at the live site's.
const SITE = isMacApp() ? SITE_URL : ''
const ask = (what: string) => window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: what }))

// `onDeleted` and `onFresh` go to those screens (the Archive is a tab of the pads since
// 2026-12-01, not a screen: what is here is Deleted, the lines Delete took); `onClose` goes back to where Settings was
// opened from.
export function Settings({ onTree, onDeleted, onFresh, onClose }: { onTree: () => void; onDeleted: () => void; onFresh: () => void; onClose: () => void }) {
  const theme = useThemeChoice()
  const here = isMacApp() ? 'this Mac' : 'this browser'
  const who = usePad((s) => s.session?.user.email ?? null)
  const signedIn = usePad((s) => s.session !== null)
  // Fresh start needs something in the open pad to pick from.
  const empty = usePad((s) => s.zoomId === null && !Object.values(s.rows).some((r) => r.deletedAt === null))

  // What is left of the welcome a first visit was given: its row is here until it is cleared.
  useWelcome((s) => s.tick)
  const welcome = usePad((s) => welcomeLeft(s.all))
  const clearWelcome = () => {
    const n = cmdClearWelcome()
    showToast(`Cleared the welcome: ${n} ${n === 1 ? 'line' : 'lines'}. They are under Deleted.`)
  }

  // Refresh from the server: the whole account read again (state's cmdFullRefresh). It can
  // take a while on a large account, so the row says it is at work and takes no second press.
  const [refreshing, setRefreshing] = useState(false)
  const fullRefresh = () => {
    setRefreshing(true)
    void cmdFullRefresh()
      .then((how) => showToast(how === 'failed' ? 'Could not read everything from the server. Try again when you are online.' : `Refreshed: ${here} has the server's copy of everything.`))
      .finally(() => setRefreshing(false))
  }

  // The day's own suggestions, while they have not been looked at.
  const suggested = useSuggest((s) => (s.fresh ? suggestOpen(s) : 0))
  const chatPlan = useChatPlan()
  const plan = useSyncPlan((s) => s.status)

  const row = (label: string, says: string, onClick: () => void, disabled = false) => (
    <button type="button" className="settings-row" onClick={onClick} disabled={disabled} aria-label={label} title={says}>
      <span className="settings-text">
        <span className="settings-label">{label}</span>
        <span className="settings-says">{says}</span>
      </span>
      <span className="settings-chevron" aria-hidden="true" />
    </button>
  )
  const group = (title: string, children: ReactNode) => (
    <section className="settings-group" aria-label={title}>
      <h3>{title}</h3>
      <div className="settings-card">{children}</div>
    </section>
  )
  return (
    <section className="settings" aria-labelledby="settings-title">
      <div className="archive-top">
        <h2 id="settings-title">Settings</h2>
        <button type="button" className="link" onClick={onClose}>Back</button>
      </div>
      {group('Look back', <>
        {row('Recently done', 'What was crossed out, newest first', () => ask('done'))}
        {row('Deleted', 'Lines you deleted: restore one from here', onDeleted)}
        {row('Full tree', 'The Inbox and every pad as one outline, with everything under them', onTree)}
      </>)}
      {syncEnabled && signedIn && group('Sort it out', <>
        {chatPlan
          ? row('Claude…', `${suggested > 0 ? `${suggested} new suggestions. ` : ''}Ask Claude to tidy a pad, plan a day or note what you did, with a screenshot if you have one; or let it suggest where to start`, () => ask('suggest'))
          : row('Suggestions…', `${suggested > 0 ? `${suggested} new. ` : ''}Claude reads the loose lines of your Inbox and suggests where they go, what comes next and what to let go of`, () => ask('suggest'))}
      </>)}
      {group('Set up', <>
        {welcome > 0 && row('Clear the welcome', 'Removes the sample lines you have not changed, and the Someday pad. What you typed stays', clearWelcome)}
        {row('Day start and chimes', 'Hours: the hour a day starts at, and the minutes past each hour it chimes', () => ask('hours'))}
        {row('Fresh start…', 'Pick what stays in the open pad; the rest moves to a new pad', onFresh, empty)}
      </>)}
      {group('Theme', <>
        <div className="settings-row settings-pick">
          <span className="settings-text">
            <span className="settings-label">Colors</span>
            <span className="settings-says">The page, the ink and the one accent. Each has a light and a dark side</span>
          </span>
          <div className="theme-picks" role="radiogroup" aria-label="Colors">
            {COLOR_THEMES.map((t) => (
              <label key={t.key} className="theme-pick">
                <input type="radio" className="sr-only" name="theme-colors" checked={theme.colors === t.key} onChange={() => setThemeChoice({ colors: t.key })} />
                <span className="theme-swatch" aria-hidden="true">
                  {([t.light, t.dark] as const).map((c, i) => (
                    <span key={i} style={{ background: c.paper, color: c.ink }}>
                      a<i style={{ background: c.accent }} />
                    </span>
                  ))}
                </span>
                <span className="theme-name">{t.name}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="settings-row settings-pick">
          <span className="settings-text">
            <span className="settings-label">Font</span>
            <span className="settings-says">What every line is written in. Serif, Sans and Mono are {here === 'this Mac' ? "this Mac's" : "the device's"} own; the rest come with HissyPad</span>
          </span>
          <div className="theme-picks" role="radiogroup" aria-label="Font">
            {FONTS.map((f) => (
              <label key={f.key} className="theme-pick font-pick">
                <input type="radio" className="sr-only" name="theme-font" checked={theme.font === f.key} onChange={() => setThemeChoice({ font: f.key })} />
                <span className="theme-name" style={{ fontFamily: f.web }}>{f.name}</span>
              </label>
            ))}
          </div>
        </div>
        <label className="settings-row">
          <span className="settings-text">
            <span className="settings-label">Light or dark</span>
            <span className="settings-says">The light side by day, the dark by night, or as the system has it</span>
          </span>
          <select value={theme.scheme} onChange={(e) => setThemeChoice({ scheme: e.target.value as SchemeChoice })} aria-label="Light or dark">
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </>)}
      {group('Bring in', <>
        {row('Capture…', 'Send links and thoughts to the Inbox from outside HissyPad: the bookmarklet', () => ask('capture'))}
        {row('Import…', "A browser's exported bookmarks, as a pad of their own", () => ask('import'))}
      </>)}
      {group('Help', <>
        {row('Keyboard shortcuts', 'The keys for lines, moving and crossing out. Press ? anywhere to see them', () => ask('shortcuts'))}
        {row('Feedback…', 'Tell Kevin what works, what does not, and what you wish it did', () => ask('feedback'))}
      </>)}
      {group('Take out', <>
        {row('Export…', `Every pad as plain text, or everything ${here === 'this Mac' ? 'here' : 'this browser holds'} as JSON`, () => ask('export'))}
      </>)}
      {(syncEnabled || logEnabled()) && group('Account', <>
        {syncEnabled && signedIn && PADDLE_KEYS && row('Sync…', syncRowSays(plan), () => ask('sync'))}
        {syncEnabled && signedIn && row(refreshing ? 'Refreshing…' : 'Refresh from the server', `Reads your whole account again, for when ${here} and another device disagree. Nothing you typed is lost`, fullRefresh, refreshing)}
        {syncEnabled && signedIn && row('Connect an AI…', 'Let Claude or another AI app read your lines as context, and see the sites you connected', () => ask('connect'))}
        {syncEnabled && signedIn && telegramReady() && row('Telegram…', 'Ask a chat bot about your lines: link a Telegram chat to this account', () => ask('telegram'))}
        {syncEnabled && signedIn && row('Devices…', 'Where this account is signed in. Sign a lost or old device out, which also empties it', () => ask('devices'))}
        {syncEnabled && (signedIn
          ? row('Sign out', who ? `Signed in as ${who}. Stops syncing on ${here}` : `Stops syncing on ${here}`, () => ask('signout'))
          : row('Sign in…', 'Sync your lines across devices', () => ask('signin')))}
        {syncEnabled && signedIn && row('Delete account…', 'Removes your account and everything in it from the server, for good', () => ask('delete-account'))}
        {logEnabled() && row('Debug log', 'Every op, selection and sync step (?debug=1 turned this on)', () => ask('log'))}
      </>)}
      <p className="settings-foot">
        <a href={`${SITE}/privacy.html`} target="_blank" rel="noopener">Privacy</a> · <a href={`${SITE}/terms.html`} target="_blank" rel="noopener">Terms</a> · <a href="https://github.com/kevinmarceloph/hissy-pad" target="_blank" rel="noopener">Source (AGPL-3.0)</a>
      </p>
      {/* Which build this is (text to select and copy into a report), and whether there is a newer one. */}
      <BuildLine />
    </section>
  )
}
