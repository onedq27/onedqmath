import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MathText from './MathText'

describe('MathText', () => {
  it('does not throw on broken formulas', () => {
    expect(() => render(<MathText text="$\frac{1}{$" />)).not.toThrow()
  })
  it('renders formulas with KaTeX and keeps text', () => {
    const { container } = render(<MathText text={'Find $x^2$\nnow'} />)
    expect(container.querySelector('.katex')).not.toBeNull()
    expect(container.textContent).toContain('Find')
    expect(container.querySelector('br')).not.toBeNull()
  })
})
