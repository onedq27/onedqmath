import { describe, expect, it } from 'vitest'
import { formatDuration, secondsLeft } from './format'

describe('formatDuration', () => {
  it('formats minutes and seconds', () => expect(formatDuration(75)).toBe('1:15'))
  it('formats hours', () => expect(formatDuration(3725)).toBe('1:02:05'))
  it('formats zero', () => expect(formatDuration(0)).toBe('0:00'))
})

describe('secondsLeft', () => {
  const serverNow = '2026-12-03T10:00:00Z'
  const deadline = '2026-12-03T10:01:00Z'
  const fetchedAt = Date.parse(serverNow) + 300_000 // client clock 300 s ahead

  it('uses the server clock', () => {
    expect(secondsLeft(deadline, serverNow, fetchedAt, fetchedAt)).toBe(60)
    expect(secondsLeft(deadline, serverNow, fetchedAt, fetchedAt + 10_000)).toBe(50)
  })
  it('never goes below zero', () => {
    expect(secondsLeft(deadline, serverNow, fetchedAt, fetchedAt + 61_000)).toBe(0)
    expect(secondsLeft(deadline, serverNow, fetchedAt, fetchedAt + 600_000)).toBe(0)
  })
})
