// The menu's Devices… row: where the account is signed in, and a way to sign any of them
// out, which also empties it (packages/state/src/devices.ts; the web's is apps/web/src/app/
// Devices.tsx). A list through menu(), not a screen: a device, then the question. This
// phone's own entry signs out and empties here; `leavePhone` is also what the phone does
// when it was signed out from another device (setup.ts hands it to the state package).
import { Platform } from 'react-native'
import * as Updates from 'expo-updates'
import { cmdLeaveDevice, DEVICES_SAY, deviceSays, myDevices, signedOutSaid, signOutAsks, signOutDevice, type Device, type DevicePlatform } from '@hissypad/state'
import { supabase } from '../supabase'
import { signOutOthers } from '../widget'
import { clearShareToken } from '../capture'
import { menu } from './Menu'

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

export function openDevices(): void {
  const client = supabase
  if (!client) return
  void myDevices(client).then((list) => {
    if (!list) return menu('Devices', 'Could not read the list. Are you online?', [{ text: 'OK' }])
    menu('Devices', `${DEVICES_SAY} Pick one to sign it out.`, [
      ...list.map((d) => ({ text: d.here ? `${d.name} (this one)` : d.name, onPress: () => ask(d) })),
      { text: 'Cancel', style: 'cancel' as const },
    ])
  })
  const ask = (d: Device) => {
    menu(d.here ? `${d.name} (this one)` : d.name, [deviceSays(d), signOutAsks(d)].filter(Boolean).join('.\n\n'), [
      { text: 'Sign out and empty', style: 'destructive', onPress: () => run(d) },
      { text: 'Cancel', style: 'cancel' },
    ])
  }
  const run = (d: Device) => {
    if (d.here) return void cmdLeaveDevice()
    void signOutDevice(client, d.id).then((how) => menu('Devices', signedOutSaid(how, d), [{ text: 'OK' }]))
  }
}
