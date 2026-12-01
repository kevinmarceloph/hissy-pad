// Shake to undo. The accelerometer feeds the detector in state/shake.ts; a shake asks
// before it undoes, like the system's own "Undo Typing" (which the withNoShakeToEdit
// plugin turns off, so a shake while typing gets this prompt and not both). A build from
// before expo-sensors was added has no accelerometer module, and shaking simply does
// nothing there.
//
// A screen can take the shake over while it is up (`useShakeAction`): Sort does, so a
// shake takes back the last card the way its Back button does, session and all, rather
// than undoing one step of the store under it.
import { useEffect, useRef } from 'react'
import { Alert, AppState } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import * as Haptics from 'expo-haptics'
import { createShakeDetector, log, redo, undo, usePad } from '@hissypad/state'

type Sub = { remove: () => void }
interface AccelerometerModule {
  setUpdateInterval: (ms: number) => void
  addListener: (fn: (e: { x: number; y: number; z: number }) => void) => Sub
}

// Ask the native side first: on a build without expo-sensors, merely loading the package
// throws from its module scope ("Cannot find native module"), and React Native reports
// that as a fatal error before any try/catch here sees it.
function accelerometer(): AccelerometerModule | null {
  if (!requireOptionalNativeModule('ExponentAccelerometer')) return null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('expo-sensors') as { Accelerometer: AccelerometerModule }).Accelerometer
  } catch {
    return null
  }
}

let asking = false

export interface ShakeAction {
  title: string // the question, "Take back the last card?"
  button: string // the button that does it
  run: () => void
}

// The screen's action, or null when it has none to offer right now (then the shake undoes).
let override: (() => ShakeAction | null) | null = null

// While the calling screen is mounted, a shake asks its `action()` first. Read on each
// shake, so it sees the screen's current state.
export function useShakeAction(action: () => ShakeAction | null, on = true) {
  const ref = useRef(action)
  ref.current = action
  useEffect(() => {
    if (!on) return
    const mine = () => ref.current()
    override = mine
    return () => {
      if (override === mine) override = null
    }
  }, [on])
}

function ask() {
  if (asking) return
  const taken = override?.() ?? null
  if (taken) {
    asking = true
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    const done = () => { asking = false }
    Alert.alert(taken.title, undefined, [
      { text: taken.button, onPress: () => { done(); taken.run() } },
      { text: 'Cancel', style: 'cancel' as const, onPress: done },
    ], { cancelable: true, onDismiss: done })
    return
  }
  const { past, future } = usePad.getState()
  if (past.length === 0 && future.length === 0) return
  asking = true
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
  const done = () => { asking = false }
  Alert.alert(past.length ? 'Undo the last change?' : 'Redo the last change?', undefined, [
    ...(past.length ? [{ text: 'Undo', onPress: () => { done(); undo() } }] : []),
    ...(future.length ? [{ text: 'Redo', onPress: () => { done(); redo() } }] : []),
    { text: 'Cancel', style: 'cancel' as const, onPress: done },
  ], { cancelable: true, onDismiss: done })
}

export function useShakeToUndo() {
  useEffect(() => {
    const acc = accelerometer()
    if (!acc) {
      log('shake', { available: false })
      return
    }
    let sub: Sub | null = null
    const start = () => {
      if (sub) return
      const detect = createShakeDetector()
      try {
        acc.setUpdateInterval(60)
        sub = acc.addListener(({ x, y, z }) => {
          if (detect(x, y, z, Date.now())) {
            log('shake')
            ask()
          }
        })
      } catch {
        sub = null
      }
    }
    const stop = () => {
      sub?.remove()
      sub = null
    }
    // The sensor only runs while the app is in front.
    if (AppState.currentState === 'active') start()
    const app = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()))
    return () => {
      app.remove()
      stop()
    }
  }, [])
}
