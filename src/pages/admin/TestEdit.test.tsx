import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TestEdit from './TestEdit'

const admin = vi.hoisted(() => ({
  listUnpublishedProblems: vi.fn(),
  listProblemsByIds: vi.fn(),
}))
vi.mock('../../lib/adminApi', () => ({
  ...admin,
  loadTest: async () => ({ id: 7, title: 'T', description: '', duration_minutes: 20, status: 'draft', problemIds: [1] }),
  saveTest: async () => 7,
  setTestStatus: async () => undefined,
}))
vi.mock('../../lib/api', () => ({ figureUrl: (p: string | null) => (p ? `https://img/${p}` : null) }))

beforeEach(() => {
  admin.listUnpublishedProblems.mockResolvedValue([])
  admin.listProblemsByIds.mockResolvedValue([])
})

describe('TestEdit pictures', () => {
  it('shows the small picture of a chosen problem and of one that can be added, and none without a picture', async () => {
    const rows = [
      { id: 1, number: 20, title: 'Chosen', image_path: '020.png' },
      { id: 2, number: 21, title: 'Free', image_path: '021.png' },
      { id: 3, number: 22, title: 'Bare', image_path: null },
    ]
    admin.listUnpublishedProblems.mockResolvedValue(rows)
    admin.listProblemsByIds.mockResolvedValue([rows[0]])
    render(
      <MemoryRouter initialEntries={['/admin/tests/7']}>
        <Routes><Route path="/admin/tests/:id" element={<TestEdit />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('img', { name: 'Picture of problem 20' })).toHaveAttribute('src', 'https://img/020.png')
    expect(screen.getByRole('img', { name: 'Picture of problem 21' })).toHaveAttribute('src', 'https://img/021.png')
    expect(screen.getByText('Bare')).toBeInTheDocument()
    expect(screen.getAllByRole('img')).toHaveLength(2)
  })
})

describe('TestEdit share link', () => {
  it('shows the link built from the id and copies it', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={['/admin/tests/7']}>
        <Routes><Route path="/admin/tests/:id" element={<TestEdit />} /></Routes>
      </MemoryRouter>,
    )
    const field = await screen.findByLabelText('Link for participants')
    const expected = `${window.location.origin}${import.meta.env.BASE_URL}#/t/7`
    expect(field).toHaveValue(expected)
    expect(screen.getByText('Participants can open it after you publish.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith(expected)
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })
})
