import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import MathText from '../../components/MathText'
import {
  figureProblem,
  loadProblem,
  problemInTest,
  nextProblemNumber,
  removeFigure,
  saveProblem,
  uploadFigure,
  validateProblem,
  videoLinkProblem,
  type ProblemForm,
} from '../../lib/adminApi'
import { figureUrl } from '../../lib/api'
import { fetchLevels, fetchTopics } from '../../lib/taxonomy'
import { useLoad } from './useLoad'

const EMPTY: ProblemForm = {
  number: '',
  title: '',
  statement: '',
  imagePath: null,
  levelId: '',
  topicIds: [],
  answerType: 'number',
  videoUrl: '',
  isFree: false,
  isPublished: false,
  numericAnswer: '',
  tolerance: '0',
  solution: '',
  choices: [
    { key: 'n1', text: '', correct: false },
    { key: 'n2', text: '', correct: false },
  ],
}

/** True when the stored answer (type, number, tolerance, choices or the correct one) differs from the form. */
function answerChanged(before: ProblemForm, after: ProblemForm): boolean {
  if (before.answerType !== after.answerType) return true
  if (after.answerType === 'number') {
    return Number(before.numericAnswer) !== Number(after.numericAnswer) || Number(before.tolerance || 0) !== Number(after.tolerance || 0)
  }
  const sig = (f: ProblemForm) => JSON.stringify(f.choices.map((c) => [c.text.trim(), c.correct]))
  return sig(before) !== sig(after)
}

export default function ProblemEdit() {
  const params = useParams()
  const navigate = useNavigate()
  const routeId = params.id ? Number(params.id) : null

  const levels = useLoad(fetchLevels)
  const topics = useLoad(fetchTopics)

  const [form, setForm] = useState<ProblemForm>(EMPTY)
  const [savedId, setSavedId] = useState<number | null>(routeId)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [figureError, setFigureError] = useState<string | null>(null)
  const originalFigure = useRef<string | null>(null)
  // What is stored now, and whether people may already have answered (published or in a test).
  const stored = useRef<{ form: ProblemForm; answered: boolean } | null>(null)
  const [warn, setWarn] = useState(false)
  const nextKey = useRef(100)

  useEffect(() => {
    let alive = true
    const start =
      routeId === null
        ? nextProblemNumber().then((n) => ({ form: { ...EMPTY, number: String(n) }, answered: false }))
        : Promise.all([loadProblem(routeId), problemInTest(routeId)]).then(([form, inTest]) => ({
            form,
            answered: form.isPublished || inTest,
          }))
    start.then(
      ({ form: f, answered }) => {
        if (!alive) return
        stored.current = routeId === null ? null : { form: f, answered }
        originalFigure.current = f.imagePath
        setForm(f)
        setLoading(false)
      },
      (e: unknown) => {
        if (!alive) return
        setLoadError(e instanceof Error ? e.message : 'Something went wrong.')
        setLoading(false)
      },
    )
    return () => {
      alive = false
    }
  }, [routeId])

  const set = <K extends keyof ProblemForm>(key: K, value: ProblemForm[K]) => {
    setSaved(false)
    setForm((f) => ({ ...f, [key]: value }))
  }

  const videoMessage = videoLinkProblem(form.videoUrl)

  function setChoices(choices: ProblemForm['choices']) {
    set('choices', choices)
  }
  const addChoice = () => setChoices([...form.choices, { key: `n${nextKey.current++}`, text: '', correct: false }])
  const moveChoice = (i: number, delta: number) => {
    const next = [...form.choices]
    const t = i + delta
    if (t < 0 || t >= next.length) return
    ;[next[i], next[t]] = [next[t], next[i]]
    setChoices(next)
  }

  /** Deletes the current figure file if it was uploaded in this session and never saved. */
  async function dropUnsavedFigure() {
    const current = form.imagePath
    if (current && current !== originalFigure.current) await removeFigure(current).catch(() => undefined)
  }

  async function onRemoveFigure() {
    await dropUnsavedFigure()
    set('imagePath', null)
  }

  async function onFigure(file: File | undefined) {
    if (!file) return
    setFigureError(null)
    const problem = figureProblem(file)
    if (problem) return setFigureError(problem)
    try {
      const path = await uploadFigure(file)
      await dropUnsavedFigure()
      set('imagePath', path)
    } catch (e) {
      setFigureError(e instanceof Error ? e.message : 'The upload failed.')
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSaved(false)
    const problem = validateProblem(form)
    if (problem) return setError(problem)
    const s = stored.current
    if (s?.answered && answerChanged(s.form, form)) return setWarn(true)
    void doSave()
  }

  async function doSave() {
    setWarn(false)
    setBusy(true)
    try {
      const id = await saveProblem(form, savedId, (created) => {
        // The row exists now: a retry after a later failure must update it, not insert again.
        setSavedId(created)
        originalFigure.current = form.imagePath
      })
      setSavedId(id)
      // Best effort: delete a replaced or removed figure file once the problem no longer uses it.
      const old = originalFigure.current
      if (old && old !== form.imagePath) await removeFigure(old).catch(() => undefined)
      originalFigure.current = form.imagePath
      const inTest = await problemInTest(id).catch(() => false)
      stored.current = { form, answered: (stored.current?.answered ?? false) || form.isPublished || inTest }
      setSaved(true)
      if (routeId === null) navigate(`/admin/problems/${id}`, { replace: true })
    } catch (err) {
      // The form stays as typed; if the problem row was already created, the next save updates it.
      setError(err instanceof Error ? err.message : 'Saving failed.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <p className="muted">Loading...</p>
  if (loadError) return <p className="error" role="alert">{loadError}</p>

  const preview = figureUrl(form.imagePath)

  return (
    <form className="stack" onSubmit={onSubmit} noValidate>
      <div className="row admin-head">
        <h1>{savedId === null ? 'New problem' : `Problem ${form.number}`}</h1>
        <Link to="/admin" className="btn btn-ghost">Back to problems</Link>
      </div>

      <section className="card stack">
      <h2>Problem</h2>
      <div className="row">
        <label className="field">
          Number
          <input className="input input-short" inputMode="numeric" value={form.number} onChange={(e) => set('number', e.target.value)} />
        </label>
        <label className="field">
          Level
          <select className="input" value={form.levelId} onChange={(e) => set('levelId', e.target.value)}>
            <option value="">Choose...</option>
            {levels.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      </div>

      <fieldset className="field topic-checks">
        <legend>Topics</legend>
        {topics.data?.map((t) => {
          const id = String(t.id)
          const on = form.topicIds.includes(id)
          return (
            <label key={t.id} className="topic-check">
              <input
                type="checkbox"
                checked={on}
                onChange={() => set('topicIds', on ? form.topicIds.filter((x) => x !== id) : [...form.topicIds, id])}
              />
              {t.name}
            </label>
          )
        })}
      </fieldset>

      <label className="field">
        Title
        <input className="input" value={form.title} onChange={(e) => set('title', e.target.value)} />
      </label>

      <label className="field">
        Statement
        <textarea className="input" rows={5} value={form.statement} onChange={(e) => set('statement', e.target.value)} />
      </label>
      <div className="admin-preview" aria-label="Statement preview">
        <p className="section-label">Preview</p>
        <h2><MathText text={form.title} /></h2>
        <MathText text={form.statement} />
      </div>
      </section>

      <section className="card stack">
        <h2>Figure and video</h2>
        <label className="field">
          Figure (PNG, JPEG, WebP or SVG, up to 2 MB)
          <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { onFigure(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {figureError && <p className="error" role="alert">{figureError}</p>}
        {preview && (
          <div className="stack">
            <img className="admin-figure" src={preview} alt="Figure preview" />
            <div><button type="button" className="btn btn-ghost" onClick={onRemoveFigure}>Remove figure</button></div>
          </div>
        )}

      <label className="field">
        Video link (optional)
        <input className="input" type="url" value={form.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} placeholder="https://youtube.com/shorts/..." />
        {videoMessage && <span className="error" role="alert">{videoMessage}</span>}
      </label>
      </section>

      <fieldset className="card stack">
        <legend>Answer</legend>
        <div className="row">
          <label className="row"><input type="radio" name="answerType" checked={form.answerType === 'number'} onChange={() => set('answerType', 'number')} /> Number</label>
          <label className="row"><input type="radio" name="answerType" checked={form.answerType === 'choice'} onChange={() => set('answerType', 'choice')} /> Choices</label>
        </div>

        {form.answerType === 'number' ? (
          <div className="row">
            <label className="field">
              Correct answer
              <input className="input" inputMode="decimal" value={form.numericAnswer} onChange={(e) => set('numericAnswer', e.target.value)} />
            </label>
            <label className="field">
              Tolerance
              <input className="input" inputMode="decimal" value={form.tolerance} onChange={(e) => set('tolerance', e.target.value)} />
            </label>
          </div>
        ) : (
          <div className="stack">
            <p className="muted">Don&apos;t always put the correct answer first.</p>
            <ol className="admin-list">
              {form.choices.map((c, i) => (
                <li key={c.key} className="row">
                  <input
                    type="radio"
                    name="correctChoice"
                    aria-label={`Choice ${i + 1} is correct`}
                    checked={c.correct}
                    onChange={() => setChoices(form.choices.map((x, j) => ({ ...x, correct: i === j })))}
                  />
                  <input
                    className="input admin-choice-text"
                    aria-label={`Choice ${i + 1} text`}
                    value={c.text}
                    onChange={(e) => setChoices(form.choices.map((x, j) => (i === j ? { ...x, text: e.target.value } : x)))}
                  />
                  <button type="button" className="btn btn-ghost" aria-label={`Move choice ${i + 1} up`} disabled={i === 0} onClick={() => moveChoice(i, -1)}>Up</button>
                  <button type="button" className="btn btn-ghost" aria-label={`Move choice ${i + 1} down`} disabled={i === form.choices.length - 1} onClick={() => moveChoice(i, 1)}>Down</button>
                  <button type="button" className="btn btn-ghost" aria-label={`Remove choice ${i + 1}`} onClick={() => setChoices(form.choices.filter((_, j) => j !== i))}>Remove</button>
                </li>
              ))}
            </ol>
            <div><button type="button" className="btn btn-ghost" onClick={addChoice}>Add choice</button></div>
          </div>
        )}
      </fieldset>

      <section className="card stack">
      <h2>Solution</h2>
      <label className="field">
        Solution
        <textarea className="input" rows={5} value={form.solution} onChange={(e) => set('solution', e.target.value)} />
      </label>
      <div className="admin-preview" aria-label="Solution preview">
        <p className="section-label">Solution preview</p>
        <MathText text={form.solution} />
      </div>
      </section>

      <div className="card row">
        <label className="row"><input type="checkbox" checked={form.isFree} onChange={(e) => set('isFree', e.target.checked)} /> Free for guests</label>
        <label className="row"><input type="checkbox" checked={form.isPublished} onChange={(e) => set('isPublished', e.target.checked)} /> Published</label>
      </div>

      {warn && (
        <div className="card stack admin-confirm" role="alertdialog" aria-label="Confirm">
          <p>People have already answered this problem. Changing the answer changes what their recorded answers mean.</p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => void doSave()}>Save anyway</button>
            <button type="button" className="btn btn-ghost" onClick={() => setWarn(false)}>Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {saved && <p className="success" role="status">Saved.</p>}
      <div className="row save-bar">
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || warn}>{busy ? 'Saving...' : 'Save'}</button>
      </div>
    </form>
  )
}
