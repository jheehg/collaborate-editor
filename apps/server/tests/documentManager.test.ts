import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { DocumentManager } from '../src/ws/DocumentManager.js'
import { createDocument, loadDocumentBinary } from '../src/services/documentService.js'
import { db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import * as Y from 'yjs'
import { truncateAll, closeDb } from './helpers.js'

async function makeOwner(id = 'owner') {
  await db.insert(users).values({
    id,
    email: `${id}@test.example`,
    passwordHash: 'irrelevant',
    displayName: id,
    color: '#3b82f6',
  })
  return id
}

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('DocumentManager', () => {
  it('returns null for unknown doc', async () => {
    const mgr = new DocumentManager()
    expect(await mgr.acquire('nope')).toBeNull()
  })

  it('loads from DB on first acquire and reuses on second', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const doc1 = await mgr.acquire(id)
    const doc2 = await mgr.acquire(id)
    expect(doc1).toBe(doc2)
  })

  it('debounced autosave persists edits to DB', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const doc = (await mgr.acquire(id))!
    doc.getText('content').insert(0, 'Hello')

    await new Promise((r) => setTimeout(r, 2500))

    const binary = await loadDocumentBinary(id)
    const restored = new Y.Doc()
    Y.applyUpdate(restored, binary!)
    expect(restored.getText('content').toString()).toBe('Hello')
  })

  it('serializes concurrent acquires for the same doc', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const [a, b, c] = await Promise.all([
      mgr.acquire(id),
      mgr.acquire(id),
      mgr.acquire(id),
    ])
    expect(a).not.toBeNull()
    expect(a).toBe(b)
    expect(b).toBe(c)
    const entry = mgr._internalGet(id)
    expect(entry?.subscribers).toBe(3)
  })
})
