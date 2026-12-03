import { useEffect } from 'react'
import { HashRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import { takeStoredNext } from './lib/nextPath'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import Catalog from './pages/Catalog'
import Problem from './pages/Problem'
import Login from './pages/Login'
import Nickname from './pages/Nickname'
import Tests from './pages/Tests'
import TestPage from './pages/TestPage'
import Leaderboard from './pages/Leaderboard'
import Account from './pages/Account'
import AdminApp from './pages/admin/AdminApp'
import NotFound from './pages/NotFound'
import Privacy from './pages/Privacy'

export function AppRoutes() {
  const { loading, session, profile, profileError, refreshProfile } = useAuth()
  const navigate = useNavigate()
  const ready = !loading && !!session && !!profile
  // Back from Google sign-in (after the nickname step for a new user): open the page the user came from.
  useEffect(() => {
    if (!ready) return
    const next = takeStoredNext()
    if (next) navigate(next, { replace: true })
  }, [ready, navigate])

  if (loading) {
    return (
      <Routes>
        <Route path="/privacy" element={<Privacy />} />
        <Route path="*" element={<p className="page muted">Loading...</p>} />
      </Routes>
    )
  }
  const needsGate = session && !profile
  return (
    <Routes>
      <Route path="/privacy" element={<Privacy />} />
      {needsGate ? (
        <Route
          path="*"
          element={
            profileError ? (
              <div className="page stack">
                <p className="error">We couldn't load your profile.</p>
                <div>
                  <button className="btn" onClick={() => void refreshProfile()}>Retry</button>
                </div>
              </div>
            ) : (
              <Nickname />
            )
          }
        />
      ) : (
        <>
          <Route path="/" element={<Catalog />} />
          <Route path="/p/:number" element={<Problem />} />
          <Route path="/login" element={<Login />} />
          <Route path="/tests" element={<Tests />} />
          <Route path="/t/:id" element={<TestPage />} />
          <Route path="/t/:id/leaderboard" element={<Leaderboard />} />
          <Route path="/account" element={<Account />} />
          <Route path="/admin/*" element={<AdminApp />} />
          <Route path="*" element={<NotFound />} />
        </>
      )}
    </Routes>
  )
}

export default function App() {
  if (!isConfigured) {
    return <p className="page">The site is not configured yet.</p>
  }
  return (
    <HashRouter>
      <Layout>
        <AppRoutes />
      </Layout>
    </HashRouter>
  )
}
