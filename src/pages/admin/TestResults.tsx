import { Link, useParams } from 'react-router-dom'
import { loadResults } from '../../lib/adminApi'
import { formatDuration } from '../../lib/format'
import { useLoad } from './useLoad'

export default function TestResults() {
  const testId = Number(useParams().id)
  const results = useLoad(() => loadResults(testId), [testId])
  const r = results.data

  return (
    <div className="stack">
      <div className="row admin-head">
        <h1>Results{r ? `: ${r.title}` : ''}</h1>
        <div className="row">
          <button className="btn btn-ghost" onClick={results.reload}>Refresh</button>
          <Link to="/admin/tests" className="btn btn-ghost">Back to tests</Link>
        </div>
      </div>
      {results.loading && <p className="muted">Loading...</p>}
      {results.error && <p className="error" role="alert">{results.error}</p>}

      {r && (
        <>
          <section className="stack">
            <h2>Leaderboard</h2>
            {r.leaderboard.length === 0 ? (
              <p className="muted">Nobody has finished yet.</p>
            ) : (
              <div className="card table-card" style={{ overflowX: 'auto' }}>
                <table className="table">
                  <thead><tr><th>Rank</th><th>Nickname</th><th>Score</th><th>Time</th></tr></thead>
                  <tbody>
                    {r.leaderboard.map((row) => (
                      <tr key={`${row.rank}-${row.nickname}`}>
                        <td>{row.rank}</td><td>{row.nickname}</td><td>{row.score}</td><td>{formatDuration(row.duration_seconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="stack">
            <h2>Answers</h2>
            {r.participants.length === 0 ? (
              <p className="muted">Nobody has started this test.</p>
            ) : (
              <div className="card table-card" style={{ overflowX: 'auto' }}>
                <table className="table admin-grid">
                  <thead>
                    <tr>
                      <th>Participant</th>
                      {r.problems.map((p) => <th key={p.id} title={p.title}>#{p.number}</th>)}
                      <th>Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.participants.map((a) => (
                      <tr key={a.attemptId}>
                        <td>{a.nickname}</td>
                        {a.running ? (
                          <td colSpan={r.problems.length + 1}><span className="badge">in progress</span></td>
                        ) : (
                          <>
                            {r.problems.map((p) => {
                              const m = a.marks[p.id]
                              return (
                                <td key={p.id}>
                                  {m === undefined ? (
                                    <span className="muted">-</span>
                                  ) : (
                                    <span className={`mark ${m ? 'ok' : 'bad'}`} title={m ? 'Right' : 'Wrong'}>
                                      <span className="sr-only">{m ? 'Right' : 'Wrong'}</span>
                                    </span>
                                  )}
                                </td>
                              )
                            })}
                            <td><strong>{a.score ?? 0}</strong></td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
