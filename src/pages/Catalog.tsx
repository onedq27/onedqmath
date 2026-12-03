import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import MathText from '../components/MathText'
import TestsSidebar from '../components/TestsSidebar'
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

interface FilterChipsProps {
  label: string
  allLabel: string
  items: TaxonomyItem[]
  value: string
  onChange: (value: string) => void
}

function FilterChips({ label, allLabel, items, value, onChange }: FilterChipsProps) {
  const options = [{ value: '', name: allLabel }, ...items.map((i) => ({ value: String(i.id), name: i.name }))]
  return (
    <div className="filter-group" role="group" aria-label={label}>
      <span className="filter-label">{label}</span>
      <div className="filter-chips">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={o.value === value ? 'chip active' : 'chip'}
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
          >
            {o.name}
          </button>
        ))}
      </div>
    </div>
  )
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

  const solvedCount = data?.rows.filter((r) => r.solved).length ?? 0

  return (
    <div className="page home">
    <div className="stack home-main">
      {failed && <p className="error">Something went wrong. Try again.</p>}
      {!failed && !data && <p className="muted">Loading...</p>}
      {data && (
        <>
          <div className="filters">
            <FilterChips label="Level" allLabel="All levels" items={data.levels} value={level} onChange={setLevel} />
            <FilterChips label="Topic" allLabel="All topics" items={data.topics} value={topic} onChange={setTopic} />
          </div>
          {session && data.rows.length > 0 && (
            <div className="progress">
              <div className="progress-text">
                <span>Your progress</span>
                <span><strong>{solvedCount}</strong> of {data.rows.length} solved</span>
              </div>
              <div className="progress-track" aria-hidden="true">
                <div className="progress-fill" style={{ width: `${(solvedCount / data.rows.length) * 100}%` }} />
              </div>
            </div>
          )}
          {visible?.length === 0 && <p className="muted">No problems match these filters.</p>}
          <ul className="catalog-list">
            {visible?.map((r) => {
              const locked = !r.is_free && !session
              return (
                <li key={r.number}>
                  <Link
                    to={locked ? `/login?mode=signup&next=/p/${r.number}` : `/p/${r.number}`}
                    className={`card catalog-row${r.solved ? ' solved' : ''}${locked ? ' locked' : ''}`}
                  >
                    <span className="catalog-num">{r.number}</span>
                    <span className="catalog-title"><MathText text={r.title} /></span>
                    <span className="badge" data-level={nameOf(data.levels, r.level_id).toLowerCase()}>{nameOf(data.levels, r.level_id)}</span>
                    <span className="muted catalog-topic">{nameOf(data.topics, r.topic_id)}</span>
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
    <TestsSidebar />
    </div>
  )
}
