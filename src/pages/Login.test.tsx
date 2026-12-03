import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  value: {} as Record<string, unknown>,
}))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))

const getSession = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ supabase: { auth: { getSession } } }))

const api = vi.hoisted(() => ({ setNickname: vi.fn() }))
vi.mock('../lib/api', () => api)

import Login from './Login'

const signInWithGoogle = vi.fn()
const signInWithPassword = vi.fn()
const signUp = vi.fn()
const refreshProfile = vi.fn()

function renderAt(path = '/login') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/account" element={<p>AccountPage</p>} />
        <Route path="/" element={<p>HomePage</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function fill(email: string, password: string) {
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.type(screen.getByLabelText('Password'), password)
}

beforeEach(() => {
  signInWithGoogle.mockReset().mockResolvedValue(undefined)
  signInWithPassword.mockReset().mockResolvedValue(undefined)
  signUp.mockReset().mockResolvedValue(undefined)
  getSession.mockReset().mockResolvedValue({ data: { session: null } })
  api.setNickname.mockReset().mockResolvedValue(undefined)
  refreshProfile.mockReset().mockResolvedValue(undefined)
  auth.value = { session: null, signInWithGoogle, signInWithPassword, signUp, refreshProfile }
})

describe('Login', () => {
  it('rejects a short password without calling auth', async () => {
    renderAt()
    await fill('a@b.co', '12345')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('alert')).toHaveTextContent('at least 8 characters')
    expect(signInWithPassword).not.toHaveBeenCalled()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('shows the error of a rejected sign-in', async () => {
    signInWithPassword.mockRejectedValue(new Error('Invalid login credentials'))
    renderAt()
    await fill('a@b.co', 'longenough')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Wrong email or password.')).toBeInTheDocument()
  })

  it('continues with Google', async () => {
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(signInWithGoogle).toHaveBeenCalledTimes(1)
  })

  it('asks to confirm the email when sign-up gives no session', async () => {
    renderAt()
    await userEvent.click(screen.getByRole('tab', { name: 'Create account' }))
    await userEvent.type(screen.getByLabelText(/Nickname/), 'math_fan')
    await fill('a@b.co', 'longenough')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(signUp).toHaveBeenCalledWith('a@b.co', 'longenough')
    expect(await screen.findByText('Check your email to confirm your account.')).toBeInTheDocument()
  })

  it('shows no confirm message when sign-up already produced a session', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u' } } } })
    renderAt()
    await userEvent.click(screen.getByRole('tab', { name: 'Create account' }))
    await userEvent.type(screen.getByLabelText(/Nickname/), 'math_fan')
    await fill('a@b.co', 'longenough')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(signUp).toHaveBeenCalled()
    expect(screen.queryByText('Check your email to confirm your account.')).not.toBeInTheDocument()
    expect(api.setNickname).toHaveBeenCalledWith('math_fan')
    expect(refreshProfile).toHaveBeenCalled()
  })

  it('opens in create-account mode with mode=signup', async () => {
    renderAt('/login?mode=signup&next=/p/2')
    expect(screen.getByRole('heading', { name: 'Create account' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/Nickname/), 'math_fan')
    await fill('a@b.co', 'longenough')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(signUp).toHaveBeenCalledWith('a@b.co', 'longenough')
  })

  it('opens in sign-in mode without mode=signup', () => {
    renderAt('/login?next=/p/2')
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('passes the safe next path to Google sign-in', async () => {
    renderAt('/login?next=/t/5')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(signInWithGoogle).toHaveBeenCalledWith('/t/5')
  })

  it('passes / to Google sign-in for an unsafe next', async () => {
    renderAt('/login?next=//evil.example')
    await userEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    expect(signInWithGoogle).toHaveBeenCalledWith('/')
  })

  it('redirects a signed-in user to a safe next path', () => {
    auth.value = { ...auth.value, session: { user: { id: 'u' } } }
    renderAt('/login?next=/account')
    expect(screen.getByText('AccountPage')).toBeInTheDocument()
  })

  it('ignores an unsafe next value', () => {
    auth.value = { ...auth.value, session: { user: { id: 'u' } } }
    renderAt('/login?next=//evil.example')
    expect(screen.getByText('HomePage')).toBeInTheDocument()
  })

  it('asks for a proper nickname before creating the account', async () => {
    renderAt('/login?mode=signup')
    await userEvent.type(screen.getByLabelText(/Nickname/), 'a b')
    await fill('a@b.co', 'longenough')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(screen.getByRole('alert')).toHaveTextContent('3 to 20 letters')
    expect(signUp).not.toHaveBeenCalled()
  })

  it('points an existing email to sign-in', async () => {
    signUp.mockRejectedValue(new Error('User already registered'))
    renderAt('/login?mode=signup')
    await userEvent.type(screen.getByLabelText(/Nickname/), 'math_fan')
    await fill('a@b.co', 'longenough')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('This email already has an account. Sign in instead.')).toBeInTheDocument()
  })

  it('shows and hides the password', async () => {
    renderAt()
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text')
  })
})
