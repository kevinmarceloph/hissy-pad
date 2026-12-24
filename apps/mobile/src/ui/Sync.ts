// The menu's Sync row (2026-12-17): what the account's sync stands on, as the web's
// Settings > Sync says it (apps/web/src/app/Billing.tsx), with the ways out and nothing
// else. Nothing is bought here and no price is said: subscribing is done on the site, in
// the phone's browser, and a subscription is managed on Paddle's own page.
import { Linking } from 'react-native'
import { canManage, canSubscribe, planRead, portalLink, syncSaid, syncStatus, useSyncPlan } from '@hissypad/state'
import { supabase } from '../supabase'
import { SITE } from './Data'
import { menu } from './Menu'

const ABOUT = 'If sync stops, your devices stop sending changes to each other and nothing else stops: your lines stay on each device, and export still works.'

export async function openSync(): Promise<void> {
  if (!supabase) return
  const client = supabase
  // Read again, since this is where someone looks after paying; what was last heard
  // stands when it cannot be.
  const read = await syncStatus(client)
  if (read) planRead(read)
  const status = read ?? useSyncPlan.getState().status
  const manage = async () => {
    const url = await portalLink(client)
    if (url) await Linking.openURL(url)
    else menu('Sync', 'Could not open your subscription. Are you online?', [{ text: 'OK' }])
  }
  menu('Sync', `${syncSaid(status, Date.now(), false)}\n\n${ABOUT}`, [
    ...(canSubscribe(status) ? [{ text: 'Open hissypad.com', onPress: () => void Linking.openURL(`${SITE}/settings`) }] : []),
    ...(canManage(status) ? [{ text: 'Manage…', onPress: () => void manage() }] : []),
    { text: 'Close', style: 'cancel' as const },
  ])
}
