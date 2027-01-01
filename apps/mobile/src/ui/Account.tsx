import { useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import * as WebBrowser from 'expo-web-browser'
import { usePad, requestSync, syncLine, useSyncPaused } from '@hissypad/state'
import { supabase } from '../supabase'
import { signOutOthers } from '../widget'
import { clearShareToken } from '../capture'
import { serif, type Theme, SHEET_TOP } from '../theme'
import { openPrivacy, openTerms, SITE } from './Data'

WebBrowser.maybeCompleteAuthSession()
export const AUTH_REDIRECT = 'hissypad://auth'
// The email sign-in is the site's page, in the browser sheet (Kevin, 2026-12-08): it draws
// Turnstile, which the app cannot, and the emailed link comes back through AUTH_REDIRECT.
const SIGNIN_PAGE = `${SITE}/signin.html?to=${encodeURIComponent(AUTH_REDIRECT)}`


// Session from the return link, in either shape Supabase sends:
//   hissypad://auth#access_token=…&refresh_token=…   (implicit flow)
//   hissypad://auth?code=…                            (PKCE flow)
// Returns a short status for the UI; errors are shown, not swallowed.
// The same link can arrive twice (getInitialURL at launch and the 'url' event), and two
// concurrent exchanges cancel each other ("fetch failed: cancelled"), so links are
// de-duplicated and handled one at a time.
let lastUrl = ''
let lastAt = 0
let chain: Promise<unknown> = Promise.resolve()
export function completeAuthFromUrl(url: string): Promise<string | null> {
  const now = Date.now()
  if (url === lastUrl && now - lastAt < 30_000) return Promise.resolve(null)
  lastUrl = url
  lastAt = now
  const run = chain.then(() => completeAuthFromUrlOnce(url))
  chain = run.catch(() => undefined)
  return run
}

async function completeAuthFromUrlOnce(url: string): Promise<string | null> {
  if (!supabase) return null
  if (!url.startsWith(AUTH_REDIRECT) && !url.startsWith('hissypad://')) return null
  try {
    const u = new URL(url.replace('hissypad://', 'https://hissypad.local/'))
    const code = u.searchParams.get('code')
    const err = u.searchParams.get('error_description') ?? u.searchParams.get('error')
    if (err) return `Sign-in failed: ${err}`
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      return error ? `Sign-in failed: ${error.message}` : 'Signed in.'
    }
    const p = new URLSearchParams(u.hash.replace(/^#/, ''))
    const access_token = p.get('access_token')
    const refresh_token = p.get('refresh_token')
    if (access_token && refresh_token) {
      const { error } = await supabase.auth.setSession({ access_token, refresh_token })
      return error ? `Sign-in failed: ${error.message}` : 'Signed in.'
    }
    return `Sign-in link had no session (${url.slice(0, 40)}…). Is hissypad://** in Supabase's redirect URLs?`
  } catch (e) {
    return `Sign-in failed: ${(e as Error).message}`
  }
}

// `statusOnly`: the line alone, with no way in or out (the pad's foot since 2026-12-01: sign
// in and out are in the menu screen, as on the web).
export function Account({ theme, statusOnly = false }: { theme: Theme; statusOnly?: boolean }) {
  const session = usePad((s) => s.session)
  const sync = usePad((s) => s.sync)
  const paused = useSyncPaused()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  if (!supabase) return <Text style={[s.foot, s.pad, { color: theme.inkMute }]}>Saved on this phone only.</Text>

  async function emailLink() {
    setNote('Type your email on the page that opens. The link it sends opens HissyPad on this phone.')
    await WebBrowser.openBrowserAsync(SIGNIN_PAGE)
  }

  // Google and Apple are the same road: the provider's page in the browser sheet, back
  // through AUTH_REDIRECT. Apple's is there because the App Store asks for it beside
  // Google's (2027-01-01), and in the sheet it works on Android too.
  async function oauth(provider: 'google' | 'apple') {
    const name = provider === 'apple' ? 'Apple' : 'Google'
    const { data, error } = await supabase!.auth.signInWithOAuth({ provider, options: { redirectTo: AUTH_REDIRECT, skipBrowserRedirect: true } })
    if (error || !data.url) return setNote(error?.message ?? `Could not start ${name} sign-in`)
    const res = await WebBrowser.openAuthSessionAsync(data.url, AUTH_REDIRECT)
    if (res.type === 'success') {
      const msg = await completeAuthFromUrl(res.url)
      setNote(msg)
      if (msg === 'Signed in.') setOpen(false)
    } else {
      setNote(`${name} sign-in ${res.type}. If the browser showed the web app instead of returning here, hissypad://** is missing from Supabase's redirect URLs.`)
    }
  }

  if (statusOnly) {
    return (
      <View style={s.footRow}>
        <Text style={[s.foot, { color: theme.inkMute }]}>{session ? `${syncLine(sync, true, paused)} ` : 'Saved on this phone. Sign in from the menu to sync.'}</Text>
        {session && sync?.state === 'error' && <Pressable onPress={requestSync}><Text style={[s.foot, { color: theme.link }]}>Retry</Text></Pressable>}
      </View>
    )
  }

  if (!session) {
    return (
      <View style={s.footRow}>
        <Text style={[s.foot, { color: theme.inkMute }]}>Saved on this phone. </Text>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button">
          <Text style={[s.foot, { color: theme.link, textDecorationLine: 'underline' }]}>Sign in to sync</Text>
        </Pressable>
        <Modal visible={open} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setOpen(false)}>
          {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP, backgroundColor: theme.paper }} />}
          <View style={[s.sheet, { backgroundColor: theme.paper }]}>
            <Text style={[s.h2, { color: theme.ink }]}>Sign in</Text>
            <Text style={[s.p, { color: theme.inkSoft }]}>Your lines stay on this phone either way. Signing in copies them to your account and keeps every device the same.</Text>
            {note && <Text style={[s.p, { color: theme.inkSoft }]}>{note}</Text>}
            <Text style={[s.p, { color: theme.inkMute, fontSize: 13 }]}>
              By signing in you agree to the <Text onPress={openTerms} style={{ textDecorationLine: 'underline' }}>terms</Text> and the <Text onPress={openPrivacy} style={{ textDecorationLine: 'underline' }}>privacy page</Text>.
            </Text>
            <View style={s.actions}>
              <Pressable onPress={() => setOpen(false)} style={[s.btn, { borderColor: theme.rule }]}><Text style={[s.btnText, { color: theme.ink }]}>Cancel</Text></Pressable>
              <Pressable onPress={() => void oauth('apple')} accessibilityRole="button" style={[s.btn, { borderColor: theme.rule }]}><Text style={[s.btnText, { color: theme.ink }]}>Continue with Apple</Text></Pressable>
              <Pressable onPress={() => void oauth('google')} accessibilityRole="button" style={[s.btn, { borderColor: theme.rule }]}><Text style={[s.btnText, { color: theme.ink }]}>Continue with Google</Text></Pressable>
              <Pressable onPress={emailLink} style={[s.btn, { backgroundColor: theme.ink, borderColor: theme.ink }]}><Text style={[s.btnText, { color: theme.paper }]}>Email me a link</Text></Pressable>
            </View>
          </View>
        </Modal>
      </View>
    )
  }

  const line = syncLine(sync, true, paused)
  return (
    <View style={s.footRow}>
      <Text style={[s.foot, { color: theme.inkMute }]}>{line} </Text>
      {sync?.state === 'error' && <Pressable onPress={requestSync}><Text style={[s.foot, { color: theme.link }]}>Retry </Text></Pressable>}
      <Text style={[s.foot, { color: theme.inkSoft }]}>{session.user.email} </Text>
      <Pressable onPress={() => { signOutOthers(); void clearShareToken().finally(() => supabase!.auth.signOut({ scope: 'local' })) }}><Text style={[s.foot, { color: theme.link, textDecorationLine: 'underline' }]}>Sign out</Text></Pressable>
    </View>
  )
}

const s = StyleSheet.create({
  footRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', paddingHorizontal: 16, paddingVertical: 10 },
  pad: { paddingHorizontal: 16, paddingVertical: 10 },
  foot: { fontFamily: serif, fontSize: 13 },
  sheet: { flex: 1, padding: 20, gap: 12 },
  h2: { fontFamily: serif, fontSize: 22 },
  p: { fontFamily: serif, fontSize: 15, lineHeight: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  btn: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
  btnText: { fontFamily: serif, fontSize: 16 },
})
