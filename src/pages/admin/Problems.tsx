import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import MathText from '../../components/MathText'
import { figureUrl } from '../../lib/api'
import { listProblems, setProblemFlag, type ProblemRow } from '../../lib/adminApi'
import { fetchLevels, fetchTopics } from '../../lib/taxonomy'
import { useLoad } from './useLoad'

export default function Problems() {
  const problems = useLoad(listProblems)
  const levels = useLoad(fetchLevels)
  const topics = useLoad(fetchTopics)
  const [level, setLevel] = useState('')
  const [topic, setTopic] = useState('')
  const [published, setPublished] = useState('')
  const [query, setQuery] = useState('')
  // Switches flipped on this page, by problem id, laid over the loaded list.
  const [changed, setChanged] = useState<Record<number, Partial<Pick<ProblemRow, 'is_published' | 'is_free'>>>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [flagError, setFlagError] = useState<string | null>(null)

  async function flip(p: ProblemRow, flag: 'is_published' | 'is_free') {
    const value = !p[flag]
    if (flag === 'is_published' && value && !p.answer_type) {
      setFlagError(`Problem ${p.number} has no answer yet. Open it and add one before publishing.`)
      return
    }
    setBusy(`${p.id}.${flag}`)
    setFlagError(null)
    try {
      await setProblemFlag(p.id, flag, value)
      setChanged((c) => ({ ...c, [p.id]: { ...c[p.id], [flag]: value } }))
    } catch (e) {
      setFlagError(`Problem ${p.number}: ${e instanceof Error ? e.message : 'Something went wrong.'}`)
    } finally {
      setBusy(null)
    }
  }

  const levelName = (id: number | null) => levels.data?.find((l) => l.id === id)?.name ?? '-'
  const topicNames = (ids: number[]) =>
    (topics.data ?? []).filter((t) => ids.includes(t.id)).map((t) => t.name).join(', ') || '-'

  const all = useMemo(
    () => (problems.data ?? []).map((p) => ({ ...p, ...changed[p.id] })),
    [problems.data, changed],
  )
  const q = query.trim().toLowerCase()
  const rows = useMemo(
    () =>
      all
        .filter(
        (p) =>
          (!level || String(p.level_id) === level) &&
          (!topic || p.topic_ids.includes(Number(topic))) &&
          (!published || String(p.is_published) === published) &&
          (!q || p.title.toLowerCase().includes(q) || String(p.number) === q.replace(/^#\s*/, '')),
      ),
    [all, level, topic, published, q],
  )

  return (
    <div className="stack">
      <div className="row admin-head">
        <h1>Problems</h1>
        <Link to="/admin/problems/new" className="btn btn-primary">New problem</Link>
      </div>

      {problems.data && (
        <div className="stat-tiles admin-stats">
          <div className="stat-tile"><strong>{all.length}</strong><span>problems</span></div>
          <div className="stat-tile"><strong>{all.filter((p) => p.is_published).length}</strong><span>published</span></div>
          <div className="stat-tile"><strong>{all.filter((p) => p.is_published && p.is_free).length}</strong><span>free for guests</span></div>
          <div className="stat-tile"><strong>{all.filter((p) => p.testTitle).length}</strong><span>in tests</span></div>
        </div>
      )}

      <div className="row admin-toolbar">
        <label className="field admin-search">
          Search
          <input className="input" type="search" placeholder="Title or number" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <label className="field">
          Level
          <select className="input" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All</option>
            {levels.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="field">
          Topic
          <select className="input" value={topic} onChange={(e) => setTopic(e.target.value)}>
            <option value="">All</option>
            {topics.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="field">
          Published
          <select className="input" value={published} onChange={(e) => setPublished(e.target.value)}>
            <option value="">All</option>
            <option value="true">Published</option>
            <option value="false">Not published</option>
          </select>
        </label>
      </div>

      {problems.loading && <p className="muted">Loading...</p>}
      {problems.error && <p className="error" role="alert">{problems.error}</p>}
      {flagError && <p className="error" role="alert">{flagError}</p>}
      {problems.data && rows.length === 0 && <p className="muted">No problems match.</p>}
      {rows.length > 0 && (
        <div className="card table-card" style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>No.</th><th>Picture</th><th>Title</th><th>Level</th><th>Topics</th><th>Type</th><th>Free</th><th>Published</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td><span className="catalog-num">{p.number}</span></td>
                  <td>
                    {figureUrl(p.image_path) ? (
                      <img className="test-item-thumb" src={figureUrl(p.image_path)!} alt={`Picture of problem ${p.number}`} loading="lazy" />
                    ) : (
                      <span className="test-item-thumb empty" aria-hidden="true" />
                    )}
                  </td>
                  <td><Link to={`/admin/problems/${p.id}`}><MathText text={p.title} /></Link></td>
                  <td><span className="badge" data-level={levelName(p.level_id).toLowerCase()}>{levelName(p.level_id)}</span></td>
                  <td>{topicNames(p.topic_ids)}</td>
                  <td className="muted">{p.answer_type ?? '-'}</td>
                  <td>
                    <button
                      type="button"
                      role="switch"
                      className="switch"
                      aria-checked={p.is_free}
                      aria-label={`Free: problem ${p.number}`}
                      disabled={busy === `${p.id}.is_free` || (p.testOpen && !p.is_free)}
                      title={p.testOpen && !p.is_free ? 'In a test that is not closed' : undefined}
                      onClick={() => void flip(p, 'is_free')}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      role="switch"
                      className="switch"
                      aria-checked={p.is_published}
                      aria-label={`Published: problem ${p.number}`}
                      disabled={busy === `${p.id}.is_published` || (p.testOpen && !p.is_published)}
                      title={p.testOpen && !p.is_published ? 'In a test that is not closed' : undefined}
                      onClick={() => void flip(p, 'is_published')}
                    />
                  </td>
                  <td>{p.testTitle && <span className="badge" title={p.testTitle}>{p.testOpen ? 'in test' : 'in closed test'}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
