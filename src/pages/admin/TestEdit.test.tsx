import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import TestEdit from './TestEdit'

vi.mock('../../lib/adminApi', () => ({
  listUnpublishedProblems: async () => [],
  listProblemsByIds: async () => [],
  loadTest: async () => ({ id: 7, title: 'T', description: '', duration_minutes: 20, status: 'draft', problemIds: [] }),
  saveTest: async () => 7,
  setTestStatus: async () => undefined,
}))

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
