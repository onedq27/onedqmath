import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import MathText from '../components/MathText'
import { catalog } from '../lib/api'
import { fetchLevels, fetchTopics, type TaxonomyItem } from '../lib/taxonomy'
import type { CatalogRow } from '../lib/types'

interface Data {
  rows: CatalogRow[]
  levels: TaxonomyItem[]
  topics: TaxonomyItem[]
}

function nameOf(items: TaxonomyItem[], id: number) {
  return items.find((i) => i.id === id)?.name ?? ''
}

export default function Catalog() {
  const { session } = useAuth()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [level, setLevel] = useState('')
  const [topic, setTopic] = useState('')

  useEffect(() => {
    let cancelled = false
    Promise.all([catalog(), fetchLevels(), fetchTopics()])
      .then(([rows, levels, topics]) => {
        if (!cancelled) setData({ rows, levels, topics })
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [session?.user.id])

  const visible = data?.rows.filter(
    (r) => (!level || r.level_id === Number(level)) && (!topic || r.topic_id === Number(topic)),
  )

  return (
    <div className="page stack">
      <p>Problems from the onedq channel. Try them yourself.</p>
      {failed && <p className="error">Something went wrong. Try again.</p>}
      {!failed && !data && <p className="muted">Loading...</p>}
      {data && (
        <>
          <div className="row">
            <div className="field">
              <label htmlFor="level-filter">Level</label>
              <select id="level-filter" className="input" value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">All levels</option>
                {data.levels.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="topic-filter">Topic</label>
              <select id="topic-filter" className="input" value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="">All topics</option>
                {data.topics.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>
          {visible?.length === 0 && <p className="muted">No problems match these filters.</p>}
          <ul className="catalog-list">
            {visible?.map((r) => {
              const locked = !r.is_free && !session
              return (
                <li key={r.number}>
                  <Link
                    to={locked ? `/login?mode=signup&next=/p/${r.number}` : `/p/${r.number}`}
                    className="card catalog-row"
                  >
                    <span className="muted">#{r.number}</span>
                    <span className="catalog-title"><MathText text={r.title} /></span>
                    <span className="badge">{nameOf(data.levels, r.level_id)}</span>
                    <span className="muted">{nameOf(data.topics, r.topic_id)}</span>
                    {locked && <span role="img" aria-label="Sign in required">🔒</span>}
                    {r.solved && <span className="success" role="img" aria-label="Solved">✓</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
