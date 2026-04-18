import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerDocumentRoutes } from './routes/documents.js'

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)

  return app
}
