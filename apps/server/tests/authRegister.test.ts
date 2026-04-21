import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'
import { db } from '../src/db/client.js'
import { sessions, users } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'

let app: FastifyInstance

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('POST /api/auth/register', () => {
  it('returns 201 with user, sets sid cookie, creates user and session rows', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'pass1234', displayName: 'Alice' },
    })
    expect(res.statusCode).toBe(201)
    const body = res.json() as { user: { id: string; email: string; displayName: string; color: string } }
    expect(body.user.email).toBe('alice@example.com')
    expect(body.user.displayName).toBe('Alice')
    expect(body.user.color).toMatch(/^#[0-9a-f]{6}$/i)

    const cookie = res.headers['set-cookie']
    expect(String(cookie)).toContain('sid=')
    expect(String(cookie)).toContain('HttpOnly')
    expect(String(cookie)).toContain('SameSite=Lax')

    const [u] = await db.select().from(users).where(eq(users.email, 'alice@example.com'))
    expect(u?.passwordHash.startsWith('$argon2id$')).toBe(true)

    const ss = await db.select().from(sessions).where(eq(sessions.userId, u!.id))
    expect(ss.length).toBe(1)
  })

  it('409 EMAIL_TAKEN when email already registered', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'pass1234', displayName: 'Alice' },
    })
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'pass9999', displayName: 'Alice2' },
    })
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('EMAIL_TAKEN')
  })

  it('400 INVALID_EMAIL for missing @', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'no-at-sign', password: 'pass1234', displayName: 'A' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_EMAIL')
  })

  it('400 WEAK_PASSWORD for 7-char password', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'b@x.com', password: 'short1', displayName: 'A' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('WEAK_PASSWORD')
  })

  it('400 INVALID_NAME for 0-length displayName', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'b@x.com', password: 'pass1234', displayName: '' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_NAME')
  })
})
