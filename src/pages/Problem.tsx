import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import MathText from '../components/MathText'
import { ApiError, checkAnswer, figureUrl, getProblem, getSolution } from '../lib/api'
import type { Problem as ProblemData, Solution } from '../lib/types'
import NotFound from './NotFound'

type Load =
  | { state: 'loading' }
  | { state: 'ok'; problem: ProblemData }
  | { state: 'login_required' }
  | { state: 'not_found' }
  | { state: 'error' }

const GENERIC = 'Something went wrong. Try again.'

export default function Problem() {
  const { number: param } = useParams()
  const number = Number(param)
  const { loading: authLoading, session } = useAuth()
  const userId = session?.user.id
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [answer, setAnswer] = useState('')
  const [choiceId, setChoiceId] = useState<number | null>(null)
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<'correct' | 'wrong' | 'error' | null>(null)
  const [solved, setSolved] = useState(false)
  const [solution, setSolution] = useState<Solution | null>(null)
  const [solutionLoading, setSolutionLoading] = useState(false)
  const [solutionError, setSolutionError] = useState(false)

  useEffect(() => {
    if (authLoading) return
    let cancelled = false
    setLoad({ state: 'loading' })
    setResult(null)
    setSolution(null)
    getProblem(number)
      .then((problem) => {
        if (cancelled) return
        setSolved(problem.solved)
        setLoad({ state: 'ok', problem })
      })
      .catch((e: unknown) => {
        if (cancelled) return
        const code = e instanceof ApiError ? e.code : 'unknown'
        setLoad(
          code === 'login_required' || code === 'not_found' ? { state: code } : { state: 'error' },
        )
      })
    return () => {
      cancelled = true
    }
  }, [number, authLoading, userId])

  if (load.state === 'loading') return <div className="page"><p className="muted">Loading...</p></div>
  if (load.state === 'not_found') return <NotFound />
  if (load.state === 'error') return <div className="page"><p className="error">{GENERIC}</p></div>
  if (load.state === 'login_required') {
    return (
      <div className="page stack">
        <Link to="/" className="back-link">← All problems</Link>
        <h1>Problem {number}</h1>
        <p>Sign up to see this problem. It is free.</p>
        <Link to={`/login?mode=signup&next=/p/${number}`} className="btn btn-primary">Sign up to continue</Link>
      </div>
    )
  }

  const { problem } = load
  const isChoice = problem.answer_type === 'choice'
  const value = isChoice ? (choiceId === null ? '' : String(choiceId)) : answer
  const img = figureUrl(problem.image_path)
  const mark = result === 'correct' ? ' is-correct' : result === 'wrong' ? ' is-wrong' : ''

  async function check() {
    setChecking(true)
    setResult(null)
    try {
      const ok = await checkAnswer(number, value)
      setResult(ok ? 'correct' : 'wrong')
      if (ok) setSolved(true)
    } catch {
      setResult('error')
    } finally {
      setChecking(false)
    }
  }

  async function showSolution() {
    setSolutionLoading(true)
    setSolutionError(false)
    try {
      setSolution(await getSolution(number))
    } catch {
      setSolutionError(true)
    } finally {
      setSolutionLoading(false)
    }
  }

  return (
    <div className="page stack">
      <Link to="/" className="back-link">← All problems</Link>
      <div className="row">
        <h1><MathText text={problem.title} /></h1>
        {solved && <span className="badge">Solved</span>}
      </div>
      {img && <img src={img} alt={problem.title} loading="lazy" className="problem-figure" />}
      <p className="problem-statement"><MathText text={problem.statement} /></p>

      <div className="stack">
        {isChoice ? (
          problem.choices.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`choice${choiceId === c.id ? ` selected${mark}` : ''}`}
              aria-pressed={choiceId === c.id}
              onClick={() => {
                setChoiceId(c.id)
                setResult(null)
              }}
            >
              <MathText text={c.text} />
            </button>
          ))
        ) : (
          <div className="field">
            <label htmlFor="answer">Your answer</label>
            <input
              id="answer"
              className={`input${mark}`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={answer}
              onChange={(e) => {
                setAnswer(e.target.value)
                setResult(null)
              }}
            />
          </div>
        )}
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={value.trim() === '' || checking}
            onClick={check}
          >
            Check
          </button>
          {problem.video_url && (
            <a className="btn" href={problem.video_url} target="_blank" rel="noopener noreferrer">
              Watch the video
            </a>
          )}
        </div>
        <div role="status">
          {result === 'correct' && <p className="result-banner ok">Correct</p>}
          {result === 'wrong' && <p className="result-banner bad">Not quite, try again</p>}
          {result === 'error' && <p className="error">{GENERIC}</p>}
        </div>
      </div>

      <div className="stack">
        {!session ? (
          <Link to={`/login?mode=signup&next=/p/${number}`} className="btn btn-ghost">
            Sign up to see the solution
          </Link>
        ) : (
          !solution && (
            <button type="button" className="btn btn-ghost" disabled={solutionLoading} onClick={showSolution}>
              Show solution
            </button>
          )
        )}
        {solutionError && <p className="error">{GENERIC}</p>}
        {solution && (
          <div className="card stack solution">
            <p>Answer: <strong><MathText text={solution.answer} /></strong></p>
            {solution.solution && <p><MathText text={solution.solution} /></p>}
          </div>
        )}
      </div>
    </div>
  )
}
