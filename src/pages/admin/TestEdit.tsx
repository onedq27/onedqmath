import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import MathText from '../../components/MathText'
import {
  listProblemsByIds,
  listUnpublishedProblems,
  loadTest,
  saveTest,
  setTestStatus,
  type PlainProblem,
} from '../../lib/adminApi'
import { figureUrl } from '../../lib/api'
import type { TestStatus } from '../../lib/types'

/** The small picture of a problem, or an empty box of the same size so the rows stay aligned. */
function Thumb({ problem }: { problem: PlainProblem }) {
  const img = figureUrl(problem.image_path)
  return img ? (
    <img className="test-item-thumb" src={img} alt={`Picture of problem ${problem.number}`} loading="lazy" />
  ) : (
    <span className="test-item-thumb empty" aria-hidden="true" />
  )
}

type Confirming = 'published' | 'closed' | null

function message(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.'
}

export default function TestEdit() {
  const params = useParams()
  const navigate = useNavigate()
  const existingId = params.id ? Number(params.id) : null

  const [loaded, setLoaded] = useState(existingId === null)
  const [savedId, setSavedId] = useState<number | null>(existingId)
  const [status, setStatus] = useState<TestStatus>('draft')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [minutes, setMinutes] = useState('30')
  const [chosen, setChosen] = useState<PlainProblem[]>([])
  const [available, setAvailable] = useState<PlainProblem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<Confirming>(null)

  const editable = status === 'draft'
  const linkRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)
  const shareLink = savedId === null ? '' : `${window.location.origin}${import.meta.env.BASE_URL}#/t/${savedId}`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      linkRef.current?.select()
    }
  }

  useEffect(() => {
    let alive = true
    async function init() {
      try {
        const unpublished = await listUnpublishedProblems(existingId)
        if (existingId === null) {
          if (alive) setAvailable(unpublished)
          return
        }
        const t = await loadTest(existingId)
        const items = await listProblemsByIds(t.problemIds)
        if (!alive) return
        setStatus(t.status)
        setTitle(t.title)
        setDescription(t.description)
        setMinutes(String(t.duration_minutes))
        setChosen(t.problemIds.map((id) => items.find((p) => p.id === id)).filter((p): p is PlainProblem => !!p))
        setAvailable(unpublished)
        setLoaded(true)
      } catch (e) {
        if (alive) setError(message(e))
      }
    }
    init()
    return () => {
      alive = false
    }
  }, [existingId])

  const chosenIds = new Set(chosen.map((p) => p.id))
  const choices = available.filter((p) => !chosenIds.has(p.id))

  function move(index: number, delta: number) {
    const next = [...chosen]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    setChosen(next)
  }

  function validate(): number | null {
    const m = Number(minutes)
    if (!title.trim()) return setError('Give the test a title.'), null
    if (!Number.isInteger(m) || m <= 0) return setError('Minutes must be a whole number above zero.'), null
    return m
  }

  /** Saves the draft; returns the test id or null when it failed. */
  async function save(): Promise<number | null> {
    setError(null)
    setNotice(null)
    const m = validate()
    if (m === null) return null
    try {
      const id = await saveTest(
        { title, description, durationMinutes: m, problemIds: chosen.map((p) => p.id) },
        savedId,
      )
      setSavedId(id)
      return id
    } catch (e) {
      setError(message(e))
      return null
    }
  }

  async function onSave() {
    setBusy(true)
    const wasNew = savedId === null
    const id = await save()
    setBusy(false)
    if (id === null) return
    setNotice('Saved.')
    if (wasNew) navigate(`/admin/tests/${id}`, { replace: true })
  }

  async function onConfirm() {
    const target = confirming
    if (!target) return
    setBusy(true)
    setError(null)
    try {
      if (target === 'published') {
        if (chosen.length === 0) throw new Error('Add at least one problem before publishing.')
        const id = await save()
        if (id === null) return
        await setTestStatus(id, 'published')
        if (existingId === null) navigate(`/admin/tests/${id}`, { replace: true })
      } else if (savedId !== null) {
        await setTestStatus(savedId, 'closed')
      }
      setStatus(target)
      setConfirming(null)
      setNotice(target === 'published' ? 'The test is published.' : 'The test is closed.')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  if (!loaded) {
    return error ? <p className="error" role="alert">{error}</p> : <p className="muted">Loading...</p>
  }

  return (
    <div className="stack">
      <div className="row admin-head">
        <div className="row">
          <h1>{savedId === null ? 'New test' : 'Edit test'}</h1>
          <span className="badge" data-status={status}>{status}</span>
        </div>
        <div className="row">
          {savedId !== null && status !== 'draft' && <Link to={`/admin/tests/${savedId}/results`} className="btn btn-ghost">Results</Link>}
          {savedId !== null && status !== 'draft' && <Link to={`/t/${savedId}/leaderboard`} className="btn btn-ghost">Leaderboard</Link>}
        </div>
      </div>
      {savedId !== null && (
        <div className="card field">
          <label htmlFor="share-link">Link for participants</label>
          <div className="row">
            <input id="share-link" ref={linkRef} className="input admin-choice-text" readOnly value={shareLink} onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-ghost" onClick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          {status === 'draft' && <p className="muted">Participants can open it after you publish.</p>}
        </div>
      )}
      {!editable && <p className="muted">Only a draft can be changed. This test is {status}.</p>}

      <section className="card stack">
      <h2>Details</h2>
      <label className="field">
        Title
        <input className="input" value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        Description
        <textarea className="input" rows={3} value={description} disabled={!editable} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className="field">
        Minutes
        <input className="input input-short" inputMode="numeric" value={minutes} disabled={!editable} onChange={(e) => setMinutes(e.target.value)} />
      </label>
      </section>

      <section className="card stack">
        <h2>Problems in this test</h2>
        {chosen.length === 0 && <p className="muted">No problems yet. Add some from the list below.</p>}
        <ol className="admin-list">
          {chosen.map((p, i) => (
            <li key={p.id} className="row admin-row">
              <span className="catalog-num">{p.number}</span>
              <Thumb problem={p} />
              <span className="admin-choice-text"><MathText text={p.title} /></span>
              {editable && (
                <>
                  <button className="btn btn-ghost" aria-label={`Move problem ${p.number} up`} disabled={i === 0} onClick={() => move(i, -1)}>Up</button>
                  <button className="btn btn-ghost" aria-label={`Move problem ${p.number} down`} disabled={i === chosen.length - 1} onClick={() => move(i, 1)}>Down</button>
                  <button className="btn btn-ghost" aria-label={`Remove problem ${p.number}`} onClick={() => setChosen(chosen.filter((x) => x.id !== p.id))}>Remove</button>
                </>
              )}
            </li>
          ))}
        </ol>
      </section>

      {editable && (
        <section className="card stack">
          <h2>Add a problem</h2>
          <p className="muted">Only problems that are not published are listed.</p>
          {choices.length === 0 && <p className="muted">No unpublished problems left.</p>}
          <ul className="admin-list">
            {choices.map((p) => (
              <li key={p.id} className="row admin-row">
                <span className="catalog-num">{p.number}</span>
                <Thumb problem={p} />
                <span className="admin-choice-text"><MathText text={p.title} /></span>
                <button className="btn btn-ghost" aria-label={`Add problem ${p.number}`} onClick={() => setChosen([...chosen, p])}>Add</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}

      {confirming && (
        <div className="card stack admin-confirm" role="alertdialog" aria-label="Confirm">
          <p>
            {confirming === 'published'
              ? 'Publish this test? Solvers can start it right away, and the problems can no longer be changed. This cannot be undone.'
              : 'Close this test? Nobody can start it any more, and finished solvers will see the answers once every running attempt ends. This cannot be undone.'}
          </p>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={onConfirm}>
              {confirming === 'published' ? 'Yes, publish' : 'Yes, close'}
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
          </div>
        </div>
      )}

      {!confirming && (
        <div className="row save-bar">
          {editable && <button className="btn btn-primary" disabled={busy} onClick={onSave}>Save</button>}
          {editable && <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirming('published')}>Publish</button>}
          {status === 'published' && <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirming('closed')}>Close</button>}
          <Link to="/admin/tests" className="btn btn-ghost">Back to tests</Link>
        </div>
      )}
    </div>
  )
}
