import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import FormData from 'form-data'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { images } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'
import { truncateAll, closeDb, loginAsTestUser } from './helpers.js'

let app: FastifyInstance
let cookie: string

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
  cookie = await loginAsTestUser(app)
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

function buildForm(field: string, buf: Buffer, filename: string, mime: string) {
  const fd = new FormData()
  fd.append(field, buf, { filename, contentType: mime })
  return fd
}

describe('POST /api/images', () => {
  it('rejects non-image MIME with 400', async () => {
    const form = buildForm('file', Buffer.from('not an image'), 'a.txt', 'text/plain')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: { ...form.getHeaders(), cookie },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_MIME_TYPE')
  })

  it('stores image and returns id/url for authenticated user', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: { ...form.getHeaders(), cookie },
    })
    expect(res.statusCode).toBe(201)
    const { id, url } = res.json() as { id: string; url: string }
    expect(id).toBeTruthy()
    expect(url).toContain(`/api/images/${id}`)

    const [row] = await db.select().from(images).where(eq(images.id, id))
    expect(row?.mimeType).toBe('image/png')
    expect(row?.sizeBytes).toBe(pngHeader.length)
  })

  it('401 without cookie', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: form.getHeaders(),
    })
    expect(res.statusCode).toBe(401)
  })
})

describe('GET /api/images/:id', () => {
  it('streams stored bytes with correct content-type for authenticated user', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const create = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: { ...form.getHeaders(), cookie },
    })
    const { id } = create.json() as { id: string }

    const res = await app.inject({ method: 'GET', url: `/api/images/${id}`, headers: { cookie } })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('image/png')
    expect(res.rawPayload).toEqual(pngHeader)
  })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/images/does-not-exist', headers: { cookie } })
    expect(res.statusCode).toBe(404)
  })
})
