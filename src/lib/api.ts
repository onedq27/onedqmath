import { supabase } from './supabase'
import type {
  ActiveTest,
  ApiErrorCode,
  Attempt,
  CatalogRow,
  LeaderboardRow,
  Problem,
  Solution,
  TestResult,
  TestSummary,
} from './types'

const CODES: readonly ApiErrorCode[] = [
  'login_required',
  'not_found',
  'already_started',
  'not_started',
  'time_up',
  'test_not_open',
  'not_available_yet',
  'nickname_taken',
  'nickname_invalid',
]

export class ApiError extends Error {
  readonly code: ApiErrorCode

  constructor(code: ApiErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ApiError'
    this.code = code
  }
}

function toApiError(error: { message?: string }): ApiError {
  const message = error.message ?? ''
  const code = CODES.find((c) => c === message.trim()) ?? 'unknown'
  return new ApiError(code, message, { cause: error })
}

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw toApiError(error)
  return data as T
}

export const catalog = () => call<CatalogRow[]>('catalog')

export const getProblem = (number: number) => call<Problem>('get_problem', { p_number: number })

export const checkAnswer = (number: number, answer: string) =>
  call<boolean>('check_answer', { p_number: number, p_answer: answer })

export const getSolution = (number: number) => call<Solution>('get_solution', { p_number: number })

export const listTests = () => call<TestSummary[]>('list_tests')

export const activeTests = () => call<ActiveTest[]>('active_tests')

export const startTest = async (testId: number): Promise<void> => {
  await call('start_test', { p_test_id: testId })
}

export const getAttempt = (testId: number) => call<Attempt>('get_attempt', { p_test_id: testId })

export const saveAnswer = async (
  testId: number,
  problemId: number,
  answer: string,
): Promise<void> => {
  await call('save_answer', { p_test_id: testId, p_problem_id: problemId, p_answer: answer })
}

export const submitTest = async (testId: number): Promise<void> => {
  await call('submit_test', { p_test_id: testId })
}

export const testResult = (testId: number) => call<TestResult>('test_result', { p_test_id: testId })

export const leaderboard = (testId: number) =>
  call<LeaderboardRow[]>('leaderboard', { p_test_id: testId })

export const setNickname = async (nickname: string): Promise<void> => {
  await call('set_nickname', { p_nickname: nickname })
}

export const deleteAccount = async (): Promise<void> => {
  await call('delete_account')
}

export function figureUrl(path: string | null): string | null {
  if (!path) return null
  return supabase.storage.from('figures').getPublicUrl(path).data.publicUrl
}
