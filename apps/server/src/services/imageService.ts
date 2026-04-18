import { nanoid } from 'nanoid'
import { db } from '../db/client.js'
import { images } from '../db/schema.js'
import type { ObjectStorage } from '../storage/ObjectStorage.js'

export interface UploadInput {
  buffer: Buffer
  mimeType: string
  documentId?: string | null
}

export async function uploadImage(
  storage: ObjectStorage,
  input: UploadInput,
): Promise<{ id: string; url: string }> {
  const id = nanoid()
  const key = `images/${id}`
  await storage.upload(key, input.buffer, input.mimeType)
  await db.insert(images).values({
    id,
    documentId: input.documentId ?? null,
    storageKey: key,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.length,
  })
  return { id, url: storage.publicUrl(id) }
}
