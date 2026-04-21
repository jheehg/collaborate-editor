import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import * as Y from 'yjs'
import { DocumentManager } from '../src/ws/DocumentManager.js'
import { createDocument, getDocumentMeta } from '../src/services/documentService.js'
import { db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'

async function makeOwner() {
  await db.insert(users).values({
    id: 'owner1',
    email: 'owner@test.example',
    passwordHash: 'irrelevant',
    displayName: 'Owner',
    color: '#3b82f6',
  })
  return 'owner1'
}

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('document title flow', () => {
  it('initial title is Untitled', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const meta = await getDocumentMeta(id)
    expect(meta?.title).toBe('Untitled')
    expect(meta?.titlePinned).toBe(false)
  })

  it('autosave debounce updates title from first paragraph when unpinned', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const doc = (await mgr.acquire(id))!
    const fragment = doc.getXmlFragment('default')
    const paragraph = new Y.XmlElement('paragraph')
    paragraph.push([new Y.XmlText('Hello World')])
    fragment.push([paragraph])

    await new Promise((r) => setTimeout(r, 2500))

    const meta = await getDocumentMeta(id)
    expect(meta?.title).toBe('Hello World')
    expect(meta?.titlePinned).toBe(false)
  })
})
