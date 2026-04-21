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

async function registerAndGetCookie(app: FastifyInstance) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@x.com', password: 'pass1234', displayName: 'A' },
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

describe('PATCH /api/users/me', () => {
  it('updates display name and color', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { displayName: 'Alice', color: '#ef4444' },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.user.displayName).toBe('Alice')
    expect(body.user.color).toBe('#ef4444')
  })

  it('400 INVALID_COLOR for non-hex color', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { color: 'red' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_COLOR')
  })

  it('400 INVALID_NAME for empty display name', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { displayName: '   ' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_NAME')
  })

  it('400 WEAK_PASSWORD when newPassword too short', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { currentPassword: 'pass1234', newPassword: 'short' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('WEAK_PASSWORD')
  })

  it('403 WRONG_PASSWORD when currentPassword is wrong', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { currentPassword: 'nope1234', newPassword: 'newpass1' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('WRONG_PASSWORD')
  })

  it('changes password when currentPassword is correct', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { currentPassword: 'pass1234', newPassword: 'newpass1' },
    })
    expect(res.statusCode).toBe(200)

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@x.com', password: 'newpass1' },
    })
    expect(loginRes.statusCode).toBe(200)
  })

  it('401 without cookie', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      payload: { displayName: 'X' },
    })
    expect(res.statusCode).toBe(401)
  })
})
