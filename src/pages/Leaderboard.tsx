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

  const me = rows?.find((r) => r.is_me)
  const medal = (rank: number) => (rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : null)

  return (
    <div className="page stack board">
      <Link to={`/t/${testId}`} className="back-link">← Back to the test</Link>
      <div className="row admin-head">
        <h1>Leaderboard</h1>
        <button className="btn btn-ghost" onClick={() => void load()} disabled={busy}>
          Refresh
        </button>
      </div>
      {failed && <p className="error">Could not load the leaderboard.</p>}
      {!rows && !failed && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="muted">No results yet.</p>}
      {rows && me && (
        <div className="card board-me">
          <span className="board-me-rank">#{me.rank}</span>
          <span>
            <strong>Your place</strong>
            <span className="muted"> of {rows.length} · score {me.score} · {formatDuration(me.duration_seconds)}</span>
          </span>
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="card board-card" style={{ overflowX: 'auto' }}>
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
                  <td className="board-rank">
                    {medal(r.rank) ? <span role="img" aria-label={`Rank ${r.rank}`}>{medal(r.rank)}</span> : r.rank}
                  </td>
                  <td>
                    {r.nickname}
                    {r.is_me && <span className="badge board-you">You</span>}
                  </td>
                  <td><strong>{r.score}</strong></td>
                  <td className="board-time">{formatDuration(r.duration_seconds)}</td>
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
