import { useState } from 'react'
import { Link } from 'react-router-dom'
import { listAdminTests, setTestActive, type TestRow } from '../../lib/adminApi'
import { useLoad } from './useLoad'

export default function Tests() {
  const tests = useLoad(listAdminTests)
  // Switches flipped on this page, by test id, laid over the loaded list.
  const [changed, setChanged] = useState<Record<number, boolean>>({})
  const [busy, setBusy] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isOn = (t: TestRow) => changed[t.id] ?? t.is_active
  const open = (tests.data ?? []).filter((t) => t.status === 'published' && isOn(t)).length

  async function flip(t: TestRow) {
    const value = !isOn(t)
    setBusy(t.id)
    setError(null)
    try {
      await setTestActive(t.id, value)
      setChanged((c) => ({ ...c, [t.id]: value }))
    } catch (e) {
      setError(`${t.title}: ${e instanceof Error ? e.message : 'Something went wrong.'}`)
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="stack">
      <div className="row admin-head">
        <h1>Tests</h1>
        <Link to="/admin/tests/new" className="btn btn-primary">New test</Link>
      </div>
      {tests.loading && <p className="muted">Loading...</p>}
      {tests.error && <p className="error" role="alert">{tests.error}</p>}
      {tests.data && <p className="muted">Open now: {open} of 4. A test that is off is hidden from users and cannot be started.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {tests.data && tests.data.length === 0 && <p className="muted">No tests yet.</p>}
      {tests.data && tests.data.length > 0 && (
        <div className="card table-card" style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Title</th><th>Status</th><th>On</th><th>Minutes</th><th>Problems</th><th /></tr>
            </thead>
            <tbody>
              {tests.data.map((t) => (
                <tr key={t.id}>
                  <td><Link to={`/admin/tests/${t.id}`}>{t.title}</Link></td>
                  <td><span className="badge" data-status={t.status}>{t.status}</span></td>
                  <td>
                    {t.status !== 'draft' && (
                      <button
                        type="button"
                        role="switch"
                        className="switch"
                        aria-checked={isOn(t)}
                        aria-label={`On: ${t.title}`}
                        disabled={busy === t.id}
                        onClick={() => void flip(t)}
                      />
                    )}
                  </td>
                  <td>{t.duration_minutes}</td>
                  <td>{t.problemCount}</td>
                  <td>{t.status !== 'draft' && <Link to={`/admin/tests/${t.id}/results`}>Results</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
