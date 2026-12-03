import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import * as api from '../lib/api'
import { safeNext } from '../lib/nextPath'
import { supabase } from '../lib/supabase'

type Mode = 'signin' | 'signup'

const NICKNAME = /^[A-Za-z0-9_]{3,20}$/

/** Plain words for the auth errors people actually meet. */
export function authMessage(e: unknown, mode: Mode): string {
  const text = e instanceof Error ? e.message : ''
  const low = text.toLowerCase()
  if (low.includes('invalid login credentials')) return 'Wrong email or password.'
  if (low.includes('already registered')) return 'This email already has an account. Sign in instead.'
  if (low.includes('email not confirmed')) return 'Confirm your email first: open the link we sent you.'
  if (low.includes('rate limit') || low.includes('too many')) return 'Too many tries. Wait a minute and try again.'
  if (low.includes('valid email') || low.includes('invalid format')) return 'That email address does not look right.'
  if (low.includes('failed to fetch') || low.includes('network')) return 'No connection. Check your internet and try again.'
  return text || (mode === 'signin' ? 'Could not sign you in. Try again.' : 'Could not create the account. Try again.')
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  )
}

export default function Login() {
  const { session, signInWithGoogle, signInWithPassword, signUp, refreshProfile } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'signin')
  const [nickname, setNickname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmSent, setConfirmSent] = useState(false)
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to={next} replace />

  const signup = mode === 'signup'

  function pick(m: Mode) {
    setMode(m)
    setError(null)
    setConfirmSent(false)
  }

  async function google() {
    setError(null)
    try {
      await signInWithGoogle(next)
    } catch (e) {
      setError(authMessage(e, mode))
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setConfirmSent(false)
    const nick = nickname.trim()
    if (signup && !NICKNAME.test(nick)) {
      setError('Pick a nickname of 3 to 20 letters, numbers or underscores.')
      return
    }
    if (!email.trim()) {
      setError('Enter your email address.')
      return
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setBusy(true)
    try {
      if (!signup) {
        await signInWithPassword(email.trim(), password)
        return
      }
      await signUp(email.trim(), password)
      // With a session the page redirects; without one the email must be confirmed.
      const { data } = await supabase.auth.getSession()
      if (!data.session) {
        setConfirmSent(true)
        return
      }
      // Save the nickname now. If it is taken, the nickname step that follows asks again.
      await api.setNickname(nick).then(refreshProfile, () => undefined)
    } catch (err) {
      setError(authMessage(err, mode))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page login">
      <div className="card stack">
        <div className="tabs" role="tablist" aria-label="Sign in or create an account">
          <button type="button" role="tab" aria-selected={!signup} className="tab" onClick={() => pick('signin')}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={signup} className="tab" onClick={() => pick('signup')}>
            Create account
          </button>
        </div>
        <div>
          <h1>{signup ? 'Create account' : 'Sign in'}</h1>
          <p className="muted">
            {signup
              ? 'Free. Unlocks every problem, the solutions and the tests.'
              : 'Welcome back. Your solved problems and results are waiting.'}
          </p>
        </div>
        <button type="button" className="btn btn-google" onClick={() => void google()}>
          <GoogleMark />
          Continue with Google
        </button>
        <div className="divider"><span>or with email</span></div>
        <form className="stack" onSubmit={(e) => void submit(e)} noValidate>
          {signup && (
            <label className="field">
              Nickname
              <input
                className="input"
                autoComplete="nickname"
                maxLength={20}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
              />
              <span className="hint">Shown on leaderboards. Letters, numbers and underscores.</span>
            </label>
          )}
          <label className="field">
            Email
            <input
              className="input"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="password-row">
              <input
                id="password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((s) => !s)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            {signup && <span className="hint">At least 8 characters.</span>}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {confirmSent && <p className="success">Check your email to confirm your account.</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {signup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        {!signup && (
          <p className="muted hint">
            Forgot your password? Sign in with Google using the same email, or contact us.
          </p>
        )}
      </div>
    </div>
  )
}
