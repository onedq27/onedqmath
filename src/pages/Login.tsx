import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { safeNext } from '../lib/nextPath'
import { supabase } from '../lib/supabase'

export default function Login() {
  const { session, signInWithGoogle, signInWithPassword, signUp } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const [mode, setMode] = useState<'signin' | 'signup'>(params.get('mode') === 'signup' ? 'signup' : 'signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmSent, setConfirmSent] = useState(false)
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to={next} replace />

  const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong.')

  async function google() {
    setError(null)
    try {
      await signInWithGoogle(next)
    } catch (e) {
      setError(message(e))
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setConfirmSent(false)
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    setBusy(true)
    try {
      if (mode === 'signin') {
        await signInWithPassword(email.trim(), password)
      } else {
        await signUp(email.trim(), password)
        // With a session the page redirects; without one the email must be confirmed.
        const { data } = await supabase.auth.getSession()
        if (!data.session) setConfirmSent(true)
      }
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }

  const signup = mode === 'signup'
  return (
    <div className="page login">
      <div className="card stack">
        <h1>{signup ? 'Create account' : 'Sign in'}</h1>
        <button type="button" className="btn" onClick={() => void google()}>
          Continue with Google
        </button>
        <form className="stack" onSubmit={(e) => void submit(e)} noValidate>
          <label className="field">
            Email
            <input
              className="input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="field">
            Password
            <input
              className="input"
              type="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          {confirmSent && <p className="success">Check your email to confirm your account.</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {signup ? 'Create account' : 'Sign in'}
          </button>
        </form>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            setMode(signup ? 'signin' : 'signup')
            setError(null)
            setConfirmSent(false)
          }}
        >
          {signup ? 'Have an account? Sign in' : 'New here? Create account'}
        </button>
        <p className="muted">
          Forgot your password? Sign in with Google using the same email, or contact us.
        </p>
      </div>
    </div>
  )
}
