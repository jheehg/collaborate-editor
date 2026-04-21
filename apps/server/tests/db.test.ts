import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { db } from '../src/db/client.js'
import { documents, users } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'
import { eq } from 'drizzle-orm'

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('documents table', () => {
  it('round-trips id and bytea', async () => {
    await db.insert(users).values({
      id: 'owner',
      email: 'owner@test.example',
      passwordHash: 'irrelevant',
      displayName: 'owner',
      color: '#3b82f6',
    })
    const payload = Buffer.from([1, 2, 3, 4, 5])
    await db.insert(documents).values({ id: 'abc', ydocBinary: payload, ownerId: 'owner' })

    const [row] = await db.select().from(documents).where(eq(documents.id, 'abc'))
    expect(row?.ydocBinary).toEqual(payload)
  })
})
