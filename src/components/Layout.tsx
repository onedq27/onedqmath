import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'

export default function Layout({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth()
  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <Link to="/" className="brand" aria-label="onedq math home">
            <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" height={32} />
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>Problems</NavLink>
            <NavLink to="/tests">Tests</NavLink>
            {profile?.isAdmin && <NavLink to="/admin">Admin</NavLink>}
            {profile ? (
              <NavLink to="/account">{profile.nickname}</NavLink>
            ) : (
              !session && <NavLink to="/login">Sign in</NavLink>
            )}
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <Link to="/privacy">Privacy</Link>
      </footer>
    </>
  )
}
