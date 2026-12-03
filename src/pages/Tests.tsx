import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { listTests } from '../lib/api'
import type { MyState, TestSummary } from '../lib/types'
import MathText from '../components/MathText'

const STATE: Record<MyState, { label: string; action: string }> = {
  not_started: { label: 'Not started', action: 'Start' },
  in_progress: { label: 'In progress', action: 'Continue' },
  finished: { label: 'Finished', action: 'See result' },
}

function TestCard({ t }: { t: TestSummary }) {
  const closed = t.status === 'closed'
  const state = STATE[t.my_state]
  const missed = closed && t.my_state === 'not_started'
  return (
    <div className={`card stack tests-card${t.my_state === 'finished' ? ' done' : ''}${closed ? ' closed' : ''}`}>
      <div className="tests-card-head">
        <h2>
          <Link to={`/t/${t.id}`}>
            <MathText text={t.title} />
          </Link>
        </h2>
        <span className="badge" data-state={closed ? 'closed' : t.my_state}>{closed ? 'Closed' : state.label}</span>
      </div>
      {t.description && (
        <p className="muted">
          <MathText text={t.description} />
        </p>
      )}
      <p className="muted tests-card-meta">
        {t.problem_count} problems · {t.duration_minutes} min
        {closed && t.my_state !== 'not_started' && ` · ${state.label}`}
      </p>
      <div className="row">
        {!missed && (
          <Link to={`/t/${t.id}`} className={`btn${t.my_state === 'finished' || closed ? '' : ' btn-primary'}`}>
            {closed ? 'See result' : state.action}
          </Link>
        )}
        <Link to={`/t/${t.id}/leaderboard`} className="btn btn-ghost">Leaderboard</Link>
      </div>
    </div>
  )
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

  const open = tests.filter((t) => t.status !== 'closed')
  const closed = tests.filter((t) => t.status === 'closed')
  return (
    <div className="stack">
      {open.length > 0 && (
        <section className="stack">
          <h2 className="section-label">Open now</h2>
          <div className="tests-grid">{open.map((t) => <TestCard key={t.id} t={t} />)}</div>
        </section>
      )}
      {closed.length > 0 && (
        <section className="stack">
          <h2 className="section-label">Closed</h2>
          <div className="tests-grid">{closed.map((t) => <TestCard key={t.id} t={t} />)}</div>
        </section>
      )}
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
      <Link to="/" className="back-link">← All problems</Link>
      <h1>Tests</h1>
      <TestList />
    </div>
  )
}
