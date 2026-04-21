import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'

let app: FastifyInstance

function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

async function registerAndGetCookie(
  app: FastifyInstance,
  email = 'a@x.com',
  password = 'pass1234',
  displayName = 'A',
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, password, displayName },
  })
  return `sid=${extractSid(res.headers['set-cookie'])}`
}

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

describe('GET /api/auth/me', () => {
  it('returns current user when logged in', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    expect(res.json().user.email).toBe('a@x.com')
  })

  it('returns 401 without cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/me' })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('UNAUTHORIZED')
  })

  it('returns 401 for unknown sid', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: 'sid=does-not-exist' },
    })
    expect(res.statusCode).toBe(401)
  })
})

describe('POST /api/auth/logout', () => {
  it('revokes the session and clears the cookie', async () => {
    const cookie = await registerAndGetCookie(app)
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    })
    expect(logoutRes.statusCode).toBe(204)
    const clearHeader = String(logoutRes.headers['set-cookie'])
    expect(clearHeader).toContain('sid=')
    expect(clearHeader.toLowerCase()).toContain('expires=')

    // Same cookie is now invalid
    const meRes = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })
    expect(meRes.statusCode).toBe(401)
  })

  it('returns 401 when called without cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout' })
    expect(res.statusCode).toBe(401)
  })
})
