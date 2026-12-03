import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api', () => ({ leaderboard: vi.fn() }))
vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ loading: false, session: { user: { id: 'u' } } }),
}))

import * as api from '../lib/api'
import Leaderboard from './Leaderboard'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/t/5/leaderboard']}>
      <Routes>
        <Route path="/t/:id/leaderboard" element={<Leaderboard />} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => vi.resetAllMocks())

describe('Leaderboard', () => {
  it('shows the empty state', async () => {
    vi.mocked(api.leaderboard).mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No results yet.')).toBeInTheDocument()
  })

  it('formats time, marks my row and refreshes', async () => {
    vi.mocked(api.leaderboard).mockResolvedValue([
      { rank: 1, nickname: 'ann', score: 3, duration_seconds: 75, is_me: true },
    ])
    renderPage()
    const cell = await screen.findByText('1:15')
    expect(cell.closest('tr')).toHaveClass('lb-me')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2))
  })
})
