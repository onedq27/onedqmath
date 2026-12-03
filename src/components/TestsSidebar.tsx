import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { activeTests } from '../lib/api'
import type { ActiveTest, MyState } from '../lib/types'
import MathText from './MathText'

const STATE: Record<MyState, { label: string; action: string }> = {
  not_started: { label: 'Not started', action: 'Start' },
  in_progress: { label: 'In progress', action: 'Continue' },
  finished: { label: 'Finished', action: 'See result' },
}

/** The open tests (at most four), beside the problem list. Shows nothing if they cannot be loaded. */
export default function TestsSidebar() {
  const { session } = useAuth()
  const [tests, setTests] = useState<ActiveTest[] | null>(null)

  useEffect(() => {
    let alive = true
    activeTests()
      .then((rows) => alive && setTests(rows))
      .catch(() => alive && setTests(null))
    return () => {
      alive = false
    }
  }, [session?.user.id])

  if (!tests || (tests.length === 0 && !session)) return null

  return (
    <aside className="tests-side" aria-label="Tests">
      <h2 className="tests-side-title">Tests</h2>
      {tests.length === 0 && <p className="muted">No open tests right now.</p>}
      {tests.map((t) => {
        const state = t.my_state ? STATE[t.my_state] : null
        return (
          <Link
            key={t.id}
            to={session ? `/t/${t.id}` : `/login?mode=signup&next=/t/${t.id}`}
            className={`card test-card${t.my_state === 'finished' ? ' done' : ''}`}
          >
            <span className="test-card-title"><MathText text={t.title} /></span>
            <span className="muted test-card-meta">
              {t.problem_count} problems · {t.duration_minutes} min
            </span>
            <span className="test-card-foot">
              {state && <span className="muted">{state.label}</span>}
              <span className="test-card-go">{state ? state.action : 'Sign up to take it'} →</span>
            </span>
          </Link>
        )
      })}
      {session && <Link to="/tests" className="tests-side-all">All tests and results</Link>}
    </aside>
  )
}
