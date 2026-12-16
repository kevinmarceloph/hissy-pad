// The phone's way to a newer bundle (state's floor.ts asks: before the first sync, and when
// the server has said this build is too old). expo-updates fetches one in the background on
// every launch and uses it on the next; here it is asked now, and the app starts again with
// what it finds. A start that was not asked for only happens early and with no line being
// typed: later than that, the next launch has the update, as before.
import { Platform } from 'react-native'
import * as Updates from 'expo-updates'
import { usePad, type Updater } from '@hissypad/state'
import type { ClientBuild } from '@hissypad/core'

const EARLY_MS = 10_000
const started = Date.now()

export const phoneUpdater: Updater = async ({ must }) => {
  if (__DEV__ || !Updates.isEnabled) return false
  try {
    const found = await Updates.checkForUpdateAsync()
    if (!found.isAvailable) return false
    await Updates.fetchUpdateAsync()
    if (!must && (usePad.getState().editing !== null || Date.now() - started > EARLY_MS)) return false
    await Updates.reloadAsync()
    return true
  } catch {
    return false
  }
}

// The app's version is the runtime version (app.json's policy is appVersion). A development
// build has none, and is held back by no version.
export const phoneBuild = (): ClientBuild => ({
  platform: Platform.OS === 'android' ? 'android' : 'ios',
  native: typeof Updates.runtimeVersion === 'string' && Updates.runtimeVersion ? Updates.runtimeVersion : null,
})
