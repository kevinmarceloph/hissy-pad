// The menu's Export… and Delete account… on the phone (Going public, 2026-12-08), the same
// two things as the web's Settings (apps/web/src/app/Data.tsx), through the share sheet and
// the phone's own questions (Menu.tsx).
import { Linking, Share } from 'react-native'
import * as Updates from 'expo-updates'
import { SITE } from '@hissypad/core'
import { cmdDeleteAccount, cmdExport, DELETE_CONFIRM, deleteConfirmed, storeKeepsCharging, useSyncPlan } from '@hissypad/state'
import { openHours } from '@hissypad/state/hours'
import { supabase } from '../supabase'
import { signOutOthers } from '../widget'
import { clearShareToken } from '../capture'
import { askText, menu } from './Menu'

export { SITE }

async function share(kind: 'text' | 'json') {
  const hours = kind === 'json' ? await openHours().then((h) => h.store.snapshot(), () => null) : null
  const file = cmdExport(hours)[kind]
  await Share.share({ title: file.name, message: file.body })
}

export function exportMenu() {
  menu('Export', 'Everything this phone holds, through the share sheet: save it to Files, mail it, or paste it anywhere.', [
    { text: 'Plain text', onPress: () => void share('text') },
    { text: 'Everything (JSON)', onPress: () => void share('json') },
    { text: 'Cancel', style: 'cancel' },
  ])
}

// The phone's sign-out, as Account.tsx does it: the watch's and the share sheet's sign-ins go too.
async function signOutHere() {
  signOutOthers()
  await clearShareToken().catch(() => {})
  await supabase?.auth.signOut({ scope: 'local' })
}

export function deleteAccountMenu(email: string | null) {
  const keeps = storeKeepsCharging(useSyncPlan.getState().status)
  menu(
    'Delete account',
    `This deletes ${email ?? 'your account'} and every line, hour and setting in it from the server, for good. There is no undo. This phone is emptied too; other devices keep what they have until signed out.${keeps ? `\n\n${keeps}` : ''}`,
    [
      { text: 'Export first', onPress: exportMenu },
      {
        text: 'Delete…',
        style: 'destructive',
        onPress: () =>
          askText('Delete account', `Type “${DELETE_CONFIRM}” to delete your account for good.`, '', (typed) => {
            if (!deleteConfirmed(typed)) return menu('Not deleted', `Type “${DELETE_CONFIRM}” to confirm.`)
            void cmdDeleteAccount(supabase, signOutHere).then((out) => {
              if (!out.ok) return menu('Nothing was deleted', out.error)
              void Updates.reloadAsync().catch(() => menu('Account deleted', 'Close HissyPad and open it again to start fresh.'))
            })
          }),
      },
      { text: 'Cancel', style: 'cancel' },
    ],
  )
}

export const openPrivacy = () => void Linking.openURL(`${SITE}/privacy.html`)
export const openTerms = () => void Linking.openURL(`${SITE}/terms.html`)
