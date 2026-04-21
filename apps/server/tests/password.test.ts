import { describe, it, expect } from 'vitest'
import { hashPassword, verifyPassword, DUMMY_HASH } from '../src/auth/password.js'

describe('password', () => {
  it('hash is a non-empty argon2id string', async () => {
    const hash = await hashPassword('hunter2-xyz')
    expect(hash.startsWith('$argon2id$')).toBe(true)
    expect(hash.length).toBeGreaterThan(40)
  })

  it('same plaintext yields different hashes (salt randomness)', async () => {
    const a = await hashPassword('hunter2-xyz')
    const b = await hashPassword('hunter2-xyz')
    expect(a).not.toEqual(b)
  })

  it('verify returns true for matching plaintext', async () => {
    const hash = await hashPassword('hunter2-xyz')
    expect(await verifyPassword(hash, 'hunter2-xyz')).toBe(true)
  })

  it('verify returns false for non-matching plaintext', async () => {
    const hash = await hashPassword('hunter2-xyz')
    expect(await verifyPassword(hash, 'wrong')).toBe(false)
  })

  it('DUMMY_HASH verifies to false against any plausible password', async () => {
    expect(await verifyPassword(DUMMY_HASH, 'any-password')).toBe(false)
    expect(await verifyPassword(DUMMY_HASH, '')).toBe(false)
  })
})
