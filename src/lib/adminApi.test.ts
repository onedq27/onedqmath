import { beforeEach, describe, expect, it, vi } from 'vitest'
import { calls, filters, resetFake, results } from '../pages/admin/fakeSupabase.testutil'
import {
  explainError,
  listProblems,
  listUnpublishedProblems,
  listUsers,
  loadProblem,
  loadResults,
  saveProblem,
  setProblemFlag,
  validateProblem,
  videoLinkProblem,
  type ProblemForm,
} from './adminApi'

vi.mock('./supabase', async () => {
  const m = await import('../pages/admin/fakeSupabase.testutil')
  return { supabase: m.fake, isConfigured: true }
})
vi.mock('./api', () => ({ leaderboard: async () => [] }))

const form: ProblemForm = {
  number: '3', title: 't', statement: '', imagePath: null, levelId: '1', topicIds: ['2'],
  answerType: 'choice', videoUrl: '', isFree: false, isPublished: false,
  numericAnswer: '', tolerance: '0', solution: '',
  choices: [
    { key: 'a', text: 'A', correct: false },
    { key: 'b', text: 'B', correct: false },
    { key: 'c', text: 'C', correct: true },
  ],
}

describe('saveProblem choices', () => {
  beforeEach(() => {
    resetFake()
    // Stored: A, B, C with ids 1..3, correct = id 3.
    results['problem_choices.select'] = {
      data: [
        { id: 1, text: 'A', sort_order: 1 },
        { id: 2, text: 'B', sort_order: 2 },
        { id: 3, text: 'C', sort_order: 3 },
      ],
    }
    results['problem_secrets.select'] = { data: { correct_choice_id: 3 } }
  })

  const choiceWrites = () => calls.filter((c) => c.table === 'problem_choices' && c.op !== 'select')
  const secretUpdates = () => calls.filter((c) => c.table === 'problem_secrets' && c.op === 'update')

  it('writes nothing for unchanged choices', async () => {
    await saveProblem(form, 9)
    expect(choiceWrites()).toEqual([])
    expect(secretUpdates()).toEqual([])
  })

  it('updates an edited text in place, keeping the id', async () => {
    const edited = { ...form, choices: form.choices.map((c) => (c.key === 'b' ? { ...c, text: 'B2' } : c)) }
    await saveProblem(edited, 9)
    expect(choiceWrites().map((c) => [c.op, c.args[0]])).toEqual([['update', { text: 'B2', sort_order: 2 }]])
    expect(secretUpdates()).toEqual([])
  })

  it('inserts one extra choice at the end in a single insert', async () => {
    results['problem_choices.insert'] = { data: [{ id: 4 }] }
    const more = { ...form, choices: [...form.choices, { key: 'd', text: 'D', correct: false }] }
    await saveProblem(more, 9)
    expect(choiceWrites().map((c) => [c.op, c.args[0]])).toEqual([['insert', [{ problem_id: 9, text: 'D', sort_order: 4 }]]])
  })

  it('deletes the surplus from the end and repoints the correct choice first', async () => {
    const fewer = {
      ...form,
      choices: [
        { key: 'a', text: 'A', correct: true },
        { key: 'b', text: 'B', correct: false },
      ],
    }
    await saveProblem(fewer, 9)
    expect(choiceWrites().map((c) => c.op)).toEqual(['delete'])
    const order = calls.map((c) => `${c.table}.${c.op}`)
    expect(order.lastIndexOf('problem_secrets.update')).toBeLessThan(order.indexOf('problem_choices.delete'))
    expect(secretUpdates().map((c) => c.args[0])).toEqual([{ correct_choice_id: 1 }])
    expect(filters.find((f) => f.table === 'problem_choices')?.args).toEqual(['id', [3]])
  })

  it('changes only the secret when the correct choice moves', async () => {
    const moved = { ...form, choices: form.choices.map((c) => ({ ...c, correct: c.key === 'a' })) }
    await saveProblem(moved, 9)
    expect(choiceWrites()).toEqual([])
    expect(secretUpdates().map((c) => c.args[0])).toEqual([{ correct_choice_id: 1 }])
  })

  it('removes all choices after clearing the secret when switching to a number answer', async () => {
    await saveProblem({ ...form, answerType: 'number', numericAnswer: '4' }, 9)
    const order = calls.map((c) => `${c.table}.${c.op}`)
    expect(order.indexOf('problem_secrets.upsert')).toBeLessThan(order.indexOf('problem_choices.delete'))
    expect(calls.find((c) => c.op === 'upsert')?.args[0]).toMatchObject({ correct_choice_id: null })
  })
})

describe('saveProblem first save and type switch', () => {
  beforeEach(() => resetFake())

  it('inserts all choices of a new problem in one insert and sets the correct one', async () => {
    results['problems.insert'] = { data: { id: 5 } }
    results['problem_choices.insert'] = { data: [{ id: 21 }, { id: 22 }, { id: 23 }] }
    await saveProblem(form, null)
    const ins = calls.filter((c) => c.table === 'problem_choices' && c.op === 'insert')
    expect(ins).toHaveLength(1)
    expect((ins[0].args[0] as unknown[]).length).toBe(3)
    expect(calls.filter((c) => c.table === 'problem_secrets' && c.op === 'update').map((c) => c.args[0])).toEqual([
      { correct_choice_id: 23 },
    ])
  })

  it('number to choice inserts the choices and then points the secret at the correct one', async () => {
    results['problem_secrets.select'] = { data: { correct_choice_id: null } }
    results['problem_choices.insert'] = { data: [{ id: 31 }, { id: 32 }, { id: 33 }] }
    await saveProblem(form, 9)
    const order = calls.map((c) => `${c.table}.${c.op}`)
    expect(order.indexOf('problem_choices.insert')).toBeLessThan(order.lastIndexOf('problem_secrets.update'))
    expect(calls.find((c) => c.table === 'problem_secrets' && c.op === 'upsert')?.args[0]).not.toHaveProperty('correct_choice_id')
  })
})

describe('saveProblem retry', () => {
  beforeEach(() => resetFake())

  it('reports the new id before a later step fails', async () => {
    results['problems.insert'] = { data: { id: 42 } }
    results['problem_choices.insert'] = { error: { message: 'boom' } }
    const created = vi.fn()
    await expect(saveProblem(form, null, created)).rejects.toThrow('boom')
    expect(created).toHaveBeenCalledWith(42)
  })
})

describe('helpers', () => {
  it('accepts only https YouTube links', () => {
    expect(videoLinkProblem('https://youtu.be/abc')).toBeNull()
    expect(videoLinkProblem('https://www.youtube.com/shorts/abc')).toBeNull()
    expect(videoLinkProblem('http://youtube.com/x')).not.toBeNull()
    expect(videoLinkProblem('https://evil.com/youtube.com')).not.toBeNull()
    expect(videoLinkProblem('')).toBeNull()
  })
  it('maps the trigger errors of the tests migration', () => {
    expect(explainError({ message: 'problem_in_open_test' }).message).toMatch(/not closed yet/)
    expect(explainError({ message: 'problem_is_published' }).message).toMatch(/cannot be added/)
    expect(explainError({ message: 'problem_in_running_attempt' }).message).toBe(
      'This problem is in a test where someone is still answering. You can publish it once the last attempt has ended.',
    )
    expect(explainError({ message: 'test_not_draft' }).message).toMatch(/draft/)
    expect(explainError({ message: 'test_status_invalid' }).message).toMatch(/draft to published/)
    expect(explainError({ message: 'problem_in_other_test' }).message).toBe(
      'This problem is already used in another test. A problem can be in one test only.',
    )
  })
  it('maps a unique number conflict', () => {
    expect(explainError({ code: '23505', message: 'problems_number_key' }, { number: 4 }).message).toBe(
      'Problem number 4 is already used.',
    )
  })
})

describe('setProblemFlag', () => {
  beforeEach(() => resetFake())

  it('updates only the one flag', async () => {
    await setProblemFlag(5, 'is_free', true)
    expect(calls.filter((c) => c.op === 'update').map((c) => [c.table, c.args[0]])).toEqual([['problems', { is_free: true }]])
  })

  it('explains why a problem in an open test cannot be published', async () => {
    results['problems.update'] = { error: { message: 'problem_in_open_test' } }
    await expect(setProblemFlag(5, 'is_published', true)).rejects.toThrow('not closed yet')
  })
})

describe('paged reads', () => {
  beforeEach(() => resetFake())

  it('reads every page of a list (users, attempts, test attempts)', async () => {
    results['profiles.select'] = { data: [{ id: 'u1', nickname: 'a', created_at: null, deleted_at: '2026-12-01T00:00:00Z' }] }
    results['attempts.select'] = {
      data: Array.from({ length: 1500 }, (_, i) => ({ user_id: 'u1', problem_id: i + 1 })),
    }
    results['test_attempts.select'] = { data: Array.from({ length: 1200 }, () => ({ user_id: 'u1' })) }
    const [u] = await listUsers()
    expect(u.solved).toBe(1500)
    expect(u.testsTaken).toBe(1200)
    expect(u.deletedAt).toBe('2026-12-01T00:00:00Z')
  })

  it('lists unpublished problems in no other test, every page', async () => {
    results['problems.select'] = {
      data: Array.from({ length: 1500 }, (_, i) => ({ id: i + 1, number: i + 1, title: `p${i + 1}` })),
    }
    // problem 1 is in test 7, problem 2 in test 8; 1200 links so the links are paged too
    results['test_problems.select'] = {
      data: [
        { problem_id: 1, test_id: 7 },
        { problem_id: 2, test_id: 8 },
        ...Array.from({ length: 1198 }, (_, i) => ({ problem_id: 3 + i, test_id: 9 })),
      ],
    }
    const all = (await listUnpublishedProblems()).map((p) => p.id)
    expect(all).toHaveLength(1500 - 1200)
    expect(all).not.toContain(1)
    expect(all).toContain(1500)
    const forTest7 = (await listUnpublishedProblems(7)).map((p) => p.id)
    expect(forTest7).toContain(1)
    expect(forTest7).not.toContain(2)
    expect(forTest7).toHaveLength(1500 - 1199)
  })

  it('reads answers in chunks of 100 attempt ids, all pages', async () => {
    results['tests.select'] = { data: { title: 'T' } }
    results['test_problems.select'] = { data: [] }
    results['test_attempts.select'] = {
      data: Array.from({ length: 250 }, (_, i) => ({ id: i + 1, submitted_at: 'x', score: 1, profiles: { nickname: `n${i}` } })),
    }
    results['test_answers.select'] = { data: Array.from({ length: 1500 }, () => ({ attempt_id: 1, problem_id: 1, is_correct: true })) }
    await loadResults(1)
    const chunks = filters.filter((f) => f.table === 'test_answers').map((f) => (f.args[1] as number[]).length)
    // 3 chunks (100, 100, 50), each read as two pages because the fake returns 1500 rows per chunk
    expect(chunks.slice(0, 2)).toEqual([100, 100])
    expect(new Set(chunks)).toEqual(new Set([100, 50]))
    expect(Math.max(...chunks)).toBe(100)
  })
})

describe('topics of a problem', () => {
  beforeEach(() => {
    resetFake()
    results['problem_choices.select'] = {
      data: [
        { id: 1, text: 'A', sort_order: 1 },
        { id: 2, text: 'B', sort_order: 2 },
        { id: 3, text: 'C', sort_order: 3 },
      ],
    }
    results['problem_secrets.select'] = { data: { correct_choice_id: 3 } }
  })

  const topicWrites = () => calls.filter((c) => c.table === 'problem_topics' && c.op !== 'select')

  it('asks for at least one topic', () => {
    expect(validateProblem({ ...form, topicIds: [] })).toBe('Pick at least one topic.')
    expect(validateProblem({ ...form, topicIds: ['2'] })).toBeNull()
  })

  it('adds the new topic first, then removes the dropped one, and leaves the kept one alone', async () => {
    results['problem_topics.select'] = { data: [{ topic_id: 1 }, { topic_id: 2 }] }
    await saveProblem({ ...form, topicIds: ['2', '3'] }, 9)
    expect(topicWrites().map((c) => [c.op, c.args[0]])).toEqual([
      ['insert', [{ problem_id: 9, topic_id: 3 }]],
      ['delete', undefined],
    ])
    expect(filters.filter((f) => f.table === 'problem_topics').map((f) => f.args)).toEqual([['topic_id', [1]]])
  })

  it('writes no topic rows when the topics are unchanged', async () => {
    results['problem_topics.select'] = { data: [{ topic_id: 2 }] }
    await saveProblem(form, 9)
    expect(topicWrites()).toEqual([])
  })

  it('does not put a topic on the problem row itself', async () => {
    await saveProblem(form, 9)
    const row = calls.find((c) => c.table === 'problems' && c.op === 'update')?.args[0] as Record<string, unknown>
    expect(Object.keys(row)).not.toContain('topic_id')
  })

  it('loads the stored topics into the form', async () => {
    results['problems.select'] = { data: { number: 3, title: 'T', level_id: 1, answer_type: 'choice' } }
    results['problem_topics.select'] = { data: [{ topic_id: 2 }, { topic_id: 5 }] }
    expect((await loadProblem(9)).topicIds).toEqual(['2', '5'])
  })

  it('lists each problem with all its topic ids', async () => {
    results['problems.select'] = {
      data: [
        { id: 1, number: 1, title: 'a', problem_topics: [{ topic_id: 2 }, { topic_id: 5 }] },
        { id: 2, number: 2, title: 'b', problem_topics: [] },
      ],
    }
    results['test_problems.select'] = { data: [] }
    const rows = await listProblems()
    expect(rows.map((r) => r.topic_ids)).toEqual([[2, 5], []])
    expect(rows[0]).not.toHaveProperty('problem_topics')
  })
})
