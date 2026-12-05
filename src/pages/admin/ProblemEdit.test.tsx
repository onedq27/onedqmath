import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProblemEdit from './ProblemEdit'
import { calls, resetFake, results } from './fakeSupabase.testutil'

vi.mock('../../lib/supabase', async () => {
  const m = await import('./fakeSupabase.testutil')
  return { supabase: m.fake, isConfigured: true }
})
vi.mock('../../lib/taxonomy', () => ({
  fetchLevels: async () => [{ id: 1, name: 'Easy', sort_order: 1 }],
  fetchTopics: async () => [{ id: 2, name: 'Algebra', sort_order: 1 }],
}))

const writes = () => calls.filter((c) => c.op !== 'select').map((c) => `${c.table}.${c.op}`)

async function openNewChoiceProblem(pickTopic = true) {
  const user = userEvent.setup()
  results['problems.select'] = { data: [{ number: 7 }] }
  render(
    <MemoryRouter initialEntries={['/admin/problems/new']}>
      <Routes>
        <Route path="/admin/problems/new" element={<ProblemEdit />} />
        <Route path="/admin/problems/:id" element={<p>edit page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByDisplayValue('8') // highest number plus one
  await user.type(screen.getByLabelText('Title'), 'Sample')
  await user.selectOptions(screen.getByLabelText('Level'), '1')
  if (pickTopic) await user.click(screen.getByRole('checkbox', { name: 'Algebra' }))
  await user.click(screen.getByLabelText('Choices'))
  await user.type(screen.getByLabelText('Choice 1 text'), 'first')
  await user.type(screen.getByLabelText('Choice 2 text'), 'second')
  return user
}

describe('ProblemEdit', () => {
  beforeEach(() => resetFake())

  it('refuses a choice problem with no correct choice and writes nothing', async () => {
    const user = await openNewChoiceProblem()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Mark exactly one choice as correct.')
    expect(writes()).toEqual([])
  })

  it('refuses a problem with no topic ticked and writes nothing', async () => {
    const user = await openNewChoiceProblem(false)
    await user.click(screen.getByLabelText('Choice 1 is correct'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick at least one topic.')
    expect(writes()).toEqual([])
  })

  it('shows the stored topics as ticked boxes', async () => {
    results['problems.select'] = {
      data: { number: 3, title: 'T', statement: '', level_id: 1, answer_type: 'number', is_published: false },
    }
    results['problem_topics.select'] = { data: [{ topic_id: 2 }] }
    results['problem_secrets.select'] = { data: { numeric_answer: 4, tolerance: 0 } }
    render(
      <MemoryRouter initialEntries={['/admin/problems/3']}>
        <Routes><Route path="/admin/problems/:id" element={<ProblemEdit />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('checkbox', { name: 'Algebra' })).toBeChecked()
  })

  it('writes problems, problem_topics, problem_choices and problem_secrets with one correct choice', async () => {
    results['problems.insert'] = { data: { id: 5 } }
    results['problem_choices.insert'] = { data: [{ id: 11 }, { id: 12 }] }
    const user = await openNewChoiceProblem()
    await user.click(screen.getByLabelText('Choice 2 is correct'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('edit page')
    const tables = new Set(writes().map((w) => w.split('.')[0]))
    expect(tables).toEqual(new Set(['problems', 'problem_topics', 'problem_choices', 'problem_secrets']))
    const last = calls.filter((c) => c.table === 'problem_secrets' && c.op === 'update').at(-1)
    expect(last?.args[0]).toEqual({ correct_choice_id: 12 })
  })

  it('shows a plain sentence for a taken number and keeps what was typed', async () => {
    results['problems.insert'] = { error: { message: 'duplicate key value violates unique constraint "problems_number_key"', code: '23505' } }
    const user = await openNewChoiceProblem()
    await user.click(screen.getByLabelText('Choice 1 is correct'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Problem number 8 is already used.')
    expect(screen.getByLabelText('Title')).toHaveValue('Sample')
    expect(screen.getByLabelText('Choice 2 text')).toHaveValue('second')
    await waitFor(() => expect(writes()).toEqual(['problems.insert']))
  })

  it('rejects a video link that is not https on YouTube', async () => {
    const user = await openNewChoiceProblem()
    await user.type(screen.getByLabelText(/Video link/), 'http://example.com/x')
    expect(screen.getByText(/starts with https:\/\/ and points to youtube.com/)).toBeInTheDocument()
  })

  it('after a failure past the first write, the next Save updates instead of inserting', async () => {
    results['problems.insert'] = { data: { id: 5 } }
    results['problem_choices.insert'] = { error: { message: 'boom' } }
    const user = await openNewChoiceProblem()
    await user.click(screen.getByLabelText('Choice 1 is correct'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
    results['problem_choices.insert'] = { data: [{ id: 1 }, { id: 2 }] }
    calls.length = 0
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('edit page')
    expect(writes()).toContain('problems.update')
    expect(writes()).not.toContain('problems.insert')
  })

  it('warns before changing the choices of a published problem', async () => {
    const user = userEvent.setup()
    results['problems.select'] = {
      data: { number: 3, title: 'T', statement: '', level_id: 1, answer_type: 'choice', is_published: true },
    }
    results['problem_topics.select'] = { data: [{ topic_id: 2 }] }
    results['problem_choices.select'] = {
      data: [{ id: 1, text: 'A', sort_order: 1 }, { id: 2, text: 'B', sort_order: 2 }],
    }
    results['problem_secrets.select'] = { data: { correct_choice_id: 1 } }
    render(
      <MemoryRouter initialEntries={['/admin/problems/3']}>
        <Routes><Route path="/admin/problems/:id" element={<ProblemEdit />} /></Routes>
      </MemoryRouter>,
    )
    const text = await screen.findByLabelText('Choice 2 text')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved.') // unchanged choices: no warning
    await user.type(text, 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/People have already answered this problem/)).toBeInTheDocument()
    calls.length = 0
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(writes()).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Save anyway' }))
    await screen.findByText('Saved.')
    expect(writes()).toContain('problem_choices.update')
  })

  function openStored(published: boolean, type: 'number' | 'choice') {
    results['problems.select'] = {
      data: { number: 3, title: 'T', statement: '', level_id: 1, answer_type: type, is_published: published },
    }
    results['problem_topics.select'] = { data: [{ topic_id: 2 }] }
    results['problem_choices.select'] = {
      data: type === 'choice' ? [{ id: 1, text: 'A', sort_order: 1 }, { id: 2, text: 'B', sort_order: 2 }] : [],
    }
    results['problem_secrets.select'] = { data: { correct_choice_id: type === 'choice' ? 1 : null, numeric_answer: 4, tolerance: 0 } }
    render(
      <MemoryRouter initialEntries={['/admin/problems/3']}>
        <Routes><Route path="/admin/problems/:id" element={<ProblemEdit />} /></Routes>
      </MemoryRouter>,
    )
  }

  it('warns on a published problem when the numeric answer or tolerance changes', async () => {
    const user = userEvent.setup()
    openStored(true, 'number')
    const answer = await screen.findByLabelText('Correct answer')
    await user.clear(answer)
    await user.type(answer, '5')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Changing the answer changes what their recorded answers mean/)).toBeInTheDocument()
    expect(writes()).toEqual([])
  })

  it('warns on a published problem when the answer type switches', async () => {
    const user = userEvent.setup()
    openStored(true, 'number')
    await screen.findByLabelText('Correct answer')
    await user.click(screen.getByLabelText('Choices'))
    await user.click(screen.getByRole('button', { name: 'Add choice' }))
    await user.click(screen.getByRole('button', { name: 'Add choice' }))
    await user.type(screen.getByLabelText('Choice 1 text'), 'a')
    await user.type(screen.getByLabelText('Choice 2 text'), 'b')
    await user.click(screen.getByLabelText('Choice 1 is correct'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/People have already answered/)).toBeInTheDocument()
  })

  it('warns after a draft was published and saved in the same session', async () => {
    const user = userEvent.setup()
    openStored(false, 'choice')
    const text = await screen.findByLabelText('Choice 2 text')
    await user.click(screen.getByLabelText('Published'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved.')
    expect(screen.queryByText(/People have already answered/)).toBeNull()
    await user.type(text, 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/People have already answered/)).toBeInTheDocument()
  })
})
