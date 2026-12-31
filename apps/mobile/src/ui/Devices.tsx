// The menu's Devices… row: where the account is signed in, as a screen of its own since
// 2026-12-31 (a list in a menu before). Each device has its name, when it was last active,
// where it last asked from (its country and its address), a way to name it and a way to
// sign it out, which also empties it (packages/state/src/devices.ts; the web's is
// apps/web/src/app/Devices.tsx). This phone's own entry signs out and empties here;
// `phoneDevice` is also what the phone does when it was signed out from another device
// (setup.ts hands it to the state package). <DevicesHost /> is drawn at the root.
import { useCallback, useEffect, useState } from 'react'
import { Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import * as Updates from 'expo-updates'
import { create } from 'zustand'
import { cmdLeaveDevice, DEVICES_SAY, deviceSays, deviceWhere, myDevices, RENAME_FAILED, renameDevice, signedOutSaid, signOutAsks, signOutDevice, type Device, type DevicePlatform } from '@hissypad/state'
import { supabase } from '../supabase'
import { signOutOthers } from '../widget'
import { clearShareToken } from '../capture'
import { SHEET_TOP, serif, useTheme } from '../theme'
import { askText, menu } from './Menu'

// What this phone calls itself in the list: the maker's name for it where Android has one.
function phoneName(): string {
  if (Platform.OS === 'ios') return Platform.isPad ? 'iPad' : 'iPhone'
  const c = Platform.constants as { Brand?: string; Model?: string }
  const brand = c.Brand ? c.Brand[0]!.toUpperCase() + c.Brand.slice(1) : ''
  return [brand, c.Model].filter(Boolean).join(' ') || 'Android phone'
}

export const phoneDevice: DevicePlatform = {
  name: phoneName,
  // As the menu's Sign out: the watch's, Siri's and the share sheet's sign-ins go too.
  signOut: async () => {
    signOutOthers()
    await clearShareToken().catch(() => {})
    await supabase?.auth.signOut({ scope: 'local' })
  },
  restart: () => void Updates.reloadAsync().catch(() => menu('Signed out', 'Close HissyPad and open it again to start fresh.', [{ text: 'OK' }])),
}

const useDevices = create<{ open: boolean }>(() => ({ open: false }))

export function openDevices(): void {
  if (supabase) useDevices.setState({ open: true })
}

export function DevicesHost() {
  const theme = useTheme()
  const open = useDevices((d) => d.open)
  const [list, setList] = useState<Device[] | null | 'failed'>(null)
  const [reading, setReading] = useState(false)
  const [said, setSaid] = useState('')
  const close = () => useDevices.setState({ open: false })

  const load = useCallback(async () => {
    setReading(true)
    setList((await myDevices(supabase)) ?? 'failed')
    setReading(false)
  }, [])
  useEffect(() => {
    if (!open) return
    setList(null)
    setSaid('')
    void load()
  }, [open, load])

  const rename = (d: Device, label: string) => {
    void renameDevice(supabase, d.id, label).then((how) => {
      setSaid(how === 'failed' ? RENAME_FAILED : '')
      if (how !== 'failed') void load()
    })
  }
  const type = (d: Device) => askText('Name this device', `It calls itself “${d.own}”.`, d.label ?? '', (text) => rename(d, text))
  // A device with a name of the person's can also go back to its own.
  const askName = (d: Device) => {
    if (!d.label) return type(d)
    menu(d.name, `It calls itself “${d.own}”.`, [
      { text: 'Rename…', onPress: () => type(d) },
      { text: 'Use its own name', onPress: () => rename(d, '') },
      { text: 'Cancel', style: 'cancel' },
    ])
  }
  const askOut = (d: Device) => {
    menu(d.here ? `${d.name} (this device)` : d.name, signOutAsks(d), [
      { text: 'Sign out and empty', style: 'destructive', onPress: () => out(d) },
      { text: 'Cancel', style: 'cancel' },
    ])
  }
  const out = (d: Device) => {
    if (d.here) { close(); return void cmdLeaveDevice() }
    void signOutDevice(supabase, d.id).then((how) => {
      setSaid(signedOutSaid(how, d))
      if (how !== 'failed') void load()
    })
  }

  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      {SHEET_TOP > 0 && <View style={{ height: SHEET_TOP, backgroundColor: theme.paper }} />}
      <View style={{ flex: 1, backgroundColor: theme.paper, paddingTop: 12 }}>
        <View style={s.top}>
          <Text accessibilityRole="header" style={[s.title, { color: theme.ink }]}>Devices</Text>
          <Pressable onPress={close} style={s.topBtn} accessibilityRole="button"><Text style={[s.btnText, { color: theme.inkSoft }]}>Close</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={s.body} refreshControl={<RefreshControl refreshing={reading && list !== null} onRefresh={() => void load()} tintColor={theme.inkMute} />}>
          <Text style={[s.p, { color: theme.inkSoft }]}>{DEVICES_SAY}</Text>
          {said ? <Text accessibilityRole="alert" style={[s.p, { color: theme.ink }]}>{said}</Text> : null}
          {list === null && <Text style={[s.p, { color: theme.inkMute }]}>Reading…</Text>}
          {list === 'failed' && (
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="alert" style={[s.p, { color: theme.ink }]}>Could not read the list. Are you online?</Text>
              <Pressable onPress={() => void load()} style={[s.btn, { borderColor: theme.rule, alignSelf: 'flex-start' }]} accessibilityRole="button"><Text style={[s.btnText, { color: theme.ink }]}>Try again</Text></Pressable>
            </View>
          )}
          {Array.isArray(list) && list.map((d) => {
            const where = deviceWhere(d)
            return (
              <View key={d.id} style={[s.card, { borderColor: theme.rule, backgroundColor: theme.paperRaised }]}>
                <View style={s.nameRow}>
                  <Text style={[s.name, { color: theme.ink }]}>{d.name}</Text>
                  {d.here && <Text style={[s.here, { color: theme.inkSoft, borderColor: theme.rule }]}>This device</Text>}
                </View>
                {d.label ? <Text style={[s.small, { color: theme.inkMute }]}>{d.own}</Text> : null}
                <Text style={[s.small, { color: theme.inkSoft }]}>{deviceSays(d)}</Text>
                {where ? <Text selectable style={[s.small, { color: theme.inkSoft }]}>{where}</Text> : null}
                <View style={s.actions}>
                  <Pressable onPress={() => askName(d)} style={[s.btn, { borderColor: theme.rule }]} accessibilityRole="button" accessibilityLabel={`Rename ${d.name}`}><Text style={[s.btnText, { color: theme.ink }]}>Rename</Text></Pressable>
                  <Pressable onPress={() => askOut(d)} style={[s.btn, { borderColor: theme.rule }]} accessibilityRole="button" accessibilityLabel={`Sign out ${d.here ? 'this device' : d.name}`}><Text style={[s.btnText, { color: theme.accent, fontWeight: '600' }]}>Sign out</Text></Pressable>
                </View>
              </View>
            )
          })}
        </ScrollView>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 48, gap: 16 },
  title: { fontFamily: serif, fontSize: 22, flex: 1 },
  topBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  p: { fontFamily: serif, fontSize: 15, lineHeight: 22 },
  card: { borderWidth: 1, borderRadius: 6, padding: 12, gap: 4 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { fontFamily: serif, fontSize: 18, lineHeight: 24, flexShrink: 1 },
  here: { fontFamily: serif, fontSize: 12, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1, overflow: 'hidden' },
  small: { fontFamily: serif, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  btn: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
  btnText: { fontFamily: serif, fontSize: 16 },
})
