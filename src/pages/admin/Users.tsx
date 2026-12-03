import { listUsers } from '../../lib/adminApi'
import { useLoad } from './useLoad'

export default function Users() {
  const users = useLoad(listUsers)
  return (
    <div className="stack">
      <div className="row admin-head">
        <h1>Users</h1>
        {users.data && <span className="muted">{users.data.filter((u) => !u.deletedAt).length} active</span>}
      </div>
      {users.loading && <p className="muted">Loading...</p>}
      {users.error && <p className="error" role="alert">{users.error}</p>}
      {users.data && users.data.length === 0 && <p className="muted">No users yet.</p>}
      {users.data && users.data.length > 0 && (
        <div className="card table-card" style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Nickname</th><th>Status</th><th>Joined</th><th>Problems solved</th><th>Tests taken</th></tr>
            </thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id}>
                  <td>
                    <span className="user-cell">
                      <span className="avatar avatar-sm" aria-hidden="true">{u.nickname.charAt(0).toUpperCase()}</span>
                      {u.nickname}
                    </span>
                  </td>
                  <td>{u.deletedAt ? (
                      <span className="badge" data-status="closed">Deleted {new Date(u.deletedAt).toLocaleDateString()}</span>
                    ) : (
                      <span className="badge" data-status="published">Active</span>
                    )}</td>
                  <td>{u.joined ? new Date(u.joined).toLocaleDateString() : '-'}</td>
                  <td>{u.solved}</td>
                  <td>{u.testsTaken}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
