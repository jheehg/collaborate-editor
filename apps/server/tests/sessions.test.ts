import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { createSession, findBySid, revokeSession, revokeAllForUser } from '../src/auth/sessions.js'
import { db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'

async function makeUser(id: string) {
  await db.insert(users).values({
    id,
    email: `${id}@test.example`,
    passwordHash: 'irrelevant',
    displayName: id,
    color: '#3b82f6',
  })
}

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('sessions', () => {
  it('createSession returns sid and expiresAt ~14d in the future', async () => {
    await makeUser('u1')
    const { sid, expiresAt } = await createSession('u1')
    expect(typeof sid).toBe('string')
    expect(sid.length).toBeGreaterThanOrEqual(24)
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(fourteenDaysMs - 60_000)
    expect(expiresAt.getTime() - Date.now()).toBeLessThan(fourteenDaysMs + 60_000)
  })

  it('findBySid returns the session when valid', async () => {
    await makeUser('u1')
    const { sid } = await createSession('u1')
    const found = await findBySid(sid)
    expect(found?.userId).toBe('u1')
  })

  it('findBySid returns null for unknown sid', async () => {
    expect(await findBySid('nope')).toBeNull()
  })

  it('findBySid returns null for expired session', async () => {
    await makeUser('u1')
    const { sid } = await createSession('u1', new Date(Date.now() - 1000))
    expect(await findBySid(sid)).toBeNull()
  })

  it('revokeSession deletes the row', async () => {
    await makeUser('u1')
    const { sid } = await createSession('u1')
    await revokeSession(sid)
    expect(await findBySid(sid)).toBeNull()
  })

  it('revokeAllForUser removes every session for that user', async () => {
    await makeUser('u1')
    await makeUser('u2')
    const a = await createSession('u1')
    const b = await createSession('u1')
    const c = await createSession('u2')
    await revokeAllForUser('u1')
    expect(await findBySid(a.sid)).toBeNull()
    expect(await findBySid(b.sid)).toBeNull()
    expect(await findBySid(c.sid)).not.toBeNull()
  })
})
