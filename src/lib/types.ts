export type ApiErrorCode =
  | 'login_required'
  | 'not_found'
  | 'already_started'
  | 'not_started'
  | 'time_up'
  | 'test_not_open'
  | 'not_available_yet'
  | 'nickname_taken'
  | 'nickname_invalid'
  | 'unknown'

export type AnswerType = 'number' | 'choice'

export interface CatalogRow {
  number: number
  title: string
  level_id: number
  /** Ordered as the topics are. May be empty. */
  topic_ids: number[]
  is_free: boolean
  has_video: boolean
  solved: boolean
  image_path: string | null
}

export interface Choice {
  id: number
  text: string
}

export interface Problem {
  number: number
  title: string
  statement: string
  image_path: string | null
  level_id: number
  /** Ordered as the topics are. May be empty. */
  topic_ids: number[]
  answer_type: AnswerType
  video_url: string | null
  is_free: boolean
  choices: Choice[]
  attempted: boolean
  solved: boolean
}

export interface Solution {
  answer: string
  solution: string | null
}

export type TestStatus = 'draft' | 'published' | 'closed'
export type MyState = 'not_started' | 'in_progress' | 'finished'

export interface TestSummary {
  id: number
  title: string
  description: string
  duration_minutes: number
  status: TestStatus
  problem_count: number
  my_state: MyState
}

/** An open test on the home page. my_state is null for a guest. */
export interface ActiveTest {
  id: number
  title: string
  duration_minutes: number
  problem_count: number
  my_state: MyState | null
}

export interface AttemptProblem {
  problem_id: number
  position: number
  title: string
  statement: string
  image_path: string | null
  answer_type: AnswerType
  choices: Choice[]
}

export interface AttemptAnswer {
  problem_id: number
  answer: string | null
}

export interface Attempt {
  server_now: string
  started_at: string
  deadline: string
  finished: boolean
  problems?: AttemptProblem[]
  answers?: AttemptAnswer[]
}

/** One problem of a result. Fields after my_answer come only once the result is revealed. */
export interface ResultItem {
  position: number
  title: string
  answer_type: AnswerType
  my_answer: string | null
  /** Absent on a database older than migration 0011. */
  image_path?: string | null
  is_correct?: boolean
  statement?: string
  correct_answer?: string | null
  solution?: string | null
}

export interface TestResult {
  score: number
  total: number
  duration_seconds: number
  revealed: boolean
  items: ResultItem[]
}

export interface LeaderboardRow {
  rank: number
  nickname: string
  score: number
  duration_seconds: number
  is_me: boolean
}

export interface Profile {
  nickname: string
  isAdmin: boolean
}
