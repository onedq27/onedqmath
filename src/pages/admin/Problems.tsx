import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import MathText from '../../components/MathText'
import { listProblems } from '../../lib/adminApi'
import { fetchLevels, fetchTopics } from '../../lib/taxonomy'
import { useLoad } from './useLoad'

export default function Problems() {
  const problems = useLoad(listProblems)
  const levels = useLoad(fetchLevels)
  const topics = useLoad(fetchTopics)
  const [level, setLevel] = useState('')
  const [topic, setTopic] = useState('')
  const [published, setPublished] = useState('')

  const levelName = (id: number | null) => levels.data?.find((l) => l.id === id)?.name ?? '-'
  const topicName = (id: number | null) => topics.data?.find((t) => t.id === id)?.name ?? '-'

  const rows = useMemo(
    () =>
      (problems.data ?? []).filter(
        (p) =>
          (!level || String(p.level_id) === level) &&
          (!topic || String(p.topic_id) === topic) &&
          (!published || String(p.is_published) === published),
      ),
    [problems.data, level, topic, published],
  )

  return (
    <div className="stack">
      <div className="row admin-head">
        <h1>Problems</h1>
        <Link to="/admin/problems/new" className="btn btn-primary">New problem</Link>
      </div>

      <div className="row">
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
      {problems.data && rows.length === 0 && <p className="muted">No problems match.</p>}
      {rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>No.</th><th>Title</th><th>Level</th><th>Topic</th><th>Type</th><th>Free</th><th>Published</th><th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>{p.number}</td>
                  <td><Link to={`/admin/problems/${p.id}`}><MathText text={p.title} /></Link></td>
                  <td>{levelName(p.level_id)}</td>
                  <td>{topicName(p.topic_id)}</td>
                  <td>{p.answer_type ?? '-'}</td>
                  <td>{p.is_free ? 'Yes' : 'No'}</td>
                  <td>{p.is_published ? 'Yes' : 'No'}</td>
                  <td>{p.testTitle && <span className="badge" title={p.testTitle}>in test</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
