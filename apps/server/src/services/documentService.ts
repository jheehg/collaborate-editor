import { nanoid } from 'nanoid'
import * as Y from 'yjs'
import { db } from '../db/client.js'
import { documents } from '../db/schema.js'
import { eq } from 'drizzle-orm'

export async function createDocument(): Promise<{ id: string }> {
  const id = nanoid()
  const doc = new Y.Doc()
  const binary = Buffer.from(Y.encodeStateAsUpdate(doc))
  await db.insert(documents).values({ id, ydocBinary: binary })
  return { id }
}

export async function loadDocumentBinary(id: string): Promise<Buffer | null> {
  const [row] = await db.select().from(documents).where(eq(documents.id, id))
  return row?.ydocBinary ?? null
}

export async function saveDocumentBinary(id: string, binary: Buffer): Promise<void> {
  await db
    .update(documents)
    .set({ ydocBinary: binary, updatedAt: new Date() })
    .where(eq(documents.id, id))
}
