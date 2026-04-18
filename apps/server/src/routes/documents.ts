import type { FastifyInstance } from 'fastify'
import { createDocument } from '../services/documentService.js'

export async function registerDocumentRoutes(app: FastifyInstance) {
  app.post('/api/documents', async (_req, reply) => {
    const { id } = await createDocument()
    return reply.code(201).send({ id })
  })
}
