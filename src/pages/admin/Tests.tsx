import { Link } from 'react-router-dom'
import { listAdminTests } from '../../lib/adminApi'
import { useLoad } from './useLoad'

export default function Tests() {
  const tests = useLoad(listAdminTests)
  return (
    <div className="stack">
      <div className="row admin-head">
        <h1>Tests</h1>
        <Link to="/admin/tests/new" className="btn btn-primary">New test</Link>
      </div>
      {tests.loading && <p className="muted">Loading...</p>}
      {tests.error && <p className="error" role="alert">{tests.error}</p>}
      {tests.data && tests.data.length === 0 && <p className="muted">No tests yet.</p>}
      {tests.data && tests.data.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Title</th><th>Status</th><th>Minutes</th><th>Problems</th><th /></tr>
            </thead>
            <tbody>
              {tests.data.map((t) => (
                <tr key={t.id}>
                  <td><Link to={`/admin/tests/${t.id}`}>{t.title}</Link></td>
                  <td><span className="badge">{t.status}</span></td>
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
