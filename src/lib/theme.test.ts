import { beforeEach, describe, expect, it } from 'vitest'
import { currentTheme, saveTheme } from './theme'

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
  })

  it('is dark when nothing is saved and the device does not ask for light', () => {
    expect(currentTheme()).toBe('dark')
  })

  it('saves the choice and marks the page', () => {
    saveTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(currentTheme()).toBe('light')
  })

  it('ignores a saved value it does not know', () => {
    localStorage.setItem('onedq.theme', 'pink')
    expect(currentTheme()).toBe('dark')
  })
})
