import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ loading: false, profile: null as { nickname: string; isAdmin: boolean } | null }))
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => auth }))
vi.mock('./Problems', () => ({ default: () => <p>problems list</p> }))

import AdminApp from './AdminApp'

describe('AdminApp', () => {
  it('shows the not-found page to a non-admin', () => {
    auth.profile = { nickname: 'sam', isAdmin: false }
    render(<MemoryRouter initialEntries={['/']}><AdminApp /></MemoryRouter>)
    expect(screen.getByText('Page not found')).toBeInTheDocument()
    expect(screen.queryByText('problems list')).toBeNull()
  })
  it('shows Loading, not the not-found page, while the profile loads', () => {
    auth.loading = true
    auth.profile = null
    render(<MemoryRouter initialEntries={['/']}><AdminApp /></MemoryRouter>)
    auth.loading = false
    expect(screen.getByText('Loading...')).toBeInTheDocument()
    expect(screen.queryByText('Page not found')).toBeNull()
  })
  it('shows the admin screens to the admin', () => {
    auth.profile = { nickname: 'boss', isAdmin: true }
    render(<MemoryRouter initialEntries={['/']}><AdminApp /></MemoryRouter>)
    expect(screen.getByText('problems list')).toBeInTheDocument()
  })
})
