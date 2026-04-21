import { and, desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import * as Y from 'yjs'
import { db } from '../db/client.js'
import { documents, type DocumentRow } from '../db/schema.js'

export async function createDocument(ownerId: string): Promise<{ id: string }> {
  const id = nanoid()
  const doc = new Y.Doc()
  const binary = Buffer.from(Y.encodeStateAsUpdate(doc))
  await db.insert(documents).values({ id, ydocBinary: binary, ownerId })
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

export async function listByOwner(ownerId: string): Promise<DocumentRow[]> {
  return db
    .select()
    .from(documents)
    .where(eq(documents.ownerId, ownerId))
    .orderBy(desc(documents.updatedAt))
    .limit(100)
}

export async function getDocumentMeta(id: string): Promise<DocumentRow | null> {
  const [row] = await db.select().from(documents).where(eq(documents.id, id))
  return row ?? null
}

export async function renameDocument(
  id: string,
  ownerId: string,
  title: string,
): Promise<DocumentRow | 'NOT_FOUND' | 'FORBIDDEN'> {
  const [existing] = await db.select().from(documents).where(eq(documents.id, id))
  if (!existing) return 'NOT_FOUND'
  if (existing.ownerId !== ownerId) return 'FORBIDDEN'
  const [updated] = await db
    .update(documents)
    .set({ title, titlePinned: true, updatedAt: new Date() })
    .where(eq(documents.id, id))
    .returning()
  return updated!
}

export async function deleteDocument(
  id: string,
  ownerId: string,
): Promise<'OK' | 'NOT_FOUND' | 'FORBIDDEN'> {
  const [existing] = await db.select().from(documents).where(eq(documents.id, id))
  if (!existing) return 'NOT_FOUND'
  if (existing.ownerId !== ownerId) return 'FORBIDDEN'
  await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.ownerId, ownerId)))
  return 'OK'
}

export async function updateTitleIfUnpinned(
  id: string,
  titleCandidate: string,
): Promise<void> {
  await db
    .update(documents)
    .set({ title: titleCandidate, updatedAt: new Date() })
    .where(and(eq(documents.id, id), eq(documents.titlePinned, false)))
}
