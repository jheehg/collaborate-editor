import type { FastifyInstance } from 'fastify'
import multipart from '@fastify/multipart'
import { eq } from 'drizzle-orm'
import { config } from '../config.js'
import { uploadImage } from '../services/imageService.js'
import type { ObjectStorage } from '../storage/ObjectStorage.js'
import { requireAuth } from '../auth/middleware.js'
import { db } from '../db/client.js'
import { images } from '../db/schema.js'

export async function registerImageRoutes(app: FastifyInstance, storage: ObjectStorage) {
  await app.register(multipart, { limits: { fileSize: config.maxImageBytes } })

  app.post('/api/images', { preHandler: requireAuth }, async (req, reply) => {
    const part = await req.file()
    if (!part) {
      return reply.code(400).send({ error: { code: 'NO_FILE', message: 'file field missing' } })
    }
    if (!part.mimetype.startsWith('image/')) {
      return reply.code(400).send({
        error: { code: 'INVALID_MIME_TYPE', message: `expected image/*, got ${part.mimetype}` },
      })
    }

    let buffer: Buffer
    try {
      buffer = await part.toBuffer()
    } catch (err: any) {
      if (err?.code === 'FST_FILES_LIMIT' || err?.code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(413).send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'image exceeds 10MB' } })
      }
      throw err
    }

    const documentId = (part.fields?.documentId as any)?.value as string | undefined
    const { id, url } = await uploadImage(storage, {
      buffer,
      mimeType: part.mimetype,
      documentId: documentId ?? null,
    })
    return reply.code(201).send({ id, url })
  })

  app.get<{ Params: { id: string } }>(
    '/api/images/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const { id } = req.params
      const [row] = await db.select().from(images).where(eq(images.id, id))
      if (!row) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'image not found' } })
      }
      const { body, mimeType } = await storage.getStream(row.storageKey)
      reply.header('content-type', mimeType)
      return reply.send(body)
    },
  )
}
