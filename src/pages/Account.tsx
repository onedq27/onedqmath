import { useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import * as api from '../lib/api'
import { nicknameMessage } from './Nickname'

export default function Account() {
  const { session, profile, refreshProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const [value, setValue] = useState(profile?.nickname ?? '')
  const [error, setError] = useState<string | null>(null)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)

  if (!session) return <Navigate to="/login?next=/account" replace />
  if (!profile) return null

  async function rename(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSaved(false)
    try {
      await api.setNickname(value.trim())
      await refreshProfile()
      setSaved(true)
    } catch (err) {
      setError(nicknameMessage(err))
    }
  }

  async function leave() {
    setSignOutError(null)
    try {
      await signOut()
      navigate('/')
    } catch {
      setSignOutError('Could not sign out. Please try again.')
    }
  }

  async function remove() {
    setDeleteError(null)
    try {
      await api.deleteAccount()
    } catch {
      setDeleteError('Could not delete your account. Please try again.')
      return
    }
    // The account is gone; a failing sign-out (invalid session) must not look like a failed delete.
    try {
      await signOut()
    } catch {
      /* ignore */
    }
    navigate('/')
  }

  return (
    <div className="page stack">
      <h1>Account</h1>
      <form className="card stack" onSubmit={(e) => void rename(e)}>
        <label className="field">
          Nickname
          <input className="input" value={value} maxLength={20} onChange={(e) => {
              setValue(e.target.value)
              setSaved(false)
            }} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {saved && <p className="success">Saved.</p>}
        <div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!value.trim() || value.trim() === profile.nickname}
          >
            Save nickname
          </button>
        </div>
      </form>
      <div className="card stack">
        <div>
          <button type="button" className="btn" onClick={() => void leave()}>Sign out</button>
        </div>
        {signOutError && <p className="error" role="alert">{signOutError}</p>}
      </div>
      <div className="card stack">
        <h2>Delete account</h2>
        <p className="muted">This permanently removes your sign-in and takes you off the leaderboards. You cannot get the account back.</p>
        {confirming ? (
          <>
            <label className="field">
              Type your nickname ({profile.nickname}) to confirm
              <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </label>
            {deleteError && <p className="error" role="alert">{deleteError}</p>}
            <div className="row">
              <button
                type="button"
                className="btn account-danger"
                disabled={typed !== profile.nickname}
                onClick={() => void remove()}
              >
                Delete my account
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setConfirming(false)
                  setTyped('')
                  setDeleteError(null)
                }}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <div>
            <button type="button" className="btn account-danger" onClick={() => setConfirming(true)}>
              Delete account
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
