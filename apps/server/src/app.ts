import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { MinioStorage } from './storage/MinioStorage.js'

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  const storage = new MinioStorage()
  await storage.ensureBucket()

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)

  return app
}
