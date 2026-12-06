import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import MathText from '../components/MathText'
import { ApiError, catalog, checkAnswer, figureUrl, getProblem, getSolution } from '../lib/api'
import { fetchLevels, fetchTopics, type TaxonomyItem } from '../lib/taxonomy'
import type { CatalogRow, Problem as ProblemData, Solution } from '../lib/types'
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
  // Names for the level and topics line. The page works without them.
  const [names, setNames] = useState<{ levels: TaxonomyItem[]; topics: TaxonomyItem[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchLevels(), fetchTopics()])
      .then(([levels, topics]) => {
        if (!cancelled) setNames({ levels, topics })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // The published problems in order, for the previous and next links. The page works without them.
  const [list, setList] = useState<CatalogRow[] | null>(null)

  useEffect(() => {
    if (authLoading) return
    let cancelled = false
    catalog()
      .then((rows) => {
        if (!cancelled) setList(rows)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [authLoading, userId])

  useEffect(() => {
    if (authLoading) return
    let cancelled = false
    setLoad({ state: 'loading' })
    setResult(null)
    setSolution(null)
    setSolutionError(false)
    setAnswer('')
    setChoiceId(null)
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

  const at = list?.findIndex((r) => r.number === number) ?? -1
  const previous = at > 0 ? list![at - 1] : null
  const next = at >= 0 && at < list!.length - 1 ? list![at + 1] : null
  const neighbours = (previous || next) && (
    <nav className="problem-nav" aria-label="Previous and next problem">
      {previous ? (
        <Link to={`/p/${previous.number}`} className={`card problem-nav-link${previous.solved ? ' is-solved' : ''}`}>
          <span className="problem-nav-arrow" aria-hidden="true">←</span>
          <span className="problem-nav-text">
            <span className="problem-nav-label">Previous <span className="catalog-num">{previous.number}</span>{previous.solved && <span className="problem-nav-done">Solved</span>}</span>
            <span className="problem-nav-title"><MathText text={previous.title} /></span>
          </span>
        </Link>
      ) : <span />}
      {next ? (
        <Link to={`/p/${next.number}`} className={`card problem-nav-link is-next${next.solved ? ' is-solved' : ''}`}>
          <span className="problem-nav-text">
            <span className="problem-nav-label">Next <span className="catalog-num">{next.number}</span>{next.solved && <span className="problem-nav-done">Solved</span>}</span>
            <span className="problem-nav-title"><MathText text={next.title} /></span>
          </span>
          <span className="problem-nav-arrow" aria-hidden="true">→</span>
        </Link>
      ) : <span />}
    </nav>
  )

  if (load.state === 'loading') return <div className="page"><p className="muted">Loading...</p></div>
  if (load.state === 'not_found') return <NotFound />
  if (load.state === 'error') return <div className="page"><p className="error">{GENERIC}</p></div>
  if (load.state === 'login_required') {
    return (
      <div className="page stack problem-page">
        <Link to="/" className="back-link">← All problems</Link>
        <div className="card stack locked-card">
          <span className="locked-icon" aria-hidden="true">🔒</span>
          <h1>Problem {number}</h1>
          <p className="muted">Sign up to see this problem. It is free.</p>
          <Link to={`/login?mode=signup&next=/p/${number}`} className="btn btn-primary btn-lg">Sign up to continue</Link>
        </div>
        {neighbours}
      </div>
    )
  }

  const { problem } = load
  const isChoice = problem.answer_type === 'choice'
  const value = isChoice ? (choiceId === null ? '' : String(choiceId)) : answer
  const img = figureUrl(problem.image_path)
  const levelName = names?.levels.find((l) => l.id === problem.level_id)?.name
  const topicIds = problem.topic_ids ?? []
  const topicNames = (names?.topics ?? []).filter((t) => topicIds.includes(t.id)).map((t) => t.name)
  const mark = result === 'correct' ? ' is-correct' : result === 'wrong' ? ' is-wrong' : ''

  async function check() {
    setChecking(true)
    setResult(null)
    try {
      const ok = await checkAnswer(number, value)
      setResult(ok ? 'correct' : 'wrong')
      if (ok) {
        setSolved(true)
        setList((rows) => rows && rows.map((r) => (r.number === number ? { ...r, solved: true } : r)))
      }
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
    <div className="page stack problem-page">
      <Link to="/" className="back-link">← All problems</Link>
      <div className="problem-head">
        <span className={`catalog-num${solved ? ' done' : ''}`}>{problem.number}</span>
        <h1><MathText text={problem.title} /></h1>
        {solved && <span className="badge" data-status="published">Solved</span>}
      </div>
      {(levelName || topicNames.length > 0) && (
        <ul className="problem-tags" aria-label="Level and topics">
          {levelName && <li className="badge" data-level={levelName.toLowerCase()}>{levelName}</li>}
          {topicNames.map((name) => <li key={name} className="badge topic-badge">{name}</li>)}
        </ul>
      )}

      <div className={`problem-layout${img ? ' with-figure' : ''}`}>
        {img && (
          <div className="problem-figure-wrap">
            <img src={img} alt={problem.title} loading="lazy" className="problem-figure" />
          </div>
        )}
        <div className="stack">
          <p className="problem-statement"><MathText text={problem.statement} /></p>

          <form
            className="card stack answer-card"
            onSubmit={(e) => {
              e.preventDefault()
              if (value.trim() !== '' && !checking) void check()
            }}
          >
            {isChoice ? (
              <>
                <p className="section-label">Choose one</p>
                {problem.choices.map((c, i) => (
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
                    <span className="choice-letter" aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                    <MathText text={c.text} />
                  </button>
                ))}
              </>
            ) : (
              <div className="field">
                <label htmlFor="answer" className="section-label">Your answer</label>
                <input
                  id="answer"
                  className={`input${mark}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Type a number"
                  value={answer}
                  onChange={(e) => {
                    setAnswer(e.target.value)
                    setResult(null)
                  }}
                />
              </div>
            )}
            <div className="row">
              <button type="submit" className="btn btn-primary btn-lg" disabled={value.trim() === '' || checking}>
                Check
              </button>
              {problem.video_url && (
                <a className="btn" href={problem.video_url} target="_blank" rel="noopener noreferrer">
                  ▶ Watch the video
                </a>
              )}
            </div>
            <div role="status">
              {result === 'correct' && <p className="result-banner ok">Correct</p>}
              {result === 'wrong' && <p className="result-banner bad">Not quite, try again</p>}
              {result === 'error' && <p className="error">{GENERIC}</p>}
            </div>
          </form>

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
              <p className="section-label">Solution</p>
              <p className="solution-answer">Answer: <strong><MathText text={solution.answer} /></strong></p>
              {solution.solution && <p><MathText text={solution.solution} /></p>}
            </div>
          )}
        </div>
      </div>
      {neighbours}
    </div>
  )
}
