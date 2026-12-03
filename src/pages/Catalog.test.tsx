import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Catalog from './Catalog'

const api = vi.hoisted(() => ({ catalog: vi.fn() }))
vi.mock('../lib/api', () => api)
const tax = vi.hoisted(() => ({ fetchLevels: vi.fn(), fetchTopics: vi.fn() }))
vi.mock('../lib/taxonomy', () => tax)
const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))

const rows = [
  { number: 1, title: 'Free one', level_id: 1, topic_id: 1, is_free: true, has_video: true, solved: false },
  { number: 2, title: 'Locked two', level_id: 2, topic_id: 1, is_free: false, has_video: true, solved: false },
]

beforeEach(() => {
  vi.resetAllMocks()
  api.catalog.mockResolvedValue(rows)
  tax.fetchLevels.mockResolvedValue([
    { id: 1, name: 'Easy', sort_order: 1 },
    { id: 2, name: 'Hard', sort_order: 2 },
  ])
  tax.fetchTopics.mockResolvedValue([{ id: 1, name: 'Algebra', sort_order: 1 }])
})

function renderPage() {
  return render(
    <MemoryRouter>
      <Catalog />
    </MemoryRouter>,
  )
}

describe('Catalog', () => {
  it('links a locked row to login for a guest', async () => {
    auth.value = { loading: false, session: null, profile: null }
    renderPage()
    const link = await screen.findByRole('link', { name: /Locked two/ })
    expect(link).toHaveAttribute('href', '/login?mode=signup&next=/p/2')
    expect(screen.getByRole('link', { name: /Free one/ })).toHaveAttribute('href', '/p/1')
  })

  it('links a locked row to the problem for a signed-in user', async () => {
    auth.value = { loading: false, session: { user: { id: 'u' } }, profile: { nickname: 'n', isAdmin: false } }
    renderPage()
    expect(await screen.findByRole('link', { name: /Locked two/ })).toHaveAttribute('href', '/p/2')
  })

  it('hides other rows when a level is chosen', async () => {
    auth.value = { loading: false, session: null, profile: null }
    renderPage()
    await screen.findByRole('link', { name: /Free one/ })
    await userEvent.click(screen.getByRole('button', { name: 'Hard' }))
    expect(screen.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('link', { name: /Free one/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Locked two/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'All levels' }))
    expect(screen.getByRole('link', { name: /Free one/ })).toBeInTheDocument()
  })
})
