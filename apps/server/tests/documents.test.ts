import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { documents } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'
import { truncateAll, closeDb } from './helpers.js'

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

describe('POST /api/documents', () => {
  it('creates a row containing a decodable Y.Doc binary', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/documents' })
    expect(res.statusCode).toBe(201)
    const { id } = res.json() as { id: string }
    expect(id).toMatch(/^[A-Za-z0-9_-]{10,}$/)

    const [row] = await db.select().from(documents).where(eq(documents.id, id))
    expect(row?.ydocBinary.length).toBeGreaterThan(0)

    const doc = new Y.Doc()
    Y.applyUpdate(doc, row!.ydocBinary)
    expect(doc.getText('content').toString()).toBe('')
  })
})
