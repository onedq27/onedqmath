import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('./auth/AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('./lib/supabase', () => ({ isConfigured: true, supabase: {} }))
vi.mock('./pages/Catalog', () => ({ default: () => <p>CatalogPage</p> }))
vi.mock('./pages/Problem', () => ({ default: () => <p>ProblemPage</p> }))
vi.mock('./pages/Login', () => ({ default: () => <p>LoginPage</p> }))
vi.mock('./pages/Nickname', () => ({ default: () => <p>NicknameScreen</p> }))
vi.mock('./pages/Tests', () => ({ default: () => <p>TestsPage</p> }))
vi.mock('./pages/TestPage', () => ({ default: () => <p>TestPageX</p> }))
vi.mock('./pages/Leaderboard', () => ({ default: () => <p>LeaderboardPage</p> }))
vi.mock('./pages/Account', () => ({ default: () => <p>AccountPage</p> }))
vi.mock('./pages/Privacy', () => ({ default: () => <p>PrivacyPage</p> }))
vi.mock('./pages/admin/AdminApp', () => ({ default: () => <p>AdminPage</p> }))

import { AppRoutes } from './App'

const refreshProfile = vi.fn()
function setAuth(over: Record<string, unknown>) {
  auth.value = {
    loading: false,
    session: { user: { id: 'u' } },
    profile: null,
    profileError: false,
    refreshProfile,
    ...over,
  }
}
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )

beforeEach(() => {
  refreshProfile.mockReset()
  sessionStorage.clear()
})

describe('AppRoutes gate', () => {
  it('shows a retry message when the profile failed to load', async () => {
    setAuth({ profileError: true })
    renderAt('/')
    expect(screen.getByText("We couldn't load your profile.")).toBeInTheDocument()
    expect(screen.queryByText('NicknameScreen')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(refreshProfile).toHaveBeenCalledTimes(1)
  })

  it('shows the nickname screen when signed in without a profile', () => {
    setAuth({})
    renderAt('/tests')
    expect(screen.getByText('NicknameScreen')).toBeInTheDocument()
  })

  it('keeps /privacy reachable in both cases and while loading', () => {
    setAuth({ profileError: true })
    const first = renderAt('/privacy')
    expect(screen.getByText('PrivacyPage')).toBeInTheDocument()
    first.unmount()
    setAuth({})
    const second = renderAt('/privacy')
    expect(screen.getByText('PrivacyPage')).toBeInTheDocument()
    second.unmount()
    setAuth({ loading: true, session: null })
    renderAt('/privacy')
    expect(screen.getByText('PrivacyPage')).toBeInTheDocument()
  })
})

describe('return after Google sign-in', () => {
  const profile = { nickname: 'alice', isAdmin: false }
  const renderWithRerender = (path: string) => {
    const ui = () => (
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    )
    const r = render(ui())
    return () => r.rerender(ui())
  }

  it('goes to the stored page once the profile exists, and only once', async () => {
    sessionStorage.setItem('onedq.next', '/t/5')
    setAuth({})
    const rerender = renderWithRerender('/')
    expect(screen.getByText('NicknameScreen')).toBeInTheDocument()
    expect(sessionStorage.getItem('onedq.next')).toBe('/t/5') // kept through the nickname step

    setAuth({ profile })
    rerender()
    await waitFor(() => expect(screen.getByText('TestPageX')).toBeInTheDocument())
    expect(sessionStorage.getItem('onedq.next')).toBeNull()
  })

  it('does nothing when nothing is stored', () => {
    setAuth({ profile })
    renderAt('/')
    expect(screen.getByText('CatalogPage')).toBeInTheDocument()
  })

  it('ignores and removes an unsafe stored value', () => {
    sessionStorage.setItem('onedq.next', '//evil.example')
    setAuth({ profile })
    renderAt('/')
    expect(screen.getByText('CatalogPage')).toBeInTheDocument()
    expect(sessionStorage.getItem('onedq.next')).toBeNull()
  })

  it('waits while signed out', () => {
    sessionStorage.setItem('onedq.next', '/t/5')
    setAuth({ session: null })
    renderAt('/')
    expect(screen.getByText('CatalogPage')).toBeInTheDocument()
    expect(sessionStorage.getItem('onedq.next')).toBe('/t/5')
  })
})
