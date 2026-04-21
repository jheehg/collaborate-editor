import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import {
  createUser,
  findById,
  findByEmail,
  updateProfile,
} from '../src/services/userService.js'
import { verifyPassword } from '../src/auth/password.js'
import { truncateAll, closeDb } from './helpers.js'

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('userService', () => {
  it('createUser hashes the password and stores display name + color', async () => {
    const user = await createUser({
      email: 'alice@example.com',
      password: 'hunter2-xyz',
      displayName: 'Alice',
    })
    expect(user.email).toBe('alice@example.com')
    expect(user.displayName).toBe('Alice')
    expect(user.color).toMatch(/^#[0-9a-f]{6}$/i)
    const stored = await findById(user.id)
    expect(stored?.passwordHash.startsWith('$argon2id$')).toBe(true)
  })

  it('findByEmail returns null for unknown email', async () => {
    expect(await findByEmail('missing@example.com')).toBeNull()
  })

  it('updateProfile changes display name and color without currentPassword', async () => {
    const user = await createUser({
      email: 'a@x.com',
      password: 'pass1234',
      displayName: 'A',
    })
    await updateProfile(user.id, { displayName: 'A2', color: '#ef4444' })
    const updated = await findById(user.id)
    expect(updated?.displayName).toBe('A2')
    expect(updated?.color).toBe('#ef4444')
  })

  it('updateProfile with newPassword requires correct currentPassword', async () => {
    const user = await createUser({
      email: 'a@x.com',
      password: 'pass1234',
      displayName: 'A',
    })
    await expect(
      updateProfile(user.id, { currentPassword: 'wrong', newPassword: 'newpass1' }),
    ).rejects.toThrow(/WRONG_PASSWORD/)
  })

  it('updateProfile replaces password hash when currentPassword is correct', async () => {
    const user = await createUser({
      email: 'a@x.com',
      password: 'pass1234',
      displayName: 'A',
    })
    await updateProfile(user.id, { currentPassword: 'pass1234', newPassword: 'newpass1' })
    const updated = await findById(user.id)
    expect(await verifyPassword(updated!.passwordHash, 'newpass1')).toBe(true)
    expect(await verifyPassword(updated!.passwordHash, 'pass1234')).toBe(false)
  })
})
