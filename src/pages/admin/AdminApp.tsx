import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import NotFound from '../NotFound'
import Problems from './Problems'
import ProblemEdit from './ProblemEdit'
import Taxonomy from './Taxonomy'
import Tests from './Tests'
import TestEdit from './TestEdit'
import TestResults from './TestResults'
import Users from './Users'

export default function AdminApp() {
  const { profile, loading } = useAuth()
  const { pathname } = useLocation()
  // The problem editor lives under /admin/problems: it belongs to the Problems tab.
  const onProblems = pathname === '/admin' || pathname === '/admin/' || pathname.startsWith('/admin/problems')
  if (loading) return <p className="page muted">Loading...</p>
  if (!profile?.isAdmin) return <NotFound />

  return (
    <div className="page stack admin">
      <nav className="admin-nav" aria-label="Admin">
        <NavLink to="/admin" end className={onProblems ? 'active' : undefined}>Problems</NavLink>
        <NavLink to="/admin/tests">Tests</NavLink>
        <NavLink to="/admin/taxonomy">Levels and topics</NavLink>
        <NavLink to="/admin/users">Users</NavLink>
      </nav>
      <Routes>
        <Route index element={<Problems />} />
        <Route path="problems/new" element={<ProblemEdit />} />
        <Route path="problems/:id" element={<ProblemEdit />} />
        <Route path="taxonomy" element={<Taxonomy />} />
        <Route path="tests" element={<Tests />} />
        <Route path="tests/new" element={<TestEdit />} />
        <Route path="tests/:id" element={<TestEdit />} />
        <Route path="tests/:id/results" element={<TestResults />} />
        <Route path="users" element={<Users />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  )
}
