import { describe, it, expect } from 'vitest'
import { colorForName } from './color.js'

describe('colorForName', () => {
  it('is stable for the same name', () => {
    expect(colorForName('jheehg')).toBe(colorForName('jheehg'))
  })
  it('returns a hex color', () => {
    expect(colorForName('alice')).toMatch(/^#[0-9a-f]{6}$/i)
  })
  it('handles empty string', () => {
    expect(colorForName('')).toMatch(/^#[0-9a-f]{6}$/i)
  })
})
