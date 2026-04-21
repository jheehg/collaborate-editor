import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'
import * as password from '../src/auth/password.js'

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

describe('POST /api/auth/login', () => {
  it('returns 200 and sets sid cookie with correct credentials', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'a@x.com', password: 'pass1234', displayName: 'A' },
    })

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@x.com', password: 'pass1234' },
    })
    expect(res.statusCode).toBe(200)
    expect(String(res.headers['set-cookie'])).toContain('sid=')
  })

  it('returns 401 INVALID_CREDENTIALS for wrong password', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'a@x.com', password: 'pass1234', displayName: 'A' },
    })
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@x.com', password: 'wrong' },
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('INVALID_CREDENTIALS')
  })

  it('returns 401 INVALID_CREDENTIALS for unknown email', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'missing@example.com', password: 'pass1234' },
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('INVALID_CREDENTIALS')
  })

  it('calls verifyPassword even when user does not exist (timing defense)', async () => {
    const spy = vi.spyOn(password, 'verifyPassword')
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'noone@example.com', password: 'pass1234' },
    })
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})
