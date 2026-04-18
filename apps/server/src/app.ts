import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { MinioStorage } from './storage/MinioStorage.js'
import { DocumentManager } from './ws/DocumentManager.js'

declare module 'fastify' {
  interface FastifyInstance {
    documentManager: DocumentManager
  }
}

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  const storage = new MinioStorage()
  await storage.ensureBucket()

  const documentManager = new DocumentManager()
  app.decorate('documentManager', documentManager)

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)

  return app
}
