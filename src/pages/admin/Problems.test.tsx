import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import Problems from './Problems'

const row = (id: number, number: number, title: string, image_path: string | null = null) => ({
  id, number, title, image_path, level_id: 1, topic_ids: [1], answer_type: 'number', is_free: false, is_published: true,
  testTitle: null, testOpen: false,
})
vi.mock('../../lib/adminApi', () => ({
  listProblems: async () => [row(1, 3, 'Circles in a square'), row(2, 30, 'Three matches'), row(3, 113, 'Count the squares', '113.png')],
  setProblemFlag: async () => undefined,
}))
vi.mock('../../lib/api', () => ({ figureUrl: (p: string | null) => (p ? `https://img/${p}` : null) }))
vi.mock('../../lib/taxonomy', () => ({
  fetchLevels: async () => [{ id: 1, name: 'Easy', sort_order: 1 }],
  fetchTopics: async () => [{ id: 1, name: 'Geometry', sort_order: 1 }],
}))

const titles = () => screen.queryAllByRole('link', { name: /Circles|matches|Count/ }).map((a) => a.textContent)

describe('admin problems pictures', () => {
  it('shows the small picture of a problem that has one', async () => {
    render(<MemoryRouter><Problems /></MemoryRouter>)
    expect(await screen.findByRole('img', { name: 'Picture of problem 113' })).toHaveAttribute('src', 'https://img/113.png')
    expect(screen.getAllByRole('img')).toHaveLength(1)
  })
})

describe('admin problems search', () => {
  it('finds problems by a part of the title, or by the exact number with or without #', async () => {
    render(<MemoryRouter><Problems /></MemoryRouter>)
    const box = await screen.findByLabelText('Search')
    await screen.findByRole('link', { name: 'Three matches' })
    await userEvent.type(box, 'SQUARE')
    expect(titles()).toEqual(['Circles in a square', 'Count the squares'])
    await userEvent.clear(box)
    await userEvent.type(box, '3')
    expect(titles()).toEqual(['Circles in a square'])
    await userEvent.clear(box)
    await userEvent.type(box, ' #113 ')
    expect(titles()).toEqual(['Count the squares'])
    await userEvent.clear(box)
    await userEvent.type(box, 'zzz')
    expect(screen.getByText('No problems match.')).toBeInTheDocument()
  })
})
