import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

// Placeholders keep import from throwing; the app shows a configuration notice instead.
export const supabase = createClient(
  isConfigured ? url! : 'http://localhost:54321',
  isConfigured ? anonKey! : 'placeholder-anon-key',
  { auth: { flowType: 'pkce' } },
)
