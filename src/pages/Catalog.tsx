import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import MathText from '../components/MathText'
import TestsSidebar from '../components/TestsSidebar'
import { catalog, figureUrl } from '../lib/api'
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

interface FilterSelectProps {
  label: string
  allLabel: string
  items: TaxonomyItem[]
  value: string
  onChange: (value: string) => void
}

/** A compact pill-shaped dropdown; it lights up while a filter is on. */
function FilterSelect({ label, allLabel, items, value, onChange }: FilterSelectProps) {
  return (
    <select
      className={`pill-select${value ? ' active' : ''}`}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{allLabel}</option>
      {items.map((i) => (
        <option key={i.id} value={i.id}>{i.name}</option>
      ))}
    </select>
  )
}

export default function Catalog() {
  const { session, profile } = useAuth()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [level, setLevel] = useState('')
  const [topic, setTopic] = useState('')
  const [query, setQuery] = useState('')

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

  const q = query.trim().toLowerCase()
  const visible = data?.rows.filter(
    (r) =>
      (!level || r.level_id === Number(level)) &&
      (!topic || r.topic_id === Number(topic)) &&
      (!q || r.title.toLowerCase().includes(q) || String(r.number) === q),
  )
  const total = data?.rows.length ?? 0
  const solvedCount = data?.rows.filter((r) => r.solved).length ?? 0
  const percent = total ? Math.round((solvedCount / total) * 100) : 0

  return (
    <div className="page home">
      <div className="stack home-main">
        {session ? (
          profile && data && total > 0 && (
            <section className="card hero hero-user">
              <div
                className="ring"
                style={{ background: `conic-gradient(var(--ok) ${percent * 3.6}deg, var(--border) 0)` }}
                aria-hidden="true"
              >
                <span>{percent}%</span>
              </div>
              <div className="hero-text">
                <h1>Welcome back, {profile.nickname}</h1>
                <p className="muted">
                  <strong>{solvedCount}</strong> of {total} solved
                  {solvedCount === total ? '. You have done them all!' : '. Pick the next one below.'}
                </p>
              </div>
            </section>
          )
        ) : (
          <section className="card hero">
            <div className="hero-text">
              <h1>Solve it before the video does.</h1>
              <p className="muted">Short math puzzles from the onedq channel. Type your answer, check it, then watch.</p>
            </div>
            <div className="row">
              <Link to="/login?mode=signup" className="btn btn-primary btn-lg">Create free account</Link>
              <Link to="/login" className="btn btn-ghost">Sign in</Link>
            </div>
          </section>
        )}

        {failed && <p className="error">Something went wrong. Try again.</p>}
        {!failed && !data && <p className="muted">Loading...</p>}
        {data && (
          <>
            <div className="toolbar">
              <input
                className="input search"
                type="search"
                aria-label="Search problems"
                placeholder="Search by title or number"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <FilterSelect label="Level" allLabel="All levels" items={data.levels} value={level} onChange={setLevel} />
              <FilterSelect label="Topic" allLabel="All topics" items={data.topics} value={topic} onChange={setTopic} />
              {(level || topic || query) && (
                <button
                  type="button"
                  className="edit-link"
                  onClick={() => {
                    setLevel('')
                    setTopic('')
                    setQuery('')
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <p className="section-label">
              {visible?.length === total ? `${total} problems` : `${visible?.length ?? 0} of ${total} problems`}
            </p>
            {visible?.length === 0 && <p className="muted">No problems match these filters.</p>}
            <ul className="catalog-grid">
              {visible?.map((r) => {
                const locked = !r.is_free && !session
                const img = figureUrl(r.image_path)
                const levelName = nameOf(data.levels, r.level_id)
                return (
                  <li key={r.number}>
                    <Link
                      to={locked ? `/login?mode=signup&next=/p/${r.number}` : `/p/${r.number}`}
                      className={`card problem-card${r.solved ? ' solved' : ''}${locked ? ' locked' : ''}`}
                    >
                      <span className="problem-thumb">
                        {img ? <img src={img} alt="" loading="lazy" /> : <span className="problem-thumb-empty" aria-hidden="true">√</span>}
                        <span className="catalog-num">{r.number}</span>
                        {locked && <span className="thumb-flag" role="img" aria-label="Sign in required">🔒</span>}
                        {r.solved && <span className="thumb-flag ok" role="img" aria-label="Solved">✓</span>}
                      </span>
                      <span className="problem-card-body">
                        <span className="catalog-title"><MathText text={r.title} /></span>
                        <span className="problem-card-meta">
                          <span className="badge" data-level={levelName.toLowerCase()}>{levelName}</span>
                          <span className="muted catalog-topic">{nameOf(data.topics, r.topic_id)}</span>
                          {r.has_video && <span className="muted catalog-topic" title="Has a video">▶ video</span>}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
      <TestsSidebar />
    </div>
  )
}
