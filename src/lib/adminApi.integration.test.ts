// Runs the admin data layer against a real local Supabase stack.
// Skipped unless LOCAL_SUPABASE_URL is set (see the test:integration npm script), the Supabase URL
// points at this machine (127.0.0.1 or localhost), and ITEST_ADMIN_EMAIL / ITEST_ADMIN_PASSWORD
// (the local admin, kept in .env.local) are set. It never runs against the hosted project.
// Everything it creates uses problem numbers >= 9000 and titles starting with "ITEST", and is removed afterwards.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { supabase } from './supabase'
import * as admin from './adminApi'
import * as api from './api'

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env

/** True only for a URL on this machine. */
function isLocalUrl(value: string | undefined): boolean {
  try {
    return ['127.0.0.1', 'localhost'].includes(new URL(value ?? '').hostname)
  } catch {
    return false
  }
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const ADMIN_EMAIL = env?.ITEST_ADMIN_EMAIL ?? ''
const ADMIN_PASSWORD = env?.ITEST_ADMIN_PASSWORD ?? ''
const ENABLED =
  isLocalUrl(env?.LOCAL_SUPABASE_URL) && isLocalUrl(SUPABASE_URL) && ADMIN_EMAIL !== '' && ADMIN_PASSWORD !== ''

// A 1x1 PNG.
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHzkIAwAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)
const png = () => new File([PNG], 'p.png', { type: 'image/png' })

function numberForm(n: number, answer: string, extra: Partial<admin.ProblemForm> = {}): admin.ProblemForm {
  return {
    number: String(n), title: `ITEST ${n}`, statement: 'q', imagePath: null, levelId: '1', topicIds: ['1'],
    answerType: 'number', videoUrl: '', isFree: false, isPublished: false,
    numericAnswer: answer, tolerance: '0', solution: 'because', choices: [], ...extra,
  }
}
const choice = (text: string, correct = false) => ({ key: text, text, correct })
function choiceForm(n: number, choices: admin.ChoiceDraft[]): admin.ProblemForm {
  return { ...numberForm(n, ''), answerType: 'choice', choices }
}

async function signIn(email: string, password: string) {
  await supabase.auth.signOut()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
}
const signInAdmin = () => signIn(ADMIN_EMAIL, ADMIN_PASSWORD)

async function choiceRows(problemId: number) {
  const { data, error } = await supabase.from('problem_choices').select('id,text,sort_order').eq('problem_id', problemId).order('sort_order')
  expect(error).toBeNull()
  return data as { id: number; text: string; sort_order: number }[]
}
async function secretOf(problemId: number) {
  const { data } = await supabase.from('problem_secrets').select('*').eq('problem_id', problemId).single()
  return data as { numeric_answer: number | null; correct_choice_id: number | null; solution: string | null }
}
async function problemId(n: number) {
  const { data } = await supabase.from('problems').select('id').eq('number', n).single()
  return (data as { id: number }).id
}

const figures: string[] = []
let throwaway: { email: string; password: string } | null = null

async function cleanup() {
  await signInAdmin()
  await supabase.from('tests').delete().like('title', 'ITEST%')
  await supabase.from('problems').delete().gte('number', 9000)
  await supabase.from('levels').delete().like('name', 'ITEST%')
  await supabase.from('topics').delete().like('name', 'ITEST%')
  if (figures.length) await supabase.storage.from('figures').remove(figures)
  if (throwaway) {
    await signIn(throwaway.email, throwaway.password)
    await supabase.rpc('delete_account')
    throwaway = null
    await signInAdmin()
  }
}

describe.skipIf(!ENABLED)('adminApi against the local database', () => {
  beforeAll(cleanup)
  afterAll(cleanup)

  it('1. creates, reads, edits and deletes a number problem', async () => {
    const id = await admin.saveProblem(numberForm(9001, '12.5', { tolerance: '0.1' }), null)
    let f = await admin.loadProblem(id)
    expect(f).toMatchObject({ number: '9001', answerType: 'number', numericAnswer: '12.5', tolerance: '0.1', solution: 'because' })
    expect(await admin.nextProblemNumber()).toBeGreaterThanOrEqual(9002)
    expect(f.topicIds).toEqual(['1'])
    await admin.saveProblem({ ...f, title: 'ITEST edited', numericAnswer: '13', topicIds: ['2', '3'] }, id)
    f = await admin.loadProblem(id)
    expect(f.topicIds).toEqual(['2', '3'])
    expect(f.title).toBe('ITEST edited')
    expect(f.numericAnswer).toBe('13')
    await expect(admin.saveProblem(numberForm(9001, '1'), null)).rejects.toThrow('Problem number 9001 is already used.')
    const list = await admin.listProblems()
    expect(list.find((p) => p.id === id)?.topic_ids).toEqual([2, 3])
    const { error } = await supabase.from('problems').delete().eq('id', id)
    expect(error).toBeNull()
  })

  it('2. keeps choice ids stable while choices are edited', async () => {
    const form = choiceForm(9002, [choice('A'), choice('B'), choice('C', true), choice('D')])
    const id = await admin.saveProblem(form, null)
    let rows = await choiceRows(id)
    expect(rows.map((r) => r.text)).toEqual(['A', 'B', 'C', 'D'])
    const ids = rows.map((r) => r.id)
    expect(ids).toEqual([...ids].sort((a, b) => a - b))
    expect((await secretOf(id)).correct_choice_id).toBe(ids[2])

    // unchanged
    await admin.saveProblem(form, id)
    expect((await choiceRows(id)).map((r) => r.id)).toEqual(ids)

    // edit one text
    const edited = { ...form, choices: form.choices.map((c) => (c.text === 'B' ? { ...c, text: 'B2' } : c)) }
    await admin.saveProblem(edited, id)
    rows = await choiceRows(id)
    expect(rows.map((r) => r.id)).toEqual(ids)
    expect(rows[1].text).toBe('B2')

    // add a fifth
    const five = { ...edited, choices: [...edited.choices, choice('E')] }
    await admin.saveProblem(five, id)
    rows = await choiceRows(id)
    expect(rows.slice(0, 4).map((r) => r.id)).toEqual(ids)
    expect(rows).toHaveLength(5)

    // remove the last
    const four = { ...five, choices: five.choices.slice(0, 4) }
    await admin.saveProblem(four, id)
    expect((await choiceRows(id)).map((r) => r.id)).toEqual(ids)

    // move the correct choice: only the secret changes
    const moved = { ...four, choices: four.choices.map((c) => ({ ...c, correct: c.text === 'A' })) }
    await admin.saveProblem(moved, id)
    expect((await choiceRows(id)).map((r) => r.id)).toEqual(ids)
    expect((await secretOf(id)).correct_choice_id).toBe(ids[0])

    // make the old correct row (the last one) the surplus one and remove it
    const lastCorrect = { ...moved, choices: [choice('A'), choice('B2'), choice('D', true), choice('Z')] }
    await admin.saveProblem(lastCorrect, id)
    const withCorrectLast = { ...lastCorrect, choices: lastCorrect.choices.map((c) => ({ ...c, correct: c.text === 'Z' })) }
    await admin.saveProblem(withCorrectLast, id)
    expect((await secretOf(id)).correct_choice_id).toBe(ids[3])
    const shorter = { ...withCorrectLast, choices: [choice('A', true), choice('B2')] }
    await admin.saveProblem(shorter, id)
    rows = await choiceRows(id)
    expect(rows.map((r) => r.id)).toEqual(ids.slice(0, 2))
    expect((await secretOf(id)).correct_choice_id).toBe(ids[0])

    // switch to number and back
    await admin.saveProblem({ ...shorter, answerType: 'number', numericAnswer: '7' }, id)
    expect(await choiceRows(id)).toEqual([])
    expect(await secretOf(id)).toMatchObject({ numeric_answer: 7, correct_choice_id: null })
    await admin.saveProblem({ ...shorter, answerType: 'choice' }, id)
    rows = await choiceRows(id)
    expect(rows.map((r) => r.text)).toEqual(['A', 'B2'])
    expect((await secretOf(id)).correct_choice_id).toBe(rows[0].id)
    const loaded = await admin.loadProblem(id)
    expect(loaded.choices.map((c) => c.correct)).toEqual([true, false])
  })

  it('3. uploads, replaces and removes a figure', async () => {
    const first = await admin.uploadFigure(png())
    figures.push(first)
    expect(first).toMatch(/^[0-9a-f-]{36}\.png$/)
    const names = async () => ((await supabase.storage.from('figures').list()).data ?? []).map((o) => o.name)
    expect(await names()).toContain(first)

    const id = await admin.saveProblem(numberForm(9003, '1', { imagePath: first }), null)
    expect((await admin.loadProblem(id)).imagePath).toBe(first)

    const second = await admin.uploadFigure(png())
    figures.push(second)
    await admin.saveProblem(numberForm(9003, '1', { imagePath: second }), id)
    await admin.removeFigure(first)
    expect(await names()).not.toContain(first)
    expect(await names()).toContain(second)

    await admin.saveProblem(numberForm(9003, '1', { imagePath: null }), id)
    await admin.removeFigure(second)
    expect(await names()).not.toContain(second)
    expect((await admin.loadProblem(id)).imagePath).toBeNull()
    expect(admin.figureProblem({ type: 'image/gif', size: 10 })).not.toBeNull()
  })

  it('4. adds and renames a level and a topic', async () => {
    for (const table of ['levels', 'topics'] as const) {
      await admin.addTaxon(table, 'ITEST one', 900)
      const { data } = await supabase.from(table).select('id,name').eq('name', 'ITEST one').single()
      const row = data as { id: number }
      await expect(admin.addTaxon(table, 'ITEST one', 901)).rejects.toThrow('That name already exists.')
      await admin.renameTaxon(table, row.id, 'ITEST two')
      const { data: after } = await supabase.from(table).select('name').eq('id', row.id).single()
      expect((after as { name: string }).name).toBe('ITEST two')
      const { error } = await supabase.from(table).delete().eq('id', row.id)
      expect(error).toBeNull()
    }
  })

  it('5. runs a whole test: forbidden actions, a participant, results, users', async () => {
    const p1 = await admin.saveProblem(numberForm(9101, '4'), null)
    const p2 = await admin.saveProblem(numberForm(9102, '9'), null)
    const pub = await admin.saveProblem(numberForm(9103, '1', { isPublished: true }), null)

    expect((await admin.listUnpublishedProblems()).map((p) => p.id)).toEqual(expect.arrayContaining([p1, p2]))
    expect((await admin.listUnpublishedProblems()).map((p) => p.id)).not.toContain(pub)

    const testId = await admin.saveTest({ title: 'ITEST test', description: 'd', durationMinutes: 5, problemIds: [p1, p2] }, null)
    await admin.saveTest({ title: 'ITEST test', description: 'd', durationMinutes: 5, problemIds: [p2, p1] }, testId)
    const detail = await admin.loadTest(testId)
    expect(detail.problemIds).toEqual([p2, p1])
    expect((await admin.listProblemsByIds(detail.problemIds)).length).toBe(2)
    expect((await admin.listAdminTests()).find((t) => t.id === testId)?.problemCount).toBe(2)
    expect((await admin.listProblems()).find((p) => p.id === p1)?.testTitle).toBe('ITEST test')

    // a problem can be in one test only
    expect((await admin.listUnpublishedProblems()).map((p) => p.id)).not.toContain(p1)
    expect((await admin.listUnpublishedProblems(testId)).map((p) => p.id)).toEqual(expect.arrayContaining([p1, p2]))
    const otherId = await admin.saveTest({ title: 'ITEST other', description: '', durationMinutes: 5, problemIds: [] }, null)
    await expect(admin.saveTest({ title: 'ITEST other', description: '', durationMinutes: 5, problemIds: [p1] }, otherId))
      .rejects.toThrow('This problem is already used in another test. A problem can be in one test only.')
    expect((await admin.loadTest(otherId)).problemIds).toEqual([])
    expect((await supabase.from('tests').delete().eq('id', otherId)).error).toBeNull()

    // forbidden while draft
    await expect(admin.saveTest({ title: 'ITEST test', description: '', durationMinutes: 5, problemIds: [p2, p1, pub] }, testId))
      .rejects.toThrow('A published problem cannot be added to a test. Unpublish it first.')
    await expect(admin.setTestStatus(testId, 'closed'))
      .rejects.toThrow('A test can only move from draft to published, and from published to closed.')
    await expect(admin.saveProblem(numberForm(9101, '4', { isPublished: true }), p1))
      .rejects.toThrow('This problem is in a test that is not closed yet, so it cannot be published.')

    // the failed save above left the test's problems as they were
    expect((await admin.loadTest(testId)).problemIds).toEqual([p2, p1])

    await admin.setTestStatus(testId, 'published')
    await expect(admin.saveTest({ title: 'ITEST test', description: '', durationMinutes: 5, problemIds: [p2] }, testId))
      .rejects.toThrow('The problems of a test can only be changed while the test is a draft.')
    await expect(admin.setTestStatus(testId, 'published'))
      .resolves.toBeUndefined() // same status is not a move

    // a participant
    throwaway = { email: `itest-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }
    await supabase.auth.signOut()
    const su = await supabase.auth.signUp(throwaway)
    expect(su.error).toBeNull()
    expect(su.data.session).not.toBeNull()
    const nick = `itest_${Math.random().toString(36).slice(2, 10)}`
    await api.setNickname(nick)
    await api.startTest(testId)
    await api.saveAnswer(testId, p1, '4')
    await api.saveAnswer(testId, p2, '1')
    await api.submitTest(testId)
    await signInAdmin()

    const grid = await admin.loadResults(testId)
    expect(grid.title).toBe('ITEST test')
    expect(grid.problems.map((p) => p.id)).toEqual([p2, p1])
    expect(grid.leaderboard).toHaveLength(1)
    expect(grid.leaderboard[0]).toMatchObject({ nickname: nick, score: 1 })
    expect(grid.participants).toHaveLength(1)
    expect(grid.participants[0]).toMatchObject({ nickname: nick, running: false, score: 1 })
    expect(grid.participants[0].marks).toEqual({ [p1]: true, [p2]: false })

    const user = (await admin.listUsers()).find((u) => u.nickname === nick)
    expect(user).toMatchObject({ solved: 0, testsTaken: 1 })
    const me = (await supabase.auth.getUser()).data.user!.id
    const myNick = (await supabase.from('profiles').select('nickname').eq('id', me).single()).data!.nickname
    expect((await admin.listUsers()).some((u) => u.nickname === myNick)).toBe(true)

    await admin.setTestStatus(testId, 'closed')
    await expect(admin.setTestStatus(testId, 'published')).rejects.toThrow('A test can only move')

    // clean up: the test first (it holds the problems), then the problems, then the user
    expect((await supabase.from('tests').delete().eq('id', testId)).error).toBeNull()
    expect((await supabase.from('problems').delete().in('id', [p1, p2, pub])).error).toBeNull()
    await signIn(throwaway.email, throwaway.password)
    await api.deleteAccount()
    throwaway = null
    await signInAdmin()
    // soft delete: the account stays in the admin list, marked deleted
    expect((await admin.listUsers()).find((u) => u.nickname === nick)?.deletedAt).toBeTruthy()
    expect(await problemId(9101).catch(() => null)).toBeNull()
  })
})
