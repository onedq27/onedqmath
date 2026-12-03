import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type AuthCb = (event: string, session: unknown) => void
let authCb: AuthCb
const maybeSingle = vi.fn()
const signInWithOAuth = vi.fn()
const signInWithPassword = vi.fn()

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: (cb: AuthCb) => {
        authCb = cb
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
      signInWithOAuth: (...args: unknown[]) => signInWithOAuth(...args),
      signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  },
}))

import { AuthProvider, useAuth } from './AuthProvider'

function Probe() {
  const { loading, session, profile, profileError } = useAuth()
  return (
    <div data-testid="s">
      {JSON.stringify({ loading, signedIn: !!session, nick: profile?.nickname ?? null, profileError })}
    </div>
  )
}

const state = () => JSON.parse(screen.getByTestId('s').textContent!)
const session = { user: { id: 'u1' } }

function setup() {
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  )
}

beforeEach(() => {
  maybeSingle.mockReset()
  signInWithOAuth.mockReset().mockResolvedValue({ error: null })
  signInWithPassword.mockReset().mockResolvedValue({ error: null })
  sessionStorage.clear()
})

function Actions() {
  const { signInWithGoogle, signInWithPassword: withPassword } = useAuth()
  return (
    <>
      <button onClick={() => void signInWithGoogle('/t/5')}>google-safe</button>
      <button onClick={() => void signInWithGoogle('//evil.example')}>google-unsafe</button>
      <button onClick={() => void withPassword('a@b.co', 'longenough')}>password</button>
    </>
  )
}

describe('sign-in return path', () => {
  function setupActions() {
    render(
      <AuthProvider>
        <Actions />
      </AuthProvider>,
    )
  }

  it('stores a safe next path before going to Google, with no # in redirectTo', async () => {
    let storedWhenLeaving: string | null = null
    signInWithOAuth.mockImplementation(async () => {
      storedWhenLeaving = sessionStorage.getItem('onedq.next')
      return { error: null }
    })
    setupActions()
    await act(async () => screen.getByText('google-safe').click())
    expect(signInWithOAuth).toHaveBeenCalledTimes(1)
    expect(storedWhenLeaving).toBe('/t/5')
    const redirectTo = signInWithOAuth.mock.calls[0][0].options.redirectTo as string
    expect(redirectTo).not.toContain('#')
  })

  it('stores nothing for an unsafe next path', async () => {
    sessionStorage.setItem('onedq.next', '/stale')
    setupActions()
    await act(async () => screen.getByText('google-unsafe').click())
    expect(sessionStorage.getItem('onedq.next')).toBeNull()
  })

  it('email sign-in clears a stale stored path', async () => {
    sessionStorage.setItem('onedq.next', '/stale')
    setupActions()
    await act(async () => screen.getByText('password').click())
    expect(signInWithPassword).toHaveBeenCalled()
    expect(sessionStorage.getItem('onedq.next')).toBeNull()
  })
})

describe('AuthProvider', () => {
  it('stays loading after sign-in until the profile arrives', async () => {
    let resolve!: (v: unknown) => void
    maybeSingle.mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    act(() => authCb('INITIAL_SESSION', null))
    expect(state()).toMatchObject({ loading: false, signedIn: false })
    act(() => authCb('SIGNED_IN', session))
    expect(state()).toMatchObject({ loading: true, signedIn: true, nick: null })
    await act(async () => resolve({ data: { nickname: 'alice', is_admin: false }, error: null }))
    expect(state()).toMatchObject({ loading: false, nick: 'alice', profileError: false })
  })

  it('flags a failed fetch instead of reporting no profile', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'network' } })
    setup()
    act(() => authCb('INITIAL_SESSION', session))
    await waitFor(() => expect(state().loading).toBe(false))
    expect(state()).toMatchObject({ nick: null, profileError: true })
  })

  it('gives null profile and no error when there is no row', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null })
    setup()
    act(() => authCb('INITIAL_SESSION', session))
    await waitFor(() => expect(state().loading).toBe(false))
    expect(state()).toMatchObject({ nick: null, profileError: false })
  })
})
