// The toolbar's Share on the phone: the lines laid out as views in a sheet, a shot taken of
// them (react-native-view-shot) and handed to the share sheet, which opens over the sheet
// so what is being sent is seen behind it. <ShareShotHost /> at the root draws the sheet.
//
// A build from before the shot's native half was added cannot make the picture: there the
// same lines go to the share sheet as text (see capture.ts for the same care).
import { useEffect, useRef, type ComponentRef } from 'react'
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TurboModuleRegistry, View, useWindowDimensions } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { create } from 'zustand'
import { SITE, linkHost, type ShareLine } from '@hissypad/core'
import { log, type ShareCard } from '@hissypad/state'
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
  if (line.kind === 'divider') {
    const words = line.text.trim()
    return (
      <View style={[s.divider, pad]}>
        <View style={[s.rule, { backgroundColor: theme.rule }]} />
        {words !== '' && <Text numberOfLines={1} style={[s.dividerText, { color: theme.inkMute }]}>{words.toUpperCase()}</Text>}
        {words !== '' && <View style={[s.rule, { backgroundColor: theme.rule }]} />}
      </View>
    )
  }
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
  const target = useRef<ComponentRef<typeof View>>(null)
  const taken = useRef(false)
  useEffect(() => { taken.current = false }, [card])

  // Once the lines are laid out: a moment for the sheet to finish coming up, the shot, and
  // the share sheet. The sheet closes when the share sheet does.
  function onLayout() {
    if (taken.current || !card) return
    taken.current = true
    const VS = viewShot()
    setTimeout(() => {
      if (!VS || !target.current || useShot.getState().card !== card) return
      // renderInContext draws all of a view that is longer than the screen it scrolls on.
      VS.captureRef(target, { format: 'png', quality: 1, result: 'tmpfile', fileName: 'hissypad', useRenderInContext: true })
        .then((uri) => send(uri))
        .then((sent) => close(sent ? undefined : 'This build cannot share a picture yet. It needs the next build of the app.'))
        .catch((e: unknown) => {
          log('share.image.failed', e instanceof Error ? e.message : String(e))
          close('The picture could not be made.')
        })
    }, 450)
  }

  return (
    <Modal visible={card !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => close()}>
      {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP, backgroundColor: theme.paper }} />}
      <View style={[s.root, { backgroundColor: theme.paperRaised }]}>
        <View style={s.head}>
          <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]}>Share as an image</Text>
          <Pressable onPress={() => close()} hitSlop={{ top: 12, bottom: 12, left: 24, right: 12 }} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={[s.close, { color: theme.inkSoft }]}>Close</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ alignItems: 'center', paddingBottom: insets.bottom + 24 }}>
          {card && (
            <View ref={target} collapsable={false} onLayout={onLayout} style={{ width: Math.min(width, 440) }}>
              <Card card={card} theme={theme} />
            </View>
          )}
        </ScrollView>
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
  divider: { flexDirection: 'row', alignItems: 'center', minHeight: LINE },
  rule: { flexGrow: 1, flexShrink: 1, flexBasis: 16, minWidth: 16, height: StyleSheet.hairlineWidth * 2 },
  dividerText: { flexShrink: 1, fontFamily: serif, fontSize: 12, lineHeight: LINE, textAlign: 'center', paddingHorizontal: 10, letterSpacing: 0.8 },
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 20, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  logo: { width: 24, height: 24, borderRadius: 5, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  logoH: { fontFamily: serif, fontSize: 15, lineHeight: 20, fontStyle: 'italic' },
  logoDot: { position: 'absolute', left: 4, top: 13, width: 2.4, height: 2.4, borderRadius: 1.2 },
  name: { flex: 1, marginLeft: 9, fontFamily: serif, fontSize: 15, fontStyle: 'italic' },
  site: { fontFamily: serif, fontSize: 13 },
})
