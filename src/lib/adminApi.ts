// All direct table reads and writes for the admin pages. The database policies
// allow these only for the admin; the UI gate is just to avoid confusing screens.
import { supabase } from './supabase'
import { leaderboard } from './api'
import type { AnswerType, LeaderboardRow, TestStatus } from './types'

// ---------- errors ----------

interface DbError {
  message?: string
  code?: string
}

export class AdminError extends Error {
  readonly code: 'number_taken' | 'other'

  constructor(message: string, code: 'number_taken' | 'other' = 'other') {
    super(message)
    this.name = 'AdminError'
    this.code = code
  }
}

/** Turns a database error (including trigger messages) into a plain sentence. */
export function explainError(error: DbError, context?: { number?: number }): AdminError {
  const text = (error.message ?? '').toLowerCase()
  if (error.code === '23505' && text.includes('number')) {
    return new AdminError(`Problem number ${context?.number} is already used.`, 'number_taken')
  }
  if (text.includes('problem_is_published')) {
    return new AdminError('A published problem cannot be added to a test. Unpublish it first.')
  }
  if (text.includes('problem_in_open_test')) {
    return new AdminError('This problem is in a test that is not closed yet, so it cannot be published or made free.')
  }
  if (text.includes('problem_in_running_attempt')) {
    return new AdminError(
      'This problem is in a test where someone is still answering. You can publish it once the last attempt has ended.',
    )
  }
  if (text.includes('problem_in_other_test')) {
    return new AdminError('This problem is already used in another test. A problem can be in one test only.')
  }
  if (text.includes('test_not_draft')) {
    return new AdminError('The problems of a test can only be changed while the test is a draft.')
  }
  if (text.includes('too_many_active_tests')) {
    return new AdminError('Four tests are already open. Switch one off or close it first.')
  }
  if (text.includes('test_status_invalid')) {
    return new AdminError('A test can only move from draft to published, and from published to closed.')
  }
  if (error.code === '42501' || text.includes('row-level security') || text.includes('permission denied')) {
    return new AdminError('You are not allowed to do this. Sign in again as the admin.')
  }
  return new AdminError(error.message || 'Something went wrong. Please try again.')
}

function check(error: DbError | null, context?: { number?: number }): void {
  if (error) throw explainError(error, context)
}

// ---------- paging ----------

const PAGE = 1000

/** Reads every row of a query, a page at a time (PostgREST returns at most 1000 rows per request). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: DbError | null }>,
): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    check(error)
    const rows = (data ?? []) as T[]
    all.push(...rows)
    if (rows.length < PAGE) return all
  }
}

// ---------- problems ----------

export interface ProblemRow {
  id: number
  number: number
  title: string
  image_path: string | null
  level_id: number | null
  topic_ids: number[]
  answer_type: AnswerType | null
  is_free: boolean
  is_published: boolean
  /** Title of the test that uses this problem, if any. */
  testTitle: string | null
  /** True while that test is not closed: the problem can then be neither published nor made free. */
  testOpen: boolean
}

export async function listProblems(): Promise<ProblemRow[]> {
  const [problems, links] = await Promise.all([
    fetchAll<Omit<ProblemRow, 'testTitle' | 'testOpen' | 'topic_ids'> & { problem_topics: { topic_id: number }[] | null }>((a, b) =>
      supabase
        .from('problems')
        .select('id,number,title,image_path,level_id,answer_type,is_free,is_published,problem_topics(topic_id)')
        .order('number')
        .range(a, b),
    ),
    fetchAll<{ problem_id: number; tests: { title: string; status: string } | null }>((a, b) =>
      supabase.from('test_problems').select('problem_id, tests(title,status)').order('test_id').order('problem_id').range(a, b),
    ),
  ])
  const inTest = new Map<number, string>()
  const open = new Set<number>()
  for (const l of links) {
    inTest.set(l.problem_id, l.tests?.title ?? 'a test')
    if (l.tests?.status !== 'closed') open.add(l.problem_id)
  }
  return problems.map(({ problem_topics, ...p }) => ({
    ...p,
    topic_ids: (problem_topics ?? []).map((t) => t.topic_id),
    testTitle: inTest.get(p.id) ?? null,
    testOpen: open.has(p.id),
  }))
}

/** Turns "published" or "free" on or off for one problem, straight from the list. */
export async function setProblemFlag(
  id: number,
  flag: 'is_published' | 'is_free',
  value: boolean,
): Promise<void> {
  const { error } = await supabase.from('problems').update({ [flag]: value }).eq('id', id)
  check(error)
}

export async function nextProblemNumber(): Promise<number> {
  const { data, error } = await supabase
    .from('problems')
    .select('number')
    .order('number', { ascending: false })
    .limit(1)
  check(error)
  const top = (data as { number: number }[] | null)?.[0]?.number ?? 0
  return top + 1
}

export interface ChoiceDraft {
  key: string
  text: string
  correct: boolean
}

export interface ProblemForm {
  number: string
  title: string
  statement: string
  imagePath: string | null
  levelId: string
  /** Topic ids as strings, like the other ids of the form. At least one. */
  topicIds: string[]
  answerType: AnswerType
  videoUrl: string
  isFree: boolean
  isPublished: boolean
  numericAnswer: string
  tolerance: string
  solution: string
  choices: ChoiceDraft[]
}

/** True when a test (of any status) includes this problem. */
export async function problemInTest(id: number): Promise<boolean> {
  const { data, error } = await supabase.from('test_problems').select('test_id').eq('problem_id', id).limit(1)
  check(error)
  return ((data ?? []) as unknown[]).length > 0
}

export async function loadProblem(id: number): Promise<ProblemForm> {
  const [p, t, c, s] = await Promise.all([
    supabase.from('problems').select('*').eq('id', id).single(),
    supabase.from('problem_topics').select('topic_id').eq('problem_id', id).order('topic_id'),
    supabase.from('problem_choices').select('id,text,sort_order').eq('problem_id', id).order('sort_order').order('id'),
    supabase.from('problem_secrets').select('*').eq('problem_id', id).maybeSingle(),
  ])
  check(p.error)
  check(t.error)
  check(c.error)
  check(s.error)
  const row = p.data as Record<string, unknown>
  const secret = (s.data ?? {}) as Record<string, unknown>
  const choices = ((c.data ?? []) as { id: number; text: string }[]).map((ch) => ({
    key: `c${ch.id}`,
    text: ch.text,
    correct: ch.id === secret.correct_choice_id,
  }))
  return {
    number: String(row.number),
    title: String(row.title ?? ''),
    statement: String(row.statement ?? ''),
    imagePath: (row.image_path as string | null) ?? null,
    levelId: row.level_id == null ? '' : String(row.level_id),
    topicIds: ((t.data ?? []) as { topic_id: number }[]).map((r) => String(r.topic_id)),
    answerType: (row.answer_type as AnswerType) ?? 'number',
    videoUrl: String(row.video_url ?? ''),
    isFree: Boolean(row.is_free),
    isPublished: Boolean(row.is_published),
    numericAnswer: secret.numeric_answer == null ? '' : String(secret.numeric_answer),
    tolerance: secret.tolerance == null ? '0' : String(secret.tolerance),
    solution: String(secret.solution ?? ''),
    choices,
  }
}

/**
 * Writes problems, problem_topics, problem_choices and problem_secrets. Returns the problem id.
 * Pass the id of an existing problem to update it. Choices are synced by position
 * (see syncChoices); switching to a number answer clears the secret, then removes the choices.
 */
export async function saveProblem(
  form: ProblemForm,
  existingId: number | null,
  /** Called as soon as the problem row exists, so a retry after a later failure updates it. */
  onCreated?: (id: number) => void,
): Promise<number> {
  const number = Number(form.number)
  const fields = {
    number,
    title: form.title.trim(),
    statement: form.statement,
    image_path: form.imagePath,
    level_id: form.levelId ? Number(form.levelId) : null,
    answer_type: form.answerType,
    video_url: form.videoUrl.trim() || null,
    is_free: form.isFree,
    is_published: form.isPublished,
  }

  let id = existingId
  if (id === null) {
    const { data, error } = await supabase.from('problems').insert(fields).select('id').single()
    check(error, { number })
    id = (data as { id: number }).id
    onCreated?.(id)
  } else {
    const { error } = await supabase.from('problems').update(fields).eq('id', id)
    check(error, { number })
  }
  await syncTopics(id, form.topicIds.map(Number))

  // The secret row never has its correct_choice_id nulled while the problem has choices,
  // so a published problem keeps grading correctly during a save.
  const common = {
    problem_id: id,
    numeric_answer: form.answerType === 'number' ? Number(form.numericAnswer) : null,
    tolerance: form.answerType === 'number' ? Number(form.tolerance || '0') : 0,
    solution: form.solution.trim() ? form.solution : null,
  }

  if (form.answerType === 'number') {
    const cleared = await supabase.from('problem_secrets').upsert({ ...common, correct_choice_id: null })
    check(cleared.error)
    const del = await supabase.from('problem_choices').delete().eq('problem_id', id)
    check(del.error)
    return id
  }

  const secretResult = await supabase.from('problem_secrets').upsert(common)
  check(secretResult.error)
  await syncChoices(id, form.choices)
  return id
}

/** Makes the problem's topics equal to topicIds: adds the missing first, so it never has none on the way. */
async function syncTopics(problemId: number, topicIds: number[]): Promise<void> {
  const current = await supabase.from('problem_topics').select('topic_id').eq('problem_id', problemId)
  check(current.error)
  const have = ((current.data ?? []) as { topic_id: number }[]).map((r) => r.topic_id)
  const missing = topicIds.filter((id) => !have.includes(id))
  const surplus = have.filter((id) => !topicIds.includes(id))
  if (missing.length) {
    const ins = await supabase.from('problem_topics').insert(missing.map((topic_id) => ({ problem_id: problemId, topic_id })))
    check(ins.error)
  }
  if (surplus.length) {
    const del = await supabase.from('problem_topics').delete().eq('problem_id', problemId).in('topic_id', surplus)
    check(del.error)
  }
}

/**
 * Brings the stored choices in line with the form by position, so choice ids stay
 * stable (recorded answers refer to them) and id order equals display order.
 * Existing rows are updated in place, extra ones inserted at the end in one insert,
 * surplus ones deleted from the end after the correct choice has been repointed.
 */
async function syncChoices(problemId: number, choices: ChoiceDraft[]): Promise<void> {
  const [current, secret] = await Promise.all([
    supabase.from('problem_choices').select('id,text,sort_order').eq('problem_id', problemId).order('sort_order').order('id'),
    supabase.from('problem_secrets').select('correct_choice_id').eq('problem_id', problemId).maybeSingle(),
  ])
  check(current.error)
  check(secret.error)
  const existing = (current.data ?? []) as { id: number; text: string; sort_order: number }[]
  const oldCorrect = (secret.data as { correct_choice_id: number | null } | null)?.correct_choice_id ?? null
  const wanted = choices.map((c) => c.text.trim())
  const ids = existing.slice(0, wanted.length).map((e) => e.id)

  for (let i = 0; i < ids.length; i++) {
    const row = existing[i]
    if (row.text === wanted[i] && row.sort_order === i + 1) continue
    const upd = await supabase.from('problem_choices').update({ text: wanted[i], sort_order: i + 1 }).eq('id', row.id)
    check(upd.error)
  }

  if (wanted.length > existing.length) {
    const rows = wanted.slice(existing.length).map((text, k) => ({ problem_id: problemId, text, sort_order: existing.length + k + 1 }))
    const ins = await supabase.from('problem_choices').insert(rows).select('id,sort_order').order('sort_order')
    check(ins.error)
    for (const r of (ins.data ?? []) as { id: number }[]) ids.push(r.id)
  }

  const correctId = ids[choices.findIndex((c) => c.correct)] ?? null
  if (correctId !== oldCorrect) {
    const upd = await supabase.from('problem_secrets').update({ correct_choice_id: correctId }).eq('problem_id', problemId)
    check(upd.error)
  }

  if (existing.length > wanted.length) {
    const surplus = existing.slice(wanted.length).map((e) => e.id)
    const del = await supabase.from('problem_choices').delete().in('id', surplus)
    check(del.error)
  }
}

// ---------- figures ----------

export const FIGURE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}
export const FIGURE_MAX_BYTES = 2 * 1024 * 1024

/** Returns an error sentence, or null when the file is acceptable. */
export function figureProblem(file: { type: string; size: number }): string | null {
  if (!FIGURE_TYPES[file.type]) return 'Use a PNG, JPEG, WebP or SVG image.'
  if (file.size > FIGURE_MAX_BYTES) return 'The image is larger than 2 MB.'
  return null
}

export async function uploadFigure(file: File): Promise<string> {
  const path = `${crypto.randomUUID()}.${FIGURE_TYPES[file.type]}`
  const { error } = await supabase.storage.from('figures').upload(path, file, { contentType: file.type })
  check(error)
  return path
}

export async function removeFigure(path: string): Promise<void> {
  await supabase.storage.from('figures').remove([path])
}

// ---------- video link ----------

const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']

/** Returns an error sentence, or null when empty or valid. */
export function videoLinkProblem(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  try {
    const url = new URL(v)
    if (url.protocol === 'https:' && YOUTUBE_HOSTS.includes(url.hostname)) return null
  } catch {
    // fall through
  }
  return 'Use a link that starts with https:// and points to youtube.com or youtu.be.'
}

/** Returns a plain sentence for the first thing wrong with the form, or null. */
export function validateProblem(f: ProblemForm): string | null {
  const num = Number(f.number)
  if (!f.number.trim() || !Number.isInteger(num) || num <= 0) return 'The problem number must be a whole number above zero.'
  if (!f.title.trim()) return 'Give the problem a title.'
  if (!f.levelId) return 'Pick a level.'
  if (!f.topicIds.length) return 'Pick at least one topic.'
  const video = videoLinkProblem(f.videoUrl)
  if (video) return video
  if (f.answerType === 'number') {
    if (!f.numericAnswer.trim() || !Number.isFinite(Number(f.numericAnswer))) return 'Enter the correct answer as a number.'
    const tol = Number(f.tolerance || '0')
    if (!Number.isFinite(tol) || tol < 0) return 'The tolerance must be zero or more.'
    return null
  }
  if (f.choices.some((c) => !c.text.trim())) return 'Fill in every choice, or remove the empty ones.'
  if (f.choices.length < 2) return 'Add at least two choices.'
  if (f.choices.filter((c) => c.correct).length !== 1) return 'Mark exactly one choice as correct.'
  return null
}

// ---------- taxonomy ----------

export type TaxonomyTable = 'levels' | 'topics'

export async function addTaxon(table: TaxonomyTable, name: string, sortOrder: number): Promise<void> {
  const { error } = await supabase.from(table).insert({ name: name.trim(), sort_order: sortOrder })
  if (error?.code === '23505') throw new AdminError('That name already exists.')
  check(error)
}

export async function renameTaxon(table: TaxonomyTable, id: number, name: string): Promise<void> {
  const { error } = await supabase.from(table).update({ name: name.trim() }).eq('id', id)
  if (error?.code === '23505') throw new AdminError('That name already exists.')
  check(error)
}

// ---------- tests ----------

export interface TestRow {
  id: number
  title: string
  description: string
  duration_minutes: number
  status: TestStatus
  /** Off: hidden from users and cannot be started. */
  is_active: boolean
  problemCount: number
}

export async function listAdminTests(): Promise<TestRow[]> {
  const [t, tp] = await Promise.all([
    fetchAll<Omit<TestRow, 'problemCount'>>((a, b) =>
      supabase.from('tests').select('id,title,description,duration_minutes,status,is_active').order('id', { ascending: false }).range(a, b),
    ),
    fetchAll<{ test_id: number }>((a, b) =>
      supabase.from('test_problems').select('test_id').order('test_id').order('problem_id').range(a, b),
    ),
  ])
  const counts = new Map<number, number>()
  for (const r of tp) counts.set(r.test_id, (counts.get(r.test_id) ?? 0) + 1)
  return t.map((x) => ({ ...x, problemCount: counts.get(x.id) ?? 0 }))
}

export interface TestDetail {
  id: number
  title: string
  description: string
  duration_minutes: number
  status: TestStatus
  problemIds: number[]
}

export async function loadTest(id: number): Promise<TestDetail> {
  const [t, tp] = await Promise.all([
    supabase.from('tests').select('id,title,description,duration_minutes,status').eq('id', id).single(),
    supabase.from('test_problems').select('problem_id,position').eq('test_id', id).order('position'),
  ])
  check(t.error)
  check(tp.error)
  return {
    ...(t.data as Omit<TestDetail, 'problemIds'>),
    problemIds: ((tp.data ?? []) as { problem_id: number }[]).map((r) => r.problem_id),
  }
}

export interface PlainProblem {
  id: number
  number: number
  title: string
  image_path: string | null
}

export async function listProblemsByIds(ids: number[]): Promise<PlainProblem[]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase.from('problems').select('id,number,title,image_path').in('id', ids)
  check(error)
  return (data ?? []) as PlainProblem[]
}

/**
 * Problems that can go into a test: unpublished and in no test, or only in `forTestId`
 * (the test being edited). A problem can be in one test only.
 */
export async function listUnpublishedProblems(forTestId: number | null = null): Promise<PlainProblem[]> {
  const [problems, links] = await Promise.all([
    fetchAll<PlainProblem>((a, b) =>
      supabase.from('problems').select('id,number,title,image_path').eq('is_published', false).order('number').range(a, b),
    ),
    fetchAll<{ problem_id: number; test_id: number }>((a, b) =>
      supabase.from('test_problems').select('problem_id,test_id').order('test_id').order('problem_id').range(a, b),
    ),
  ])
  const taken = new Set(links.filter((l) => l.test_id !== forTestId).map((l) => l.problem_id))
  return problems.filter((p) => !taken.has(p.id))
}

export interface TestForm {
  title: string
  description: string
  durationMinutes: number
  problemIds: number[]
}

/** Creates or updates a test. For an existing test the problem list is replaced (draft only). */
export async function saveTest(form: TestForm, existingId: number | null): Promise<number> {
  const fields = {
    title: form.title.trim(),
    description: form.description,
    duration_minutes: form.durationMinutes,
  }
  let id = existingId
  if (id === null) {
    const { data, error } = await supabase.from('tests').insert(fields).select('id').single()
    check(error)
    id = (data as { id: number }).id
  } else {
    const { error } = await supabase.from('tests').update(fields).eq('id', id)
    check(error)
  }
  // Add and reorder first (one statement, so a refused problem changes nothing),
  // then remove the problems that are no longer in the list.
  if (form.problemIds.length > 0) {
    const rows = form.problemIds.map((problem_id, i) => ({ test_id: id, problem_id, position: i + 1 }))
    const up = await supabase.from('test_problems').upsert(rows, { onConflict: 'test_id,problem_id' })
    check(up.error)
  }
  const keep = form.problemIds
  const del = supabase.from('test_problems').delete().eq('test_id', id)
  const removed = await (keep.length > 0 ? del.not('problem_id', 'in', `(${keep.join(',')})`) : del)
  check(removed.error)
  return id
}

export async function setTestStatus(id: number, status: 'published' | 'closed'): Promise<void> {
  const { error } = await supabase.from('tests').update({ status }).eq('id', id)
  check(error)
}

/** Switches a test on or off. Off: users do not see it and cannot start it. */
export async function setTestActive(id: number, active: boolean): Promise<void> {
  const { error } = await supabase.from('tests').update({ is_active: active }).eq('id', id)
  check(error)
}

// ---------- results ----------

export interface ResultsGrid {
  title: string
  leaderboard: LeaderboardRow[]
  problems: { id: number; position: number; number: number; title: string }[]
  participants: {
    attemptId: number
    nickname: string
    running: boolean
    score: number | null
    /** problem id -> true (right), false (wrong), undefined (not answered) */
    marks: Record<number, boolean | undefined>
  }[]
}

const ATTEMPT_CHUNK = 100

export async function loadResults(testId: number): Promise<ResultsGrid> {
  // Finalizes expired attempts so they are no longer shown as running.
  const board = await leaderboard(testId)
  const [t, tp, attempts] = await Promise.all([
    supabase.from('tests').select('title').eq('id', testId).single(),
    supabase.from('test_problems').select('problem_id,position,problems(number,title)').eq('test_id', testId).order('position'),
    fetchAll<{ id: number; submitted_at: string | null; score: number | null; profiles: { nickname: string; deleted_at: string | null } | null }>(
      (a, b) =>
        supabase
          .from('test_attempts')
          .select('id,submitted_at,score,profiles(nickname,deleted_at)')
          .eq('test_id', testId)
          .order('score', { ascending: false, nullsFirst: false })
          .order('id')
          .range(a, b),
    ),
  ])
  check(t.error)
  check(tp.error)
  // Answers are read in chunks of attempt ids, so the request address stays short.
  const answers: { attempt_id: number; problem_id: number; is_correct: boolean | null }[] = []
  for (let i = 0; i < attempts.length; i += ATTEMPT_CHUNK) {
    const ids = attempts.slice(i, i + ATTEMPT_CHUNK).map((a) => a.id)
    answers.push(
      ...(await fetchAll<(typeof answers)[number]>((a, b) =>
        supabase
          .from('test_answers')
          .select('attempt_id,problem_id,is_correct')
          .in('attempt_id', ids)
          .order('attempt_id')
          .order('problem_id')
          .range(a, b),
      )),
    )
  }
  return {
    title: (t.data as { title: string }).title,
    leaderboard: board,
    problems: ((tp.data ?? []) as unknown as {
      problem_id: number
      position: number
      problems: { number: number; title: string } | null
    }[]).map((r) => ({
      id: r.problem_id,
      position: r.position,
      number: r.problems?.number ?? 0,
      title: r.problems?.title ?? '',
    })),
    participants: attempts.map((a) => {
      const running = a.submitted_at === null
      const marks: Record<number, boolean | undefined> = {}
      // Answers of a running attempt are not graded yet, so they show no mark.
      if (!running) {
        for (const x of answers) if (x.attempt_id === a.id) marks[x.problem_id] = x.is_correct === true
      }
      return {
        attemptId: a.id,
        nickname: (a.profiles?.nickname ?? 'unknown') + (a.profiles?.deleted_at ? ' (deleted)' : ''),
        running,
        score: running ? null : a.score,
        marks,
      }
    }),
  }
}

// ---------- users ----------

export interface UserRow {
  id: string
  nickname: string
  joined: string | null
  /** when the account was deleted by its owner; null for a live account */
  deletedAt: string | null
  solved: number
  testsTaken: number
}

export async function listUsers(): Promise<UserRow[]> {
  const [profiles, attempts, testAttempts] = await Promise.all([
    fetchAll<{ id: string; nickname: string; created_at: string | null; deleted_at: string | null }>((a, b) =>
      supabase.from('profiles').select('id,nickname,created_at,deleted_at').order('created_at', { ascending: false }).order('id').range(a, b),
    ),
    fetchAll<{ user_id: string; problem_id: number }>((a, b) =>
      supabase.from('attempts').select('user_id,problem_id').eq('is_correct', true).order('id').range(a, b),
    ),
    fetchAll<{ user_id: string }>((a, b) => supabase.from('test_attempts').select('user_id').order('id').range(a, b)),
  ])
  const solved = new Map<string, Set<number>>()
  for (const r of attempts) {
    if (!solved.has(r.user_id)) solved.set(r.user_id, new Set())
    solved.get(r.user_id)!.add(r.problem_id)
  }
  const taken = new Map<string, number>()
  for (const r of testAttempts) taken.set(r.user_id, (taken.get(r.user_id) ?? 0) + 1)
  return profiles.map((u) => ({
    id: u.id,
    nickname: u.nickname,
    joined: u.created_at,
    deletedAt: u.deleted_at,
    solved: solved.get(u.id)?.size ?? 0,
    testsTaken: taken.get(u.id) ?? 0,
  }))
}
