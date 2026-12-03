import { listUsers } from '../../lib/adminApi'
import { useLoad } from './useLoad'

export default function Users() {
  const users = useLoad(listUsers)
  return (
    <div className="stack">
      <h1>Users</h1>
      {users.loading && <p className="muted">Loading...</p>}
      {users.error && <p className="error" role="alert">{users.error}</p>}
      {users.data && users.data.length === 0 && <p className="muted">No users yet.</p>}
      {users.data && users.data.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr><th>Nickname</th><th>Status</th><th>Joined</th><th>Problems solved</th><th>Tests taken</th></tr>
            </thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id}>
                  <td>{u.nickname}</td>
                  <td>{u.deletedAt ? <span className="muted">Deleted {new Date(u.deletedAt).toLocaleDateString()}</span> : 'Active'}</td>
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
