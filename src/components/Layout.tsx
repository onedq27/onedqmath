import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { applyTheme, currentTheme, saveTheme, type Theme } from '../lib/theme'

export default function Layout({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth()
  const [theme, setTheme] = useState<Theme>(currentTheme)
  useEffect(() => applyTheme(theme), [theme])
  const logo = `url(${import.meta.env.BASE_URL}logo.png)`
  const other: Theme = theme === 'dark' ? 'light' : 'dark'
  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <Link to="/" className="brand" aria-label="onedq math home">
            {/* the logo as a mask, so it takes the theme's accent colour */}
            <span className="brand-mark" style={{ WebkitMaskImage: logo, maskImage: logo }} />
          </Link>
          <nav className="nav" aria-label="Main">
            {profile?.isAdmin && <NavLink to="/admin">Admin</NavLink>}
            {profile ? (
              <NavLink to="/account">{profile.nickname}</NavLink>
            ) : (
              !session && <NavLink to="/login">Sign in</NavLink>
            )}
            <button
              type="button"
              className="theme-toggle"
              aria-label={`Switch to ${other} theme`}
              title={`Switch to ${other} theme`}
              onClick={() => {
                saveTheme(other)
                setTheme(other)
              }}
            >
              <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
            </button>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <span>onedq math · <Link to="/privacy">Privacy</Link></span>
        <a href="https://www.youtube.com/@onedqonedq" target="_blank" rel="noopener noreferrer">Watch the videos on YouTube ↗</a>
      </footer>
    </>
  )
}
