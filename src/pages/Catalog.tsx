import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import Dropdown from '../components/Dropdown'
import MathText from '../components/MathText'
import Pagination from '../components/Pagination'
import TestsSidebar from '../components/TestsSidebar'
import { catalog, figureUrl } from '../lib/api'
import { fetchLevels, fetchTopics, type TaxonomyItem } from '../lib/taxonomy'
import type { CatalogRow } from '../lib/types'

interface Data {
  rows: CatalogRow[]
  levels: TaxonomyItem[]
  topics: TaxonomyItem[]
}

const PAGE_SIZE = 15

function nameOf(items: TaxonomyItem[], id: number) {
  return items.find((i) => i.id === id)?.name ?? ''
}

export default function Catalog() {
  const { session, profile } = useAuth()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [level, setLevel] = useState('')
  const [topic, setTopic] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('')
  // The page lives in the address (?page=3), so coming back from a problem returns to the same page.
  const [params, setParams] = useSearchParams()
  const listTop = useRef<HTMLParagraphElement>(null)
  const filters = [level, topic, query.trim().toLowerCase(), status, sort].join('|')
  const lastFilters = useRef(filters)

  function goToPage(n: number, scroll = true) {
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (n <= 1) next.delete('page')
      else next.set('page', String(n))
      return next
    }, { replace: !scroll })
    if (scroll) listTop.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  useEffect(() => {
    if (lastFilters.current === filters) return
    lastFilters.current = filters
    goToPage(1, false)
  })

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
  const levelOrder = new Map(data?.levels.map((l) => [l.id, l.sort_order]))
  const topicTone = new Map(data?.topics.map((t, i) => [t.id, `t${i % 6}`]))
  // Missing only while the database is still on the one-topic schema (site deployed before migration 0009).
  const topicsOf = (r: CatalogRow): number[] => r.topic_ids ?? []
  const rank = (r: CatalogRow) => levelOrder.get(r.level_id) ?? 0
  const visible = data?.rows.filter(
    (r) =>
      (!level || r.level_id === Number(level)) &&
      (!topic || topicsOf(r).includes(Number(topic))) &&
      (!session || !status || (status === 'solved') === r.solved) &&
      (!q || r.title.toLowerCase().includes(q) || String(r.number) === q.replace(/^#\s*/, '')),
  )
  visible?.sort((a, b) =>
    sort === 'newest'
      ? b.number - a.number
      : sort === 'oldest'
        ? a.number - b.number
        : (sort === 'hard' ? rank(b) - rank(a) : rank(a) - rank(b)) || a.number - b.number,
  )
  const total = data?.rows.length ?? 0
  const pageCount = Math.max(1, Math.ceil((visible?.length ?? 0) / PAGE_SIZE))
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(params.get('page'))) || 1))
  const shown = visible?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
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
                  <strong>{solvedCount}</strong> solved
                  {solvedCount === total ? '. You have done them all!' : '. Pick the next one below.'}
                </p>
              </div>
            </section>
          )
        ) : (
          <section className="card hero">
            <div className="hero-text">
              <h1>Keep track of what you solve</h1>
              <p className="muted">A free account saves your progress and opens every problem and test.</p>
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
              <Dropdown
                label="Level"
                value={level}
                onChange={setLevel}
                options={[
                  { value: '', label: 'All' },
                  ...data.levels.map((l) => ({ value: String(l.id), label: l.name, tone: l.name.toLowerCase() })),
                ]}
              />
              <Dropdown
                label="Topic"
                value={topic}
                onChange={setTopic}
                options={[
                  { value: '', label: 'All' },
                  ...data.topics.map((t) => ({ value: String(t.id), label: t.name, tone: topicTone.get(t.id) })),
                ]}
              />
              {session && (
                <Dropdown
                  label="Status"
                  value={status}
                  onChange={setStatus}
                  options={[
                    { value: '', label: 'All' },
                    { value: 'solved', label: 'Solved', tone: 'ok' },
                    { value: 'unsolved', label: 'Not solved', tone: 'muted' },
                  ]}
                />
              )}
              <Dropdown
                label="Sort"
                value={sort}
                onChange={setSort}
                options={[
                  { value: '', label: 'Easiest first' },
                  { value: 'hard', label: 'Hardest first' },
                  { value: 'newest', label: 'Newest first' },
                  { value: 'oldest', label: 'Oldest first' },
                ]}
              />
              {(level || topic || query || (session && status)) && (
                <button
                  type="button"
                  className="edit-link"
                  onClick={() => {
                    setLevel('')
                    setTopic('')
                    setQuery('')
                    setStatus('')
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <p className="section-label list-top" ref={listTop}>
              {visible?.length === total ? `${total} problems` : `${visible?.length ?? 0} of ${total} problems`}
            </p>
            {visible?.length === 0 && <p className="muted">No problems match these filters.</p>}
            <ul className="catalog-grid">
              {shown?.map((r) => {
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
                        <span className="thumb-tags">
                          <span className="catalog-num">{r.number}</span>
                          {levelName && <span className="badge thumb-level" data-level={levelName.toLowerCase()}>{levelName}</span>}
                        </span>
                        {locked && <span className="thumb-flag" role="img" aria-label="Sign in required">🔒</span>}
                        {r.solved && <span className="thumb-flag ok" role="img" aria-label="Solved">✓</span>}
                      </span>
                      <span className="problem-card-body">
                        <span className="catalog-title"><MathText text={r.title} /></span>
                        <span className="problem-card-meta">
                          {topicsOf(r).map((id) => (
                            <span key={id} className="muted catalog-topic topic-tag">
                              <span className="dot" data-tone={topicTone.get(id)} />
                              {nameOf(data.topics, id)}
                            </span>
                          ))}
                          {r.has_video && <span className="muted catalog-topic" title="Has a video">▶ video</span>}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
            <Pagination page={page} count={pageCount} onChange={goToPage} />
          </>
        )}
      </div>
      <TestsSidebar />
    </div>
  )
}
