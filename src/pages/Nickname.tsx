import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import * as api from '../lib/api'

export function nicknameMessage(e: unknown): string {
  if (e instanceof api.ApiError) {
    if (e.code === 'nickname_taken') return 'That nickname is already taken.'
    if (e.code === 'nickname_invalid') return 'Use 3 to 20 letters, numbers or underscores.'
  }
  return 'Something went wrong. Please try again.'
}

export default function Nickname() {
  const { refreshProfile, signOut } = useAuth()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await api.setNickname(value.trim())
      await refreshProfile()
    } catch (err) {
      setError(nicknameMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <form className="card stack" onSubmit={(e) => void submit(e)}>
        <h1>Choose a nickname</h1>
        <p className="muted">Your nickname is shown on the leaderboards. Pick one you are happy to share.</p>
        <label className="field">
          Nickname
          <input
            className="input"
            value={value}
            maxLength={20}
            autoComplete="nickname"
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={busy || !value.trim()}>
            Save
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </form>
    </div>
  )
}
