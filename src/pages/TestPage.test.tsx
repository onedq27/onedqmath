import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Attempt, TestResult } from '../lib/types'

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual<typeof import('../lib/api')>('../lib/api')
  return {
    ApiError: actual.ApiError,
    figureUrl: (p: string | null) => (p ? `https://img/${p}` : null),
    listTests: vi.fn(),
    startTest: vi.fn(),
    getAttempt: vi.fn(),
    saveAnswer: vi.fn(),
    submitTest: vi.fn(),
    testResult: vi.fn(),
  }
})
vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ loading: false, session: { user: { id: 'u' } } }),
}))

import * as api from '../lib/api'
import TestPage from './TestPage'

const NOW = '2026-12-03T10:00:00Z'

function attempt(deadline = '2026-12-03T10:01:00Z'): Attempt {
  return {
    server_now: NOW,
    started_at: NOW,
    deadline,
    finished: false,
    problems: [
      { problem_id: 11, position: 1, title: 'First', statement: 'Count', image_path: null, answer_type: 'number', choices: [] },
    ],
    answers: [{ problem_id: 11, answer: '7' }],
  }
}

function result(revealed: boolean): TestResult {
  return {
    score: 1,
    total: 1,
    duration_seconds: 75,
    revealed,
    items: [
      {
        position: 1,
        title: 'First',
        answer_type: 'number',
        my_answer: '7',
        image_path: '007.png',
        // the server sends these only once revealed; present here to prove the page hides them
        is_correct: true,
        statement: 'Count',
        correct_answer: 'CORRECT-X',
        solution: 'SOLUTION-X',
      },
    ],
  }
}

const HIDDEN_LINE = 'Which answers were right, and the solutions, appear when the test closes.'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/t/5']}>
      <Routes>
        <Route path="/t/:id" element={<TestPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })

describe('TestPage', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(api.submitTest).mockResolvedValue(undefined)
    vi.mocked(api.saveAnswer).mockResolvedValue(undefined)
    vi.mocked(api.testResult).mockResolvedValue(result(false))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('restores saved answers and submits exactly once when the countdown hits zero', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    renderPage()
    await flush()
    expect(screen.getByLabelText('Answer to problem 1')).toHaveValue('7')
    expect(screen.getByRole('timer')).toHaveTextContent('1:00')

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(screen.getByRole('timer')).toHaveTextContent('0:30')
    expect(api.submitTest).not.toHaveBeenCalled()

    await act(async () => { await vi.advanceTimersByTimeAsync(40_000) })
    expect(api.submitTest).toHaveBeenCalledTimes(1)
    expect(api.testResult).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Result')).toBeInTheDocument()
  })

  it('switches to the result when saving answers with time_up', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    vi.mocked(api.saveAnswer).mockRejectedValue(new api.ApiError('time_up', 'time_up'))
    renderPage()
    await flush()
    const input = screen.getByLabelText('Answer to problem 1')
    await act(async () => {
      fireEvent.change(input, { target: { value: '9' } })
      fireEvent.blur(input)
    })
    await flush()
    expect(api.saveAnswer).toHaveBeenCalledWith(5, 11, '9')
    expect(screen.getByText('Result')).toBeInTheDocument()
    expect(api.submitTest).toHaveBeenCalledTimes(1)
  })

  it('shows the small picture of each problem in the result, and none when a problem has no picture', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue({ ...attempt(), finished: true })
    const first = renderPage()
    await flush()
    expect(screen.getByRole('img', { name: 'Picture of problem 1' })).toHaveAttribute('src', 'https://img/007.png')
    first.unmount()

    const bare = result(false)
    delete bare.items[0].image_path
    vi.mocked(api.testResult).mockResolvedValue(bare)
    renderPage()
    await flush()
    expect(screen.getByText('First')).toBeInTheDocument()
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('before the reveal shows score, time and own answers, but not which were right', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue({ ...attempt(), finished: true })
    vi.mocked(api.testResult).mockResolvedValue(result(false))
    const first = renderPage()
    await flush()
    expect(screen.getByText(HIDDEN_LINE)).toBeInTheDocument()
    expect(screen.getByText(/Score:/)).toHaveTextContent('Score: 1 of 1')
    expect(screen.getByText(/Time:/)).toHaveTextContent('1:15')
    expect(screen.getByText(/Your answer:/)).toHaveTextContent('Your answer: 7')
    expect(screen.queryByText('Right')).toBeNull()
    expect(screen.queryByText('Wrong')).toBeNull()
    expect(screen.queryByText(/CORRECT-X/)).toBeNull()
    expect(screen.queryByText(/SOLUTION-X/)).toBeNull()
    first.unmount()

    vi.mocked(api.testResult).mockResolvedValue(result(true))
    renderPage()
    await flush()
    expect(screen.getByText('Right')).toBeInTheDocument()
    expect(screen.getByText(/CORRECT-X/)).toBeInTheDocument()
    expect(screen.getByText(/SOLUTION-X/)).toBeInTheDocument()
    expect(screen.queryByText(HIDDEN_LINE)).toBeNull()
  })

  it('renders a revealed item whose correct answer and solution are null', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue({ ...attempt(), finished: true })
    const r = result(true)
    r.items[0] = { ...r.items[0], is_correct: false, correct_answer: null, solution: null }
    vi.mocked(api.testResult).mockResolvedValue(r)
    renderPage()
    await flush()
    expect(screen.getByText('Wrong')).toBeInTheDocument()
    expect(screen.queryByText(/Correct answer/)).toBeNull()
  })

  it('fires pending answer saves when time runs out, without waiting for them', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    vi.mocked(api.saveAnswer).mockReturnValue(new Promise(() => {})) // never settles
    renderPage()
    await flush()
    await act(async () => { await vi.advanceTimersByTimeAsync(59_500) })
    fireEvent.change(screen.getByLabelText('Answer to problem 1'), { target: { value: '9' } })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) }) // clock hits zero before the 800 ms debounce
    expect(api.saveAnswer).toHaveBeenCalledWith(5, 11, '9')
    expect(api.submitTest).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.saveAnswer).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.submitTest).mock.invocationCallOrder[0],
    )
  })

  it('fires pending answer saves when the page is hidden', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    renderPage()
    await flush()
    fireEvent.change(screen.getByLabelText('Answer to problem 1'), { target: { value: '8' } })
    expect(api.saveAnswer).not.toHaveBeenCalled()
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    expect(api.saveAnswer).toHaveBeenCalledWith(5, 11, '8')
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(api.saveAnswer).toHaveBeenCalledTimes(1) // the debounced save was replaced, not repeated
  })

  it('does not ask to submit right after the test is started', async () => {
    vi.mocked(api.getAttempt)
      .mockRejectedValueOnce(new api.ApiError('not_started', 'not_started'))
      .mockResolvedValue(attempt())
    vi.mocked(api.listTests).mockResolvedValue([
      { id: 5, title: 'T', description: '', duration_minutes: 1, status: 'published', problem_count: 1, my_state: 'not_started' },
    ])
    vi.mocked(api.startTest).mockResolvedValue(undefined)
    renderPage()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, start' }))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByRole('timer')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Yes, submit' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument()
  })

  it('says a closed test the user never started is closed', async () => {
    vi.mocked(api.getAttempt).mockRejectedValue(new api.ApiError('not_started', 'not_started'))
    vi.mocked(api.listTests).mockResolvedValue([
      { id: 5, title: 'T', description: '', duration_minutes: 1, status: 'closed', problem_count: 1, my_state: 'not_started' },
    ])
    renderPage()
    await flush()
    expect(screen.getByText('This test is closed.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Leaderboard' })).toHaveAttribute('href', '/t/5/leaderboard')
  })

  async function typeAndSubmit(value: string) {
    const input = screen.getByLabelText('Answer to problem 1')
    fireEvent.change(input, { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Yes, submit' }))
    })
    await flush()
  }

  it('saves unsaved answers before submitting', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    renderPage()
    await flush()
    await typeAndSubmit('9')
    expect(api.saveAnswer).toHaveBeenCalledWith(5, 11, '9')
    expect(api.submitTest).toHaveBeenCalledTimes(1)
    expect(vi.mocked(api.saveAnswer).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.submitTest).mock.invocationCallOrder[0],
    )
  })

  it('stays on the test when a save fails and does not submit', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    vi.mocked(api.saveAnswer).mockRejectedValue(new api.ApiError('unknown', 'boom'))
    renderPage()
    await flush()
    await typeAndSubmit('9')
    expect(screen.getByText(/Not saved/)).toBeInTheDocument()
    expect(screen.getByLabelText('Answer to problem 1')).toHaveValue('9')
    expect(api.submitTest).not.toHaveBeenCalled()
  })

  it('submits once when a manual submit is followed by the countdown reaching zero', async () => {
    vi.mocked(api.getAttempt).mockResolvedValue(attempt())
    renderPage()
    await flush()
    await typeAndSubmit('9')
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(api.submitTest).toHaveBeenCalledTimes(1)
  })
})
