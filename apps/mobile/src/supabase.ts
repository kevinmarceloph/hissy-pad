// Supabase client for the app, or null when the public env vars are missing (then the app
// is local-only). Session persists in AsyncStorage; the URL polyfill is what supabase-js
// needs on React Native.
import 'react-native-url-polyfill/auto'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { dataHeaders } from '@hissypad/core'

const url = process.env.EXPO_PUBLIC_SUPABASE_URL
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY

export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
        // Every request says which shapes of data this build reads (core's version.ts).
        global: { headers: dataHeaders() },
      })
    : null
