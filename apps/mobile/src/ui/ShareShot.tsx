// The toolbar's Share on the phone: a sheet that asks what to send, the lines as a picture
// or as an outline of text, and shows it (Kevin, 2027-01-01; the picture alone before, sent
// as soon as the sheet was up). Share… takes a shot of the lines laid out as views
// (react-native-view-shot), or the text, to the share sheet, which opens over the sheet so
// what is being sent is seen behind it; the text can be copied too. <ShareShotHost /> at
// the root draws the sheet.
//
// A build from before the shot's native half was added cannot make the picture: there the
// same lines go to the share sheet as text (see capture.ts for the same care).
import { useRef, useState, type ComponentRef } from 'react'
import * as Clipboard from 'expo-clipboard'
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TurboModuleRegistry, View, useWindowDimensions } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { create } from 'zustand'
import { SITE, linkHost, type ShareLine } from '@hissypad/core'
import { SHARE_KINDS, log, setShareKind, useShareKind, type ShareCard } from '@hissypad/state'
import { CancelledMark } from '@hissypad/ui'
import { INDENT, LINE, SHEET_TOP, SIZE, serif, useTheme, type Theme } from '../theme'
import { marked } from './Row'

// The one call used, typed here: the library's own types are its source, which this
// project's stricter compiler settings do not pass.
interface ViewShot {
  captureRef(view: unknown, options: { format: 'png'; quality: number; result: 'tmpfile'; fileName: string; useRenderInContext: boolean }): Promise<string>
}
type Sharing = typeof import('expo-sharing')

let shot: ViewShot | null | undefined
function viewShot(): ViewShot | null {
  if (shot !== undefined) return shot
  shot = null
  if (!TurboModuleRegistry.get('RNViewShot')) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    shot = require('react-native-view-shot') as ViewShot
  } catch {
    shot = null
  }
  return shot
}

let sharing: Sharing | null | undefined
function expoSharing(): Sharing | null {
  if (sharing !== undefined) return sharing
  sharing = null
  if (!requireOptionalNativeModule('ExpoSharing')) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sharing = require('expo-sharing') as Sharing
  } catch {
    sharing = null
  }
  return sharing
}

const useShot = create<{ card: ShareCard | null; done: ((said?: string) => void) | null }>(() => ({ card: null, done: null }))

// The picture's file to the share sheet. iOS's own takes a file by its address; Android's
// takes text only, so the file goes through expo-sharing there.
async function send(uri: string): Promise<boolean> {
  if (Platform.OS === 'ios') {
    await Share.share({ url: uri })
    return true
  }
  const S = expoSharing()
  if (!S) return false
  await S.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share as an image' })
  return true
}

export async function shareOnPhone(card: ShareCard): Promise<string | void> {
  if (!viewShot()) {
    await Share.share({ message: card.text }).catch(() => {})
    return
  }
  // One at a time: a second ask while the sheet is up is the first one's.
  if (useShot.getState().card) return
  return new Promise((resolve) => useShot.setState({ card, done: (said) => resolve(said) }))
}

function close(said?: string) {
  const { done } = useShot.getState()
  useShot.setState({ card: null, done: null })
  done?.(said)
}

function Mark({ line, theme }: { line: ShareLine; theme: Theme }) {
  const over = line.state === 'done' || line.state === 'cancelled'
  const ink = over ? theme.inkMute : theme.inkSoft
  const ringed = line.state === 'doing' && [s.ringed, { borderColor: theme.inkSoft }]
  if (line.kind === 'numbered') return <Text style={[s.num, { color: ink }, over && s.struck, ringed]}>{line.number ?? 1}.</Text>
  if (line.kind === 'header') return <Text style={[s.hash, { color: ink }, over && s.struck, ringed]}>#</Text>
  if (line.state === 'cancelled') return <CancelledMark color={theme.inkMute} size={13} />
  if (line.state === 'done') return <Text style={[s.cross, { color: theme.inkMute }]}>×</Text>
  const dot = <View style={[s.dot, { backgroundColor: theme.inkSoft }]} />
  return line.state === 'doing' ? <View style={[s.ring, { borderColor: theme.inkSoft }]}>{dot}</View> : dot
}

function Line({ line, theme }: { line: ShareLine; theme: Theme }) {
  const pad = { paddingLeft: line.depth * INDENT }
  const over = line.state === 'done' || line.state === 'cancelled'
  return (
    <View style={[s.row, pad]}>
      <View style={s.bullet}><Mark line={line} theme={theme} /></View>
      <Text
        style={[
          s.text,
          { color: over ? theme.inkMute : theme.ink },
          line.kind === 'header' && s.bold,
          over && { textDecorationLine: 'line-through', textDecorationColor: line.state === 'cancelled' ? theme.inkMute : theme.accent },
        ]}
      >
        {marked(line.text, theme, over)}
      </Text>
    </View>
  )
}

// The picture itself: the lines, then HissyPad's name, on the paper. Nothing in it takes a touch.
function Card({ card, theme }: { card: ShareCard; theme: Theme }) {
  return (
    <View style={[s.card, { backgroundColor: theme.paper }]} pointerEvents="none">
      {card.lines.map((line) => <Line key={line.id} line={line} theme={theme} />)}
      <View style={[s.foot, { borderColor: theme.rule }]}>
        <View style={[s.logo, { backgroundColor: theme.paperRaised, borderColor: theme.rule }]}>
          <Text style={[s.logoH, { color: theme.ink }]}>H</Text>
          <View style={[s.logoDot, { backgroundColor: theme.accent }]} />
        </View>
        <Text style={[s.name, { color: theme.ink }]}>HissyPad</Text>
        <Text style={[s.site, { color: theme.inkMute }]}>{linkHost(SITE)}</Text>
      </View>
    </View>
  )
}

export function ShareShotHost() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const card = useShot((st) => st.card)
  const kind = useShareKind((st) => st.kind)
  const target = useRef<ComponentRef<typeof View>>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')

  function pick(next: typeof kind) {
    setShareKind(next)
    setSaid('')
  }

  // The share sheet, over this one. The sheet closes when the share sheet took it.
  function share() {
    if (!card || busy) return
    if (kind === 'text') {
      void Share.share({ message: card.text })
        .then((out) => { if (out.action !== Share.dismissedAction) close() })
        .catch(() => setSaid('The share sheet did not open.'))
      return
    }
    const VS = viewShot()
    if (!VS || !target.current) return
    setBusy(true)
    // renderInContext draws all of a view that is longer than the screen it scrolls on.
    VS.captureRef(target, { format: 'png', quality: 1, result: 'tmpfile', fileName: 'hissypad', useRenderInContext: true })
      .then((uri) => send(uri))
      .then((sent) => {
        setBusy(false)
        close(sent ? undefined : 'This build cannot share a picture yet. It needs the next build of the app.')
      })
      .catch((e: unknown) => {
        log('share.image.failed', e instanceof Error ? e.message : String(e))
        setBusy(false)
        setSaid('The picture could not be made.')
      })
  }

  function copy() {
    if (!card) return
    void Clipboard.setStringAsync(card.text).then(() => setSaid('Text copied.'), () => setSaid('The clipboard did not take the text.'))
  }

  function shut() {
    setSaid('')
    setBusy(false)
    close()
  }

  return (
    <Modal visible={card !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={shut}>
      {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP, backgroundColor: theme.paper }} />}
      <View style={[s.root, { backgroundColor: theme.paperRaised }]}>
        <View style={s.head}>
          <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]}>Share</Text>
          <Pressable onPress={shut} hitSlop={{ top: 12, bottom: 12, left: 24, right: 12 }} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={[s.close, { color: theme.inkSoft }]}>Close</Text>
          </Pressable>
        </View>
        {/* What to send: the chosen side is filled and bold, so it does not rest on color. */}
        <View style={[s.kinds, { borderColor: theme.rule }]} accessibilityRole="radiogroup" accessibilityLabel="Share as">
          {SHARE_KINDS.map((k, i) => {
            const on = k.kind === kind
            return (
              <Pressable
                key={k.kind}
                onPress={() => pick(k.kind)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={k.label}
                style={[s.kind, i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth * 2, borderColor: theme.rule }, on && { backgroundColor: theme.paper }]}
              >
                <Text style={[s.kindText, { color: on ? theme.ink : theme.inkSoft }, on && s.bold]}>{k.label}</Text>
                {on && <View style={[s.kindOn, { backgroundColor: theme.accent }]} />}
              </Pressable>
            )
          })}
        </View>
        <ScrollView style={s.scroll} contentContainerStyle={{ alignItems: 'center', paddingBottom: 16 }}>
          {card && kind === 'image' && (
            <View ref={target} collapsable={false} style={{ width: Math.min(width, 440) }}>
              <Card card={card} theme={theme} />
            </View>
          )}
          {card && kind === 'text' && (
            <View style={[s.words, { width: Math.min(width, 440), backgroundColor: theme.paper }]}>
              <Text selectable style={[s.wordsText, { color: theme.ink }]}>{card.text}</Text>
            </View>
          )}
        </ScrollView>
        <View style={[s.acts, { borderColor: theme.rule, paddingBottom: insets.bottom + 12 }]}>
          <Text accessibilityLiveRegion="polite" style={[s.said, { color: theme.inkSoft }]} numberOfLines={2}>{said}</Text>
          {kind === 'text' && (
            <Pressable onPress={copy} accessibilityRole="button" accessibilityLabel="Copy text" style={[s.act, { borderColor: theme.rule }]}>
              <Text style={[s.actText, { color: theme.ink }]}>Copy</Text>
            </Pressable>
          )}
          <Pressable onPress={share} disabled={busy} accessibilityRole="button" accessibilityLabel={kind === 'image' ? 'Share the image' : 'Share the text'} style={[s.act, { borderColor: theme.ink, backgroundColor: theme.ink }, busy && { opacity: 0.5 }]}>
            <Text style={[s.actText, { color: theme.paper }]}>Share…</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

const GUTTER = 24

const s = StyleSheet.create({
  root: { flex: 1, paddingTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  title: { fontFamily: serif, fontSize: 20 },
  close: { fontFamily: serif, fontSize: 16 },
  kinds: { flexDirection: 'row', marginHorizontal: 16, marginBottom: 12, borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 6, overflow: 'hidden' },
  kind: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  kindText: { fontFamily: serif, fontSize: 16 },
  kindOn: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2 },
  scroll: { flex: 1 },
  words: { paddingHorizontal: 20, paddingVertical: 18 },
  wordsText: { fontFamily: serif, fontSize: SIZE - 1, lineHeight: LINE },
  acts: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  said: { flex: 1, fontFamily: serif, fontSize: 14 },
  act: { minHeight: 40, paddingHorizontal: 18, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  actText: { fontFamily: serif, fontSize: 16 },
  card: { paddingHorizontal: 24, paddingTop: 24 },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  bullet: { width: GUTTER, minHeight: LINE, alignItems: 'center', justifyContent: 'center', marginLeft: -4, marginRight: 2 },
  text: { flex: 1, fontFamily: serif, fontSize: SIZE, lineHeight: LINE },
  bold: { fontWeight: '700' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  ring: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  ringed: { borderWidth: 1.5, borderRadius: 11, paddingHorizontal: 4, lineHeight: LINE - 4, overflow: 'hidden' },
  struck: { textDecorationLine: 'line-through' },
  cross: { fontFamily: serif, fontSize: SIZE + 2, lineHeight: LINE },
  hash: { fontFamily: serif, fontSize: SIZE, lineHeight: LINE, fontWeight: '700' },
  num: { fontFamily: serif, fontSize: SIZE - 1, lineHeight: LINE, fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 20, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  logo: { width: 24, height: 24, borderRadius: 5, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  logoH: { fontFamily: serif, fontSize: 15, lineHeight: 20, fontStyle: 'italic' },
  logoDot: { position: 'absolute', left: 4, top: 13, width: 2.4, height: 2.4, borderRadius: 1.2 },
  name: { flex: 1, marginLeft: 9, fontFamily: serif, fontSize: 15, fontStyle: 'italic' },
  site: { fontFamily: serif, fontSize: 13 },
})
