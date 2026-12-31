import { useEffect, useState } from 'react'
import { Alert } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as Linking from 'expo-linking'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { loadPad, useGate, usePad } from '@hissypad/state'
import { setupApp } from './src/setup'
import { Pad } from './src/ui/Pad'
import { Joining } from './src/ui/Joining'
import { UpdateNeeded } from './src/ui/UpdateNeeded'
import { MenuHost } from './src/ui/Menu'
import { DevicesHost } from './src/ui/Devices'
import { ShareShotHost } from './src/ui/ShareShot'
import { completeAuthFromUrl } from './src/ui/Account'
import { useTheme } from './src/theme'
import { useShakeToUndo } from './src/shake'
import { handleWidgetUrl, useWidgetBridge } from './src/widget'
import { handleShareUrl, useShareIntake } from './src/capture'

function report(msg: string | null) {
  if (msg && msg !== 'Signed in.') Alert.alert('Sign in', msg)
}

export default function App() {
  const theme = useTheme()
  const [ready, setReady] = useState(false)
  // A sign-in that has not read the account yet draws nothing else (Kevin, 2026-12-12).
  const joining = usePad((st) => st.joining)
  // A build the server has said is too old draws that and nothing else (state's floor.ts).
  const block = useGate((st) => st.block)
  useShakeToUndo()
  useWidgetBridge(ready)
  useShareIntake(ready)
  useEffect(() => {
    void (async () => {
      await setupApp()
      await loadPad()
      setReady(true)
      const initial = await Linking.getInitialURL()
      if (initial && !handleShareUrl(initial) && !handleWidgetUrl(initial)) report(await completeAuthFromUrl(initial))
    })()
    const sub = Linking.addEventListener('url', (e) => {
      if (!handleShareUrl(e.url) && !handleWidgetUrl(e.url)) void completeAuthFromUrl(e.url).then(report)
    })
    return () => sub.remove()
  }, [])
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.paper }}>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
          <StatusBar style="auto" />
          {ready && (block ? <UpdateNeeded block={block} /> : joining ? <Joining /> : <Pad />)}
          <DevicesHost />
          <MenuHost />
          <ShareShotHost />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
