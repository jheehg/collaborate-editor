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

async function registerUser(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, password: 'pass1234', displayName: email.split('@')[0] },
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

describe('document routes are protected', () => {
  it('401 without cookie on POST /api/documents', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/documents' })
    expect(res.statusCode).toBe(401)
  })
  it('401 without cookie on GET /api/documents', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/documents' })
    expect(res.statusCode).toBe(401)
  })
})

describe('GET /api/documents returns only owner documents', () => {
  it('filters by owner', async () => {
    const alice = await registerUser(app, 'alice@x.com')
    const bob = await registerUser(app, 'bob@x.com')
    await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: alice } })
    await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: bob } })
    await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: bob } })

    const aliceRes = await app.inject({ method: 'GET', url: '/api/documents', headers: { cookie: alice } })
    expect(aliceRes.json().documents.length).toBe(1)

    const bobRes = await app.inject({ method: 'GET', url: '/api/documents', headers: { cookie: bob } })
    expect(bobRes.json().documents.length).toBe(2)
  })
})

describe('PATCH /api/documents/:id requires ownership', () => {
  it('owner can rename; title_pinned becomes true', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${id}`,
      headers: { cookie },
      payload: { title: 'My Doc' },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.title).toBe('My Doc')
    expect(body.titlePinned).toBe(true)
  })

  it('non-owner receives 403', async () => {
    const alice = await registerUser(app, 'alice@x.com')
    const bob = await registerUser(app, 'bob@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: alice } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${id}`,
      headers: { cookie: bob },
      payload: { title: 'Hijacked' },
    })
    expect(res.statusCode).toBe(403)
  })

  it('400 TITLE_TOO_LONG when title exceeds 200 chars', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${id}`,
      headers: { cookie },
      payload: { title: 'x'.repeat(201) },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('TITLE_TOO_LONG')
  })
})

describe('DELETE /api/documents/:id requires ownership', () => {
  it('owner can delete', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/documents/${id}`,
      headers: { cookie },
    })
    expect(res.statusCode).toBe(204)
    const list = await app.inject({ method: 'GET', url: '/api/documents', headers: { cookie } })
    expect(list.json().documents.length).toBe(0)
  })

  it('non-owner receives 403', async () => {
    const alice = await registerUser(app, 'alice@x.com')
    const bob = await registerUser(app, 'bob@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: alice } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/documents/${id}`,
      headers: { cookie: bob },
    })
    expect(res.statusCode).toBe(403)
  })

  it('404 when id does not exist', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/documents/does-not-exist',
      headers: { cookie },
    })
    expect(res.statusCode).toBe(404)
  })
})
