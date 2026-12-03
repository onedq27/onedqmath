import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import * as api from '../lib/api'
import type { CatalogRow } from '../lib/types'
import { nicknameMessage } from './Nickname'

export default function Account() {
  const { session, profile, refreshProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const [value, setValue] = useState(profile?.nickname ?? '')
  const [error, setError] = useState<string | null>(null)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [rows, setRows] = useState<CatalogRow[] | null>(null)
  const userId = session?.user.id

  // Progress is a nicety: if it cannot be loaded the card is simply not shown.
  useEffect(() => {
    if (!userId) return
    let alive = true
    api.catalog().then((r) => alive && setRows(r), () => undefined)
    return () => {
      alive = false
    }
  }, [userId])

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
      setEditing(false)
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

  const email = session.user.email
  const solved = rows?.filter((r) => r.solved).length ?? 0

  return (
    <div className="page stack account">
      <Link to="/" className="back-link">← All problems</Link>
      <div className="card account-head">
        <span className="avatar" aria-hidden="true">{profile.nickname.charAt(0).toUpperCase()}</span>
        {editing ? (
          <form className="account-who stack" onSubmit={(e) => void rename(e)}>
            <input
              className="input"
              aria-label="Nickname"
              autoFocus
              value={value}
              maxLength={20}
              onChange={(e) => setValue(e.target.value)}
            />
            <span className="hint">Shown on leaderboards. 3 to 20 letters, numbers or underscores.</span>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="row">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!value.trim() || value.trim() === profile.nickname}
              >
                Save nickname
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setEditing(false)
                  setValue(profile.nickname)
                  setError(null)
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="account-who">
              <div className="account-name">
                <h1>{profile.nickname}</h1>
                <button
                  type="button"
                  className="edit-link"
                  onClick={() => {
                    setEditing(true)
                    setSaved(false)
                  }}
                >
                  Edit nickname
                </button>
              </div>
              {email && <p className="muted">{email}</p>}
              {saved && <p className="success">Nickname saved.</p>}
            </div>
            <button type="button" className="btn" onClick={() => void leave()}>Sign out</button>
          </>
        )}
      </div>
      {signOutError && <p className="error" role="alert">{signOutError}</p>}

      {rows && rows.length > 0 && (
        <div className="card stack">
          <h2>Your progress</h2>
          <div className="progress">
            <div className="progress-text">
              <span>Problems solved</span>
              <span><strong>{solved}</strong> of {rows.length}</span>
            </div>
            <div className="progress-track" aria-hidden="true">
              <div className="progress-fill" style={{ width: `${(solved / rows.length) * 100}%` }} />
            </div>
          </div>
          <div className="row">
            <Link to="/" className="btn btn-primary">{solved === rows.length ? 'Back to the problems' : 'Keep solving'}</Link>
            <Link to="/tests" className="btn">My tests and results</Link>
          </div>
        </div>
      )}

      {confirming ? (
        <div className="card stack account-delete">
          <h2>Delete account</h2>
          <p className="muted">This permanently removes your sign-in and takes you off the leaderboards. You cannot get the account back.</p>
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
        </div>
      ) : (
        <button type="button" className="link-danger" onClick={() => setConfirming(true)}>
          Delete account
        </button>
      )}
    </div>
  )
}
