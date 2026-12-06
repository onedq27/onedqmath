import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Catalog from './Catalog'

const api = vi.hoisted(() => ({
  catalog: vi.fn(),
  activeTests: vi.fn(),
  figureUrl: (path: string | null) => (path ? `https://x.test/${path}` : null),
}))
vi.mock('../lib/api', () => api)
const tax = vi.hoisted(() => ({ fetchLevels: vi.fn(), fetchTopics: vi.fn() }))
vi.mock('../lib/taxonomy', () => tax)
const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))

const rows = [
  { number: 1, title: 'Free one', level_id: 1, topic_ids: [1], is_free: true, has_video: true, solved: false },
  { number: 2, title: 'Locked two', level_id: 2, topic_ids: [1], is_free: false, has_video: true, solved: false },
]

beforeEach(() => {
  vi.resetAllMocks()
  api.catalog.mockResolvedValue(rows)
  api.activeTests.mockResolvedValue([])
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
    await userEvent.click(screen.getByRole('button', { name: 'Level: All' }))
    await userEvent.click(screen.getByRole('option', { name: 'Hard' }))
    expect(screen.getByRole('button', { name: 'Level: Hard' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Free one/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Locked two/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByRole('link', { name: /Free one/ })).toBeInTheDocument()
  })

  it('shows the open tests beside the list and sends a guest to sign up', async () => {
    auth.value = { loading: false, session: null, profile: null }
    api.activeTests.mockResolvedValue([{ id: 7, title: 'Weekly', duration_minutes: 10, problem_count: 5, my_state: null }])
    renderPage()
    expect(await screen.findByRole('link', { name: /Weekly/ })).toHaveAttribute('href', '/login?mode=signup&next=/t/7')
  })

  it('links a signed-in user straight to the test', async () => {
    auth.value = { loading: false, session: { user: { id: 'u' } }, profile: { nickname: 'n', isAdmin: false } }
    api.activeTests.mockResolvedValue([{ id: 7, title: 'Weekly', duration_minutes: 10, problem_count: 5, my_state: 'in_progress' }])
    renderPage()
    expect(await screen.findByRole('link', { name: /Weekly.*Continue/ })).toHaveAttribute('href', '/t/7')
    expect(screen.getByRole('link', { name: 'All tests and results' })).toHaveAttribute('href', '/tests')
  })

  it('greets a guest with a sign-up button and filters by search', async () => {
    auth.value = { loading: false, session: null, profile: null }
    renderPage()
    await screen.findByRole('link', { name: /Free one/ })
    expect(screen.getByRole('link', { name: 'Create free account' })).toHaveAttribute('href', '/login?mode=signup')
    await userEvent.type(screen.getByLabelText('Search problems'), 'locked')
    expect(screen.queryByRole('link', { name: /Free one/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Locked two/ })).toBeInTheDocument()
  })

  it('filters by solved and not solved for a signed-in user only', async () => {
    auth.value = { loading: false, session: null, profile: null }
    const guest = renderPage()
    await screen.findByRole('link', { name: /Free one/ })
    expect(screen.queryByRole('button', { name: /^Status/ })).toBeNull()
    guest.unmount()

    auth.value = { loading: false, session: { user: { id: 'u' } }, profile: { nickname: 'n', isAdmin: false } }
    api.catalog.mockResolvedValue([{ ...rows[0], solved: true }, rows[1]])
    renderPage()
    await screen.findByRole('link', { name: /Free one/ })
    await userEvent.click(screen.getByRole('button', { name: 'Status: All' }))
    await userEvent.click(screen.getByRole('option', { name: 'Not solved' }))
    expect(screen.queryByRole('link', { name: /Free one/ })).toBeNull()
    expect(screen.getByRole('link', { name: /Locked two/ })).toBeInTheDocument()
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}')
    expect(screen.getByRole('button', { name: 'Status: Solved' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Free one/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Locked two/ })).toBeNull()
  })

  it('sorts easiest first by default and offers other orders', async () => {
    auth.value = { loading: false, session: null, profile: null }
    api.catalog.mockResolvedValue([rows[1], rows[0], { ...rows[0], number: 3, title: 'Third' }])
    renderPage()
    await screen.findByRole('link', { name: /Free one/ })
    const titles = () => screen.getAllByRole('link').map((a) => a.textContent ?? '').filter((t) => /one|two|Third/.test(t))
    const order = () => titles().map((t) => (/Free one/.test(t) ? 1 : /Locked two/.test(t) ? 2 : 3))
    expect(order()).toEqual([1, 3, 2])
    await userEvent.click(screen.getByRole('button', { name: 'Sort: Easiest first' }))
    await userEvent.click(screen.getByRole('option', { name: 'Hardest first' }))
    expect(order()).toEqual([2, 1, 3])
    await userEvent.click(screen.getByRole('button', { name: 'Sort: Hardest first' }))
    await userEvent.click(screen.getByRole('option', { name: 'Newest first' }))
    expect(order()).toEqual([3, 2, 1])
  })

  describe('with several topics', () => {
    beforeEach(() => {
      auth.value = { loading: false, session: null, profile: null }
      tax.fetchTopics.mockResolvedValue([
        { id: 1, name: 'Algebra', sort_order: 1 },
        { id: 2, name: 'Unknowns', sort_order: 2 },
      ])
      api.catalog.mockResolvedValue([
        { ...rows[0], topic_ids: [1, 2] },
        { ...rows[1], is_free: true, topic_ids: [1] },
        { ...rows[0], number: 3, title: 'Bare three', topic_ids: [] },
      ])
    })

    it('shows every topic of a problem on its card', async () => {
      renderPage()
      const card = await screen.findByRole('link', { name: /Free one/ })
      expect(card).toHaveTextContent('Algebra')
      expect(card).toHaveTextContent('Unknowns')
      expect(screen.getByRole('link', { name: /Locked two/ })).not.toHaveTextContent('Unknowns')
    })

    it('puts the level on the picture, not in the line of topics', async () => {
      renderPage()
      const card = await screen.findByRole('link', { name: /Free one/ })
      const level = within(card).getByText('Easy')
      expect(level.closest('.problem-thumb')).not.toBeNull()
      expect(level.closest('.problem-card-meta')).toBeNull()
    })

    it('keeps a problem that has the chosen topic among others', async () => {
      renderPage()
      await screen.findByRole('link', { name: /Free one/ })
      await userEvent.click(screen.getByRole('button', { name: 'Topic: All' }))
      await userEvent.click(screen.getByRole('option', { name: 'Unknowns' }))
      expect(screen.getByRole('link', { name: /Free one/ })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /Locked two/ })).toBeNull()
      expect(screen.queryByRole('link', { name: /Bare three/ })).toBeNull()
    })

    it('still lists the problems while the database has not been upgraded (rows without topic_ids)', async () => {
      const { topic_ids: _gone, ...old } = rows[0]
      api.catalog.mockResolvedValue([{ ...old, topic_id: 1 }])
      renderPage()
      expect(await screen.findByRole('link', { name: /Free one/ })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Topic: All' }))
      await userEvent.click(screen.getByRole('option', { name: 'Unknowns' }))
      expect(screen.queryByRole('link', { name: /Free one/ })).toBeNull()
    })

    it('shows a problem that has no topic', async () => {
      renderPage()
      expect(await screen.findByRole('link', { name: /Bare three/ })).toBeInTheDocument()
    })
  })

  describe('pages', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      number: i + 1, title: `Problem no ${i + 1}.`, level_id: i < 30 ? 1 : 2, topic_ids: [1], is_free: true, has_video: false, solved: false,
    }))

    beforeEach(() => {
      auth.value = { loading: false, session: null, profile: null }
      api.catalog.mockResolvedValue(many)
    })

    it('shows 15 problems a page and moves with the page buttons', async () => {
      renderPage()
      await screen.findByRole('link', { name: /Problem no 1\./ })
      expect(screen.getByRole('link', { name: /Problem no 15\./ })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /Problem no 16\./ })).toBeNull()
      const pages = screen.getByRole('navigation', { name: 'Pages' })
      expect(within(pages).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page')
      await userEvent.click(within(pages).getByRole('button', { name: 'Page 4' }))
      expect(screen.getByRole('link', { name: /Problem no 60\./ })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: /Problem no 1\./ })).toBeNull()
      expect(within(pages).getByRole('button', { name: 'Next page' })).toBeDisabled()
      await userEvent.click(within(pages).getByRole('button', { name: 'Previous page' }))
      expect(screen.getByRole('link', { name: /Problem no 31\./ })).toBeInTheDocument()
    })

    it('finds a problem by its number, with or without #', async () => {
      api.catalog.mockResolvedValue(many.map((r) => ({ ...r, title: `Title ${String.fromCharCode(65 + (r.number % 26))}` })))
      renderPage()
      const box = await screen.findByPlaceholderText('Search by title or number')
      await userEvent.type(box, '37')
      expect(screen.getAllByRole('link', { name: /Title/ })).toHaveLength(1)
      expect(screen.getByRole('link', { name: /Title/ })).toHaveAttribute('href', '/p/37')
      await userEvent.clear(box)
      await userEvent.type(box, ' #8 ')
      expect(screen.getAllByRole('link', { name: /Title/ })).toHaveLength(1)
      expect(screen.getByRole('link', { name: /Title/ })).toHaveAttribute('href', '/p/8')
    })

    it('goes back to the first page when a filter changes', async () => {
      renderPage()
      await screen.findByRole('link', { name: /Problem no 1\./ })
      await userEvent.click(screen.getByRole('button', { name: 'Page 2' }))
      await userEvent.click(screen.getByRole('button', { name: 'Level: All' }))
      await userEvent.click(screen.getByRole('option', { name: 'Hard' }))
      expect(screen.getByRole('link', { name: /Problem no 31\./ })).toBeInTheDocument()
    })

    it('has no page buttons when everything fits on one page', async () => {
      api.catalog.mockResolvedValue(many.slice(0, 5))
      renderPage()
      await screen.findByRole('link', { name: /Problem no 1\./ })
      expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull()
    })
  })
})
