// One Supabase client, or null when the env vars are missing (the app then runs local-only).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { dataHeaders } from '@hissypad/core'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabase: SupabaseClient | null =
  // Every request says which shapes of data this build reads (core's version.ts).
  url && key ? createClient(url, key, { global: { headers: dataHeaders() } }) : null
