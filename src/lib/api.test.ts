import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const getPublicUrl = vi.fn((path: string) => ({
  data: { publicUrl: `https://example.test/storage/figures/${path}` },
}))

vi.mock('./supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    storage: { from: () => ({ getPublicUrl }) },
  },
}))

import { ApiError, checkAnswer, figureUrl, getProblem } from './api'

beforeEach(() => rpc.mockReset())

describe('api errors', () => {
  it('maps a known Postgres message to ApiError.code', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'login_required' } })
    const err = await getProblem(2).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.code).toBe('login_required')
    expect(rpc).toHaveBeenCalledWith('get_problem', { p_number: 2 })
  })

  it('gives unknown for an unrecognised message', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const err = await getProblem(2).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.code).toBe('unknown')
  })

  it('returns data and uses exact parameter names', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    await expect(checkAnswer(1, '12.5')).resolves.toBe(true)
    expect(rpc).toHaveBeenCalledWith('check_answer', { p_number: 1, p_answer: '12.5' })
  })
})

describe('figureUrl', () => {
  it('is null for null', () => {
    expect(figureUrl(null)).toBeNull()
  })
  it('builds a public url', () => {
    expect(figureUrl('a.png')).toBe('https://example.test/storage/figures/a.png')
  })
})
