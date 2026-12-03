import { describe, expect, it } from 'vitest'
import { splitMath } from './mathText'

describe('splitMath', () => {
  it('splits text and math', () => {
    expect(splitMath('Area is $2\\pi - 4$ units')).toEqual([
      { kind: 'text', value: 'Area is ' },
      { kind: 'math', value: '2\\pi - 4' },
      { kind: 'text', value: ' units' },
    ])
  })
  it('keeps a lone dollar sign as text', () => {
    expect(splitMath('costs $5')).toEqual([{ kind: 'text', value: 'costs $5' }])
  })
  it('does not pair two prices as math', () => {
    expect(splitMath('from $5 to $6')).toEqual([{ kind: 'text', value: 'from $5 to $6' }])
  })
  it('returns [] for empty text', () => {
    expect(splitMath('')).toEqual([])
  })
  it('handles adjacent math', () => {
    expect(splitMath('$a$$b$')).toEqual([
      { kind: 'math', value: 'a' },
      { kind: 'math', value: 'b' },
    ])
  })
})
