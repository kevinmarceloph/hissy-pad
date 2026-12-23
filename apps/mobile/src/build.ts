// Which build and which update this phone runs, for the foot of the menu screen (core's
// build.ts has the words). The app's version is the runtime version (app.json's policy is
// appVersion), so nothing native is needed for it. The commit is in an update's manifest
// (app.config.js puts it in `extra`); the bundle a build came with does not say its own.
import { Platform } from 'react-native'
import * as Updates from 'expo-updates'
import { buildLines, type BuildCheck, type BuildInfo } from '@hissypad/core'

type Extra = { expoClient?: { extra?: { commit?: unknown } } }

export function buildInfo(): BuildInfo {
  const os = Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : Platform.OS
  const version = Updates.runtimeVersion
  const extra = (Updates.manifest as { extra?: Extra }).extra
  const commit = extra?.expoClient?.extra?.commit
  return {
    app: version ? `Version ${version} for ${os}` : `Development build for ${os}`,
    commit: typeof commit === 'string' && commit ? commit : null,
    built: Updates.createdAt ? Updates.createdAt.getTime() : null,
    update: Updates.isEmbeddedLaunch || !Updates.updateId ? null : { id: Updates.updateId, channel: Updates.channel },
  }
}

export const when = (ms: number): string =>
  new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const buildWords = (): string[] => buildLines(buildInfo(), when)

// Is there a newer update on this build's channel? Not asked in a development build, which
// takes its bundle from Metro.
export const canCheck = (): boolean => !__DEV__ && Updates.isEnabled

export async function checkBuild(): Promise<BuildCheck> {
  try {
    return (await Updates.checkForUpdateAsync()).isAvailable ? 'newer' : 'current'
  } catch {
    return 'failed'
  }
}

// Fetch it and start the app again with it. False when it did not come through.
export async function applyUpdate(): Promise<boolean> {
  try {
    await Updates.fetchUpdateAsync()
    await Updates.reloadAsync()
    return true
  } catch {
    return false
  }
}
