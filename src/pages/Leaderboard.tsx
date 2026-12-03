import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { leaderboard } from '../lib/api'
import { formatDuration } from '../lib/format'
import type { LeaderboardRow } from '../lib/types'

function Board({ testId }: { testId: number }) {
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setRows(await leaderboard(testId))
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }, [testId])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="page stack">
      <h1>Leaderboard</h1>
      <div className="row">
        <button className="btn btn-ghost" onClick={() => void load()} disabled={busy}>
          Refresh
        </button>
        <Link to={`/t/${testId}`}>Back to the test</Link>
      </div>
      {failed && <p className="error">Could not load the leaderboard.</p>}
      {!rows && !failed && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="muted">No results yet.</p>}
      {rows && rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Nickname</th>
                <th>Score</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={r.is_me ? 'lb-me' : undefined}>
                  <td>{r.rank}</td>
                  <td>{r.nickname}</td>
                  <td>{r.score}</td>
                  <td>{formatDuration(r.duration_seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function Leaderboard() {
  const { loading, session } = useAuth()
  const location = useLocation()
  const { id } = useParams()
  const testId = Number(id)
  if (loading) return <div className="page"><p className="muted">Loading…</p></div>
  if (!session) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }
  if (!Number.isInteger(testId)) return <div className="page"><p className="error">Test not found.</p></div>
  return <Board testId={testId} />
}
