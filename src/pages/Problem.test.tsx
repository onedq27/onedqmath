import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../lib/api'
import type { Problem as ProblemData } from '../lib/types'
import Problem from './Problem'

const api = vi.hoisted(() => ({
  getProblem: vi.fn(),
  checkAnswer: vi.fn(),
  getSolution: vi.fn(),
  catalog: vi.fn(),
}))
vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return { ...actual, ...api, figureUrl: (p: string | null) => (p ? `https://img/${p}` : null) }
})
const tax = vi.hoisted(() => ({ fetchLevels: vi.fn(), fetchTopics: vi.fn() }))
vi.mock('../lib/taxonomy', () => tax)
const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))

const problem: ProblemData = {
  number: 7,
  title: 'Sample title',
  statement: 'Sample statement',
  image_path: 'a.png',
  level_id: 1,
  topic_ids: [1],
  answer_type: 'number',
  video_url: 'https://example.com/v',
  is_free: true,
  choices: [],
  attempted: false,
  solved: false,
}

const signedIn = { loading: false, session: { user: { id: 'u' } }, profile: { nickname: 'n', isAdmin: false } }
const guest = { loading: false, session: null, profile: null }

function renderPage(at = '/p/7') {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/p/:number" element={<Problem />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  auth.value = signedIn
  api.getProblem.mockResolvedValue(problem)
  api.catalog.mockResolvedValue([
    { number: 5, title: 'Five', level_id: 1, topic_ids: [1], is_free: true, has_video: false, solved: false, image_path: null },
    { number: 7, title: 'Sample title', level_id: 1, topic_ids: [1], is_free: true, has_video: false, solved: false, image_path: null },
    { number: 9, title: 'Nine', level_id: 1, topic_ids: [1], is_free: true, has_video: false, solved: false, image_path: null },
  ])
  tax.fetchLevels.mockResolvedValue([{ id: 1, name: 'Easy', sort_order: 1 }])
  tax.fetchTopics.mockResolvedValue([
    { id: 1, name: 'Algebra', sort_order: 1 },
    { id: 2, name: 'Unknowns', sort_order: 2 },
    { id: 3, name: 'Circles', sort_order: 3 },
  ])
})

describe('Problem page', () => {
  it('shows the level and every topic of the problem', async () => {
    api.getProblem.mockResolvedValue({ ...problem, topic_ids: [1, 2] })
    renderPage()
    const tags = await screen.findByRole('list', { name: 'Level and topics' })
    await waitFor(() => expect(tags).toHaveTextContent('Easy'))
    expect(tags).toHaveTextContent('Algebra')
    expect(tags).toHaveTextContent('Unknowns')
    expect(tags).not.toHaveTextContent('Circles')
  })

  it('still shows the problem when the level and topic names cannot be loaded', async () => {
    tax.fetchTopics.mockRejectedValue(new Error('offline'))
    renderPage()
    expect(await screen.findByText('Sample statement')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Level and topics' })).toBeNull()
  })

  it('enables the solution button for a signed-in user before any check', async () => {
    renderPage()
    expect(await screen.findByRole('button', { name: 'Show solution' })).toBeEnabled()
  })

  it('shows a sign-up link instead of the button for a guest', async () => {
    auth.value = guest
    renderPage()
    const link = await screen.findByRole('link', { name: 'Sign up to see the solution' })
    expect(link).toHaveAttribute('href', '/login?mode=signup&next=/p/7')
    expect(screen.queryByRole('button', { name: 'Show solution' })).toBeNull()
  })

  it('loads the solution once and shows the answer alone when solution is null', async () => {
    api.getSolution.mockResolvedValue({ answer: 'ANS-X', solution: null })
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Show solution' }))
    expect(await screen.findByText('ANS-X')).toBeInTheDocument()
    expect(api.getSolution).toHaveBeenCalledTimes(1)
    expect(api.getSolution).toHaveBeenCalledWith(7)
  })

  it('shows a sign-up prompt on login_required', async () => {
    api.getProblem.mockRejectedValue(new ApiError('login_required', 'login_required'))
    renderPage()
    expect(await screen.findByRole('link', { name: 'Sign up to continue' })).toHaveAttribute(
      'href',
      '/login?mode=signup&next=/p/7',
    )
    expect(screen.getByRole('link', { name: '← All problems' })).toHaveAttribute('href', '/')
  })

  it('shows not found on not_found', async () => {
    api.getProblem.mockRejectedValue(new ApiError('not_found', 'not_found'))
    renderPage()
    expect(await screen.findByText('Page not found')).toBeInTheDocument()
  })

  it('shows a generic message on unknown errors', async () => {
    api.getProblem.mockRejectedValue(new ApiError('unknown', 'boom'))
    renderPage()
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
  })

  it('disables Check while empty, marks solved on correct', async () => {
    api.checkAnswer.mockResolvedValue(true)
    renderPage()
    const check = await screen.findByRole('button', { name: 'Check' })
    expect(check).toBeDisabled()
    await userEvent.type(screen.getByRole('textbox'), '12,5')
    await userEvent.click(check)
    expect(await screen.findByText('Correct')).toBeInTheDocument()
    expect(api.checkAnswer).toHaveBeenCalledWith(7, '12,5')
  })

  it('keeps the input after a wrong answer', async () => {
    api.checkAnswer.mockResolvedValue(false)
    renderPage()
    await userEvent.type(await screen.findByRole('textbox'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('Not quite, try again')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('3'))
  })

  it('links to the previous and the next published problem, skipping numbers that are not there', async () => {
    renderPage()
    const nav = await screen.findByRole('navigation', { name: 'Previous and next problem' })
    await waitFor(() => expect(within(nav).getByRole('link', { name: /Previous.*Five/ })).toHaveAttribute('href', '/p/5'))
    expect(within(nav).getByRole('link', { name: /Next.*Nine/ })).toHaveAttribute('href', '/p/9')
  })

  it('has no previous link on the first problem', async () => {
    api.getProblem.mockResolvedValue({ ...problem, number: 5 })
    renderPage('/p/5')
    const nav = await screen.findByRole('navigation', { name: 'Previous and next problem' })
    await waitFor(() => expect(within(nav).getByRole('link', { name: /Next.*Sample title/ })).toHaveAttribute('href', '/p/7'))
    expect(within(nav).queryByRole('link', { name: /Previous/ })).toBeNull()
  })

  it('marks a neighbour that is already solved', async () => {
    api.catalog.mockResolvedValue([
      { number: 5, title: 'Five', level_id: 1, topic_ids: [1], is_free: true, has_video: false, solved: true, image_path: null },
      { number: 7, title: 'Sample title', level_id: 1, topic_ids: [1], is_free: true, has_video: false, solved: false, image_path: null },
      { number: 9, title: 'Nine', level_id: 1, topic_ids: [1], is_free: true, has_video: false, solved: false, image_path: null },
    ])
    renderPage()
    const prev = await screen.findByRole('link', { name: /Previous.*Five/ })
    expect(within(prev).getByText('Solved')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /Next.*Nine/ })).queryByText('Solved')).toBeNull()
  })

  it('marks the problem just solved when it becomes the previous one', async () => {
    api.checkAnswer.mockResolvedValue(true)
    renderPage()
    await userEvent.type(await screen.findByRole('textbox'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    api.getProblem.mockResolvedValue({ ...problem, number: 9, title: 'Nine' })
    await userEvent.click(await screen.findByRole('link', { name: /Next.*Nine/ }))
    await screen.findByRole('heading', { name: 'Nine' })
    expect(within(screen.getByRole('link', { name: /Previous.*Sample title/ })).getByText('Solved')).toBeInTheDocument()
  })

  it('shows the problem without neighbours when the list cannot be loaded', async () => {
    api.catalog.mockRejectedValue(new Error('offline'))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Check' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Previous and next problem' })).toBeNull()
  })

  it('clears the typed answer when moving to the next problem', async () => {
    renderPage()
    await userEvent.type(await screen.findByRole('textbox'), '3')
    api.getProblem.mockResolvedValue({ ...problem, number: 9, title: 'Nine' })
    await userEvent.click(await screen.findByRole('link', { name: /Next.*Nine/ }))
    await screen.findByRole('heading', { name: 'Nine' })
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('renders the figure with the title as alt text', async () => {
    renderPage()
    const img = await screen.findByRole('img', { name: 'Sample title' })
    expect(img).toHaveAttribute('src', 'https://img/a.png')
    expect(img).toHaveAttribute('loading', 'lazy')
  })
})
