import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { storeNext } from '../lib/nextPath'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

interface AuthValue {
  loading: boolean
  session: Session | null
  profile: Profile | null
  /** True when loading the profile failed; profile is then null but a row may exist. */
  profileError: boolean
  /** next: the page to return to once signed in (and, for a new user, once the nickname is set). */
  signInWithGoogle: (next?: string) => Promise<void>
  signInWithPassword: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

// No '#' here: the return page travels in sessionStorage (see lib/nextPath).
const redirectTo = () => window.location.origin + import.meta.env.BASE_URL

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('nickname,is_admin')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  return data ? { nickname: data.nickname, isAdmin: data.is_admin } : null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initialized, setInitialized] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [loaded, setLoaded] = useState<{
    userId: string
    profile: Profile | null
    error: boolean
  } | null>(null)
  // Only the latest profile request may write state.
  const requestId = useRef(0)

  useEffect(() => {
    // INITIAL_SESSION delivers the stored session; later events follow it.
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setInitialized(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.id

  const loadProfile = useCallback(async (id: string) => {
    const mine = ++requestId.current
    try {
      const profile = await fetchProfile(id)
      if (mine === requestId.current) setLoaded({ userId: id, profile, error: false })
    } catch {
      if (mine === requestId.current) setLoaded({ userId: id, profile: null, error: true })
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    void loadProfile(userId)
    return () => {
      requestId.current++
    }
  }, [userId, loadProfile])

  // Asks the auth client who is signed in, so a caller that got this function before
  // signing up (the login page) still refreshes the new user's profile.
  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    const id = data.session?.user.id ?? userId
    if (id) await loadProfile(id)
  }, [userId, loadProfile])

  const current = userId && loaded?.userId === userId ? loaded : null
  const loading = !initialized || (userId !== undefined && current === null)
  const profile = current?.profile ?? null
  const profileError = current?.error ?? false

  const value = useMemo<AuthValue>(
    () => ({
      loading,
      session,
      profile,
      profileError,
      refreshProfile,
      async signInWithGoogle(next) {
        storeNext(next ?? null)
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: redirectTo() },
        })
        if (error) throw error
      },
      async signInWithPassword(email, password) {
        storeNext(null) // the login page itself returns to next; drop a path left by an abandoned Google sign-in
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      },
      async signUp(email, password) {
        storeNext(null)
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: redirectTo() },
        })
        if (error) throw error
      },
      async signOut() {
        const { error } = await supabase.auth.signOut()
        if (error) throw error
      },
    }),
    [loading, session, profile, profileError, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
