import type { FastifyInstance } from 'fastify'
import { requireAuth } from '../auth/middleware.js'
import {
  createDocument,
  deleteDocument,
  getDocumentMeta,
  listByOwner,
  renameDocument,
} from '../services/documentService.js'

export async function registerDocumentRoutes(app: FastifyInstance) {
  app.get('/api/documents', { preHandler: requireAuth }, async (req, reply) => {
    const rows = await listByOwner(req.user.id)
    return reply.send({
      documents: rows.map((r) => ({
        id: r.id,
        title: r.title,
        updatedAt: r.updatedAt.toISOString(),
        ownerId: r.ownerId,
      })),
    })
  })

  app.post('/api/documents', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = await createDocument(req.user.id)
    return reply.code(201).send({ id })
  })

  app.patch<{
    Params: { id: string }
    Body: { title?: string }
  }>(
    '/api/documents/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const title = req.body?.title
      if (typeof title !== 'string' || title.length > 200) {
        return reply
          .code(400)
          .send({ error: { code: 'TITLE_TOO_LONG', message: '제목은 200자 이하여야 합니다' } })
      }
      const normalized = title.trim().length === 0 ? 'Untitled' : title
      const result = await renameDocument(req.params.id, req.user.id, normalized)
      if (result === 'NOT_FOUND') {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '문서를 찾을 수 없습니다' } })
      }
      if (result === 'FORBIDDEN') {
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: '이 작업을 수행할 권한이 없습니다' } })
      }
      return reply.send({ id: result.id, title: result.title, titlePinned: result.titlePinned })
    },
  )

  app.delete<{ Params: { id: string } }>(
    '/api/documents/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const result = await deleteDocument(req.params.id, req.user.id)
      if (result === 'NOT_FOUND') {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '문서를 찾을 수 없습니다' } })
      }
      if (result === 'FORBIDDEN') {
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: '이 작업을 수행할 권한이 없습니다' } })
      }
      return reply.code(204).send()
    },
  )

  // Existence probe used by the frontend
  app.get<{ Params: { id: string } }>(
    '/api/documents/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const meta = await getDocumentMeta(req.params.id)
      if (!meta) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '문서를 찾을 수 없습니다' } })
      }
      return reply.send({
        id: meta.id,
        title: meta.title,
        updatedAt: meta.updatedAt.toISOString(),
        ownerId: meta.ownerId,
      })
    },
  )
}
