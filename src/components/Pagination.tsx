/** The page numbers to show: always the first and last, the current one with a neighbour on each side, gaps as null. */
export function pageList(current: number, count: number): (number | null)[] {
  const keep = new Set([1, count, current - 1, current, current + 1])
  if (current <= 3) [2, 3, 4].forEach((n) => keep.add(n))
  if (current >= count - 2) [count - 3, count - 2, count - 1].forEach((n) => keep.add(n))
  const shown = [...keep].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b)
  const out: (number | null)[] = []
  shown.forEach((n, i) => {
    if (i > 0 && n - shown[i - 1] > 1) out.push(n - shown[i - 1] === 2 ? n - 1 : null)
    out.push(n)
  })
  return out
}

interface Props {
  page: number
  count: number
  onChange: (page: number) => void
}

export default function Pagination({ page, count, onChange }: Props) {
  if (count <= 1) return null
  return (
    <nav className="pagination" aria-label="Pages">
      <button type="button" className="page-btn page-step" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <span aria-hidden="true">‹</span>
      </button>
      {pageList(page, count).map((n, i) =>
        n === null ? (
          <span key={`gap${i}`} className="page-gap" aria-hidden="true">…</span>
        ) : (
          <button
            key={n}
            type="button"
            className={`page-btn${n === page ? ' current' : ''}`}
            aria-label={`Page ${n}`}
            aria-current={n === page ? 'page' : undefined}
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        ),
      )}
      <button type="button" className="page-btn page-step" aria-label="Next page" disabled={page >= count} onClick={() => onChange(page + 1)}>
        <span aria-hidden="true">›</span>
      </button>
    </nav>
  )
}
