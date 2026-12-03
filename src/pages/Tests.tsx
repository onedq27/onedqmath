import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { listTests } from '../lib/api'
import type { MyState, TestSummary } from '../lib/types'
import MathText from '../components/MathText'

const STATE_LABEL: Record<MyState, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  finished: 'Finished',
}

function TestList() {
  const [tests, setTests] = useState<TestSummary[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    listTests()
      .then((rows) => alive && setTests(rows))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [])

  if (failed) return <p className="error">Could not load the tests. Try again later.</p>
  if (!tests) return <p className="muted">Loading…</p>
  if (tests.length === 0) return <p className="muted">No tests yet.</p>

  return (
    <div className="stack">
      {tests.map((t) => (
        <div className="card stack" key={t.id}>
          <h2>
            <Link to={`/t/${t.id}`}>
              <MathText text={t.title} />
            </Link>
          </h2>
          {t.description && (
            <p className="muted">
              <MathText text={t.description} />
            </p>
          )}
          <div className="row">
            <span className="badge">{t.problem_count} problems</span>
            <span className="badge">{t.duration_minutes} min</span>
            {t.status === 'closed' && <span className="badge">Closed</span>}
            <span className="muted">{STATE_LABEL[t.my_state]}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

export default function Tests() {
  const { loading, session } = useAuth()
  const location = useLocation()
  if (loading) return <div className="page"><p className="muted">Loading…</p></div>
  if (!session) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }
  return (
    <div className="page stack">
      <h1>Tests</h1>
      <TestList />
    </div>
  )
}
