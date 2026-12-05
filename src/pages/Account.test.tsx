import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('../lib/api', async (orig) => ({
  ...(await orig<typeof import('../lib/api')>()),
  setNickname: vi.fn(),
  catalog: vi.fn(),
  deleteAccount: vi.fn(),
}))

import * as api from '../lib/api'
import Account from './Account'

const signOut = vi.fn()
const refreshProfile = vi.fn()

function renderAccount() {
  return render(
    <MemoryRouter initialEntries={['/account']}>
      <Routes>
        <Route path="/account" element={<Account />} />
        <Route path="/login" element={<p>LoginPage</p>} />
        <Route path="/" element={<p>HomePage</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  signOut.mockReset().mockResolvedValue(undefined)
  refreshProfile.mockReset().mockResolvedValue(undefined)
  vi.mocked(api.setNickname).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.deleteAccount).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.catalog).mockReset().mockResolvedValue([
    { number: 1, title: 'a', level_id: 1, topic_ids: [1], is_free: true, solved: true, image_path: null },
    { number: 2, title: 'b', level_id: 1, topic_ids: [1], is_free: false, solved: false, image_path: null },
  ] as never)
  auth.value = {
    session: { user: { id: 'u', email: 'alice@example.test' } },
    profile: { nickname: 'Alice', isAdmin: false },
    signOut,
    refreshProfile,
  }
})

describe('Account', () => {
  it('redirects a signed-out visitor to login', () => {
    auth.value = { ...auth.value, session: null, profile: null }
    renderAccount()
    expect(screen.getByText('LoginPage')).toBeInTheDocument()
  })

  it('renames and refreshes the profile', async () => {
    renderAccount()
    await userEvent.click(screen.getByRole('button', { name: 'Edit nickname' }))
    const input = screen.getByLabelText('Nickname')
    await userEvent.clear(input)
    await userEvent.type(input, 'Bob')
    await userEvent.click(screen.getByRole('button', { name: 'Save nickname' }))
    expect(api.setNickname).toHaveBeenCalledWith('Bob')
    expect(refreshProfile).toHaveBeenCalled()
  })

  it('maps nickname_taken to a message', async () => {
    vi.mocked(api.setNickname).mockRejectedValue(new api.ApiError('nickname_taken', 'x'))
    renderAccount()
    await userEvent.click(screen.getByRole('button', { name: 'Edit nickname' }))
    const input = screen.getByLabelText('Nickname')
    await userEvent.clear(input)
    await userEvent.type(input, 'Bob')
    await userEvent.click(screen.getByRole('button', { name: 'Save nickname' }))
    expect(await screen.findByText('That nickname is already taken.')).toBeInTheDocument()
  })

  it('deletes only after the nickname is typed, then signs out and goes home', async () => {
    renderAccount()
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }))
    const confirm = screen.getByRole('button', { name: 'Delete my account' })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText(/Type your nickname/), 'Alice')
    await userEvent.click(confirm)
    expect(api.deleteAccount).toHaveBeenCalled()
    expect(signOut).toHaveBeenCalled()
    expect(await screen.findByText('HomePage')).toBeInTheDocument()
  })

  it('still goes home when sign-out fails after a successful delete', async () => {
    signOut.mockRejectedValue(new Error('invalid session'))
    renderAccount()
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }))
    await userEvent.type(screen.getByLabelText(/Type your nickname/), 'Alice')
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }))
    expect(await screen.findByText('HomePage')).toBeInTheDocument()
    expect(screen.queryByText(/Could not delete/)).not.toBeInTheDocument()
  })

  it('shows who is signed in and their progress', async () => {
    renderAccount()
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeInTheDocument()
    expect(screen.getByText('alice@example.test')).toBeInTheDocument()
    expect(await screen.findByText('Problems solved')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My tests and results' })).toHaveAttribute('href', '/tests')
  })

  it('signs out and goes home', async () => {
    renderAccount()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('HomePage')).toBeInTheDocument()
  })
})
