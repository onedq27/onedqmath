import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { ApiError, getAttempt, listTests, saveAnswer, startTest, submitTest, testResult, figureUrl } from '../lib/api'
import { formatDuration, secondsLeft } from '../lib/format'
import type { Attempt, TestResult, TestSummary } from '../lib/types'
import MathText from '../components/MathText'

type Phase =
  | 'loading'
  | 'intro'
  | 'closed'
  | 'missing'
  | 'running'
  | 'finishing'
  | 'submit_failed'
  | 'result'
  | 'error'

type SaveStatus = 'saving' | 'saved' | 'error'

const SAVE_DELAY_MS = 800

const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : 'unknown')

function ResultView({ testId, result }: { testId: number; result: TestResult }) {
  return (
    <div className="stack">
      <Link to="/" className="back-link">← All problems</Link>
      <h1>Result</h1>
      <div className="card result-hero">
        <p className="stat">
          Score: <strong>{result.score}</strong> of {result.total}
        </p>
        <p className="stat">
          Time: <strong>{formatDuration(result.duration_seconds)}</strong>
        </p>
        <Link to={`/t/${testId}/leaderboard`} className="btn btn-primary">Leaderboard</Link>
      </div>
      {!result.revealed && (
        <p className="muted note">Which answers were right, and the solutions, appear when the test closes.</p>
      )}
      {result.items.map((item) => {
        const img = figureUrl(item.image_path ?? null)
        return (
        <div
          className={`card stack test-item${result.revealed ? (item.is_correct ? ' right' : ' wrong') : ''}`}
          key={item.position}
        >
          <div className="test-item-head">
            <span className="test-num">{item.position}</span>
            {img && <img className="test-item-thumb" src={img} alt={`Picture of problem ${item.position}`} loading="lazy" />}
            <strong className="test-item-title">
              <MathText text={item.title} />
            </strong>
            {result.revealed && (
              <span className={`pill ${item.is_correct ? 'result-ok' : 'result-bad'}`}>
                {item.is_correct ? 'Right' : 'Wrong'}
              </span>
            )}
          </div>
          <p className="muted">
            Your answer: {item.my_answer ? <MathText text={item.my_answer} /> : 'No answer'}
          </p>
          {result.revealed && (
            <>
              {item.statement != null && <MathText text={item.statement} />}
              {item.correct_answer != null && (
                <p>
                  Correct answer: <MathText text={item.correct_answer} />
                </p>
              )}
              {item.solution != null && <MathText text={item.solution} />}
            </>
          )}
        </div>
        )
      })}
    </div>
  )
}

function TestRun({ testId }: { testId: number }) {
  const [phase, setPhase] = useState<Phase>('loading')
  const [summary, setSummary] = useState<TestSummary | null>(null)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [fetchedAt, setFetchedAt] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [status, setStatus] = useState<Record<number, SaveStatus>>({})
  const [result, setResult] = useState<TestResult | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const answersRef = useRef<Record<number, string>>({})
  const savedRef = useRef<Record<number, string>>({})
  const inflight = useRef(new Map<number, Promise<void>>())
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  const finishing = useRef(false)

  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t))
    timers.current.clear()
  }

  /** Sends every answer still waiting for its debounce now, without waiting for the replies. */
  const flushPending = useCallback(() => {
    const pending = [...timers.current.keys()]
    clearTimers()
    for (const problemId of pending) {
      const value = answersRef.current[problemId] ?? ''
      if (value === (savedRef.current[problemId] ?? '')) continue
      saveAnswer(testId, problemId, value).then(
        () => {
          savedRef.current[problemId] = value
          if ((answersRef.current[problemId] ?? '') === value) {
            setStatus((st) => ({ ...st, [problemId]: 'saved' }))
          }
        },
        () => {},
      )
    }
  }, [testId])

  const showResult = useCallback(async () => {
    setResult(await testResult(testId))
    setPhase('result')
  }, [testId])

  const load = useCallback(async () => {
    try {
      const a = await getAttempt(testId)
      if (a.finished) {
        await showResult()
        return
      }
      const saved: Record<number, string> = {}
      for (const row of a.answers ?? []) saved[row.problem_id] = row.answer ?? ''
      answersRef.current = { ...saved }
      savedRef.current = { ...saved }
      setAnswers(saved)
      setStatus({})
      setAttempt(a)
      setFetchedAt(Date.now())
      setNow(Date.now())
      setPhase('running')
    } catch (e) {
      if (codeOf(e) !== 'not_started') {
        setMessage('Could not load the test. Try again later.')
        setPhase('error')
        return
      }
      try {
        const found = (await listTests()).find((t) => t.id === testId) ?? null
        setSummary(found)
        setPhase(!found ? 'missing' : found.status === 'published' ? 'intro' : 'closed')
      } catch {
        setMessage('Could not load the test. Try again later.')
        setPhase('error')
      }
    }
  }, [testId, showResult])

  useEffect(() => {
    void load()
    const t = timers.current
    return () => {
      t.forEach((x) => clearTimeout(x))
      t.clear()
    }
  }, [load])

  const finish = useCallback(async () => {
    if (finishing.current) return
    finishing.current = true
    flushPending()
    setPhase('finishing')
    try {
      try {
        await submitTest(testId)
      } catch (e) {
        if (codeOf(e) !== 'time_up') throw e
      }
      await showResult()
    } catch {
      finishing.current = false
      setMessage('Could not submit. Check your connection and try again.')
      setPhase('submit_failed')
    }
  }, [testId, showResult, flushPending])

  const save = useCallback(
    (problemId: number): Promise<void> => {
      const prev = inflight.current.get(problemId) ?? Promise.resolve()
      const run = async () => {
        if (finishing.current) return
        const value = answersRef.current[problemId] ?? ''
        if (value === (savedRef.current[problemId] ?? '')) return
        setStatus((s) => ({ ...s, [problemId]: 'saving' }))
        try {
          await saveAnswer(testId, problemId, value)
          savedRef.current[problemId] = value
          if ((answersRef.current[problemId] ?? '') === value) {
            setStatus((s) => ({ ...s, [problemId]: 'saved' }))
          }
        } catch (e) {
          if (codeOf(e) === 'time_up') void finish()
          else setStatus((s) => ({ ...s, [problemId]: 'error' }))
        }
      }
      const p = prev.then(run)
      inflight.current.set(problemId, p)
      return p
    },
    [testId, finish],
  )

  const change = (problemId: number, value: string, immediate: boolean) => {
    answersRef.current[problemId] = value
    setAnswers((a) => ({ ...a, [problemId]: value }))
    const old = timers.current.get(problemId)
    if (old) clearTimeout(old)
    timers.current.delete(problemId)
    if (immediate) {
      void save(problemId)
    } else {
      timers.current.set(
        problemId,
        setTimeout(() => {
          timers.current.delete(problemId)
          void save(problemId)
        }, SAVE_DELAY_MS),
      )
    }
  }

  const blur = (problemId: number) => {
    const t = timers.current.get(problemId)
    if (t) clearTimeout(t)
    timers.current.delete(problemId)
    void save(problemId)
  }

  // Clock: recompute from Date.now() every second (background tabs throttle timers).
  useEffect(() => {
    if (phase !== 'running') return
    const tick = () => setNow(Date.now())
    const id = setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [phase])

  // Leaving the page (tab closed, app switched on a phone): send what is still waiting.
  useEffect(() => {
    if (phase !== 'running') return
    window.addEventListener('pagehide', flushPending)
    return () => window.removeEventListener('pagehide', flushPending)
  }, [phase, flushPending])

  const left = attempt ? secondsLeft(attempt.deadline, attempt.server_now, fetchedAt, now) : 0

  useEffect(() => {
    if (phase === 'running' && attempt && left === 0) void finish()
  }, [phase, attempt, left, finish])

  const start = async () => {
    setMessage('')
    // the same flag asks "submit?" on the running page: it must not carry over from "start now?"
    setConfirming(false)
    try {
      await startTest(testId)
    } catch (e) {
      const code = codeOf(e)
      if (code === 'test_not_open') {
        setPhase('closed')
        return
      }
      if (code !== 'already_started') {
        setMessage('Could not start the test. Try again.')
        return
      }
    }
    setPhase('loading')
    await load()
  }

  const submit = async () => {
    setConfirming(false)
    setMessage('')
    setSubmitting(true)
    clearTimers()
    for (const p of attempt?.problems ?? []) void save(p.problem_id)
    await Promise.all([...inflight.current.values()])
    setSubmitting(false)
    if (finishing.current) return
    const unsaved = (attempt?.problems ?? []).some(
      (p) => (answersRef.current[p.problem_id] ?? '') !== (savedRef.current[p.problem_id] ?? ''),
    )
    if (unsaved) {
      setMessage('Some answers are not saved. Press Submit to try again.')
      return
    }
    await finish()
  }

  if (phase === 'loading') return <p className="muted">Loading…</p>
  if (phase === 'error') return <p className="error">{message}</p>
  if (phase === 'missing') return <p className="error">Test not found.</p>
  if (phase === 'closed') {
    return (
      <div className="stack">
        <Link to="/" className="back-link">← All problems</Link>
        <h1>{summary?.title ?? 'Test'}</h1>
        <div className="card stack">
          <p>This test is closed.</p>
          <div>
            <Link to={`/t/${testId}/leaderboard`} className="btn btn-primary">Leaderboard</Link>
          </div>
        </div>
      </div>
    )
  }
  if (phase === 'result' && result) return <ResultView testId={testId} result={result} />
  if (phase === 'finishing') return <p className="muted">Submitting…</p>
  if (phase === 'submit_failed') {
    return (
      <div className="stack">
        <p className="error">{message}</p>
        <button className="btn btn-primary" onClick={() => void finish()}>
          Try again
        </button>
      </div>
    )
  }

  if (phase === 'intro') {
    return (
      <div className="stack test-intro">
        <Link to="/" className="back-link">← All problems</Link>
        <div className="card stack">
          <h1>
            <MathText text={summary?.title ?? 'Test'} />
          </h1>
          {summary?.description && (
            <p className="muted">
              <MathText text={summary.description} />
            </p>
          )}
          <div className="stat-tiles">
            <div className="stat-tile"><strong>{summary?.problem_count}</strong><span>problems</span></div>
            <div className="stat-tile"><strong>{summary?.duration_minutes}</strong><span>minutes</span></div>
            <div className="stat-tile"><strong>1</strong><span>attempt</span></div>
          </div>
          <p className="muted">The clock starts when you press Start and does not stop. Your answers are saved as you go.</p>
          {confirming ? (
            <div className="row">
              <span>Start now?</span>
              <button className="btn btn-primary" onClick={() => void start()}>
                Yes, start
              </button>
              <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="row">
              <button className="btn btn-primary btn-lg" onClick={() => setConfirming(true)}>
                Start
              </button>
              <Link to={`/t/${testId}/leaderboard`} className="btn btn-ghost">Leaderboard</Link>
            </div>
          )}
          {message && <p className="error">{message}</p>}
        </div>
      </div>
    )
  }

  // running
  const problems = [...(attempt?.problems ?? [])].sort((a, b) => a.position - b.position)
  const answered = problems.filter((p) => (answers[p.problem_id] ?? '').trim() !== '').length
  return (
    <div className="stack">
      <div className="test-bar">
        <div className={`countdown${left <= 60 ? ' low' : ''}`} role="timer" aria-label="Time left">
          {formatDuration(left)}
        </div>
        <span className="muted test-bar-count">{answered} of {problems.length} answered</span>
        <div className="progress-track test-bar-track" aria-hidden="true">
          <div className="progress-fill still" style={{ width: `${problems.length ? (answered / problems.length) * 100 : 0}%` }} />
        </div>
      </div>
      {problems.map((p) => {
        const value = answers[p.problem_id] ?? ''
        const st = status[p.problem_id]
        const img = figureUrl(p.image_path)
        return (
          <div className="card stack test-item" key={p.problem_id}>
            <div className="test-item-head">
              <span className={`test-num${value.trim() !== '' ? ' filled' : ''}`}>{p.position}</span>
              <strong className="test-item-title">
                <MathText text={p.title} />
              </strong>
            </div>
            <MathText text={p.statement} />
            {img && <img className="problem-figure" src={img} alt="" />}
            {p.answer_type === 'choice' ? (
              <div className="stack">
                {p.choices.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`choice${value === String(c.id) ? ' selected' : ''}`}
                    aria-pressed={value === String(c.id)}
                    disabled={submitting}
                    onClick={() => change(p.problem_id, String(c.id), true)}
                  >
                    <MathText text={c.text} />
                  </button>
                ))}
              </div>
            ) : (
              <input
                className="input"
                inputMode="decimal"
                maxLength={100}
                aria-label={`Answer to problem ${p.position}`}
                value={value}
                onChange={(e) => change(p.problem_id, e.target.value, false)}
                onBlur={() => blur(p.problem_id)}
                disabled={submitting}
              />
            )}
            <span className={`save-mark ${st === 'error' ? 'error' : 'muted'}`}>
              {st === 'saving' && 'Saving…'}
              {st === 'saved' && 'Saved'}
              {st === 'error' && (
                <>
                  Not saved —{' '}
                  <button type="button" className="btn btn-ghost" onClick={() => void save(p.problem_id)}>
                    retry
                  </button>
                </>
              )}
            </span>
          </div>
        )
      })}
      {message && <p className="error">{message}</p>}
      {confirming ? (
        <div className="card row">
          <span>Submit your answers? You cannot change them afterwards.</span>
          <button className="btn btn-primary" onClick={() => void submit()}>
            Yes, submit
          </button>
          <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div>
          <button className="btn btn-primary btn-lg" onClick={() => setConfirming(true)} disabled={submitting}>
            Submit
          </button>
          {submitting && <span className="muted"> Submitting…</span>}
        </div>
      )}
    </div>
  )
}

export default function TestPage() {
  const { loading, session } = useAuth()
  const location = useLocation()
  const { id } = useParams()
  const testId = Number(id)
  if (loading) return <div className="page"><p className="muted">Loading…</p></div>
  if (!session) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  }
  if (!Number.isInteger(testId)) return <div className="page"><p className="error">Test not found.</p></div>
  return (
    <div className="page">
      <TestRun key={testId} testId={testId} />
    </div>
  )
}
