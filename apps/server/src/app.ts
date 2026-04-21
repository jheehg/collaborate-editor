import Fastify from 'fastify'
import cors from '@fastify/cors'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { registerAuthRoutes } from './routes/auth.js'
import { registerUserRoutes } from './routes/users.js'
import { MinioStorage } from './storage/MinioStorage.js'
import { DocumentManager } from './ws/DocumentManager.js'
import { registerYjsHandler } from './ws/yjsHandler.js'
import { installErrorHandler } from './errors.js'

declare module 'fastify' {
  interface FastifyInstance {
    documentManager: DocumentManager
  }
}

export async function buildApp() {
  const app = Fastify({
    logger: {
      redact: {
        paths: [
          'req.body.password',
          'req.body.newPassword',
          'req.body.currentPassword',
          'req.headers.cookie',
          'req.headers.authorization',
          'res.headers["set-cookie"]',
        ],
        censor: '[Redacted]',
        remove: false,
      },
    },
  })
  await app.register(cookie)
  await app.register(cors, { origin: true, credentials: true })
  await app.register(websocket)
  installErrorHandler(app)

  const storage = new MinioStorage()
  await storage.ensureBucket()

  const documentManager = new DocumentManager()
  app.decorate('documentManager', documentManager)

  app.get('/healthz', async () => ({ ok: true }))
  await registerAuthRoutes(app)
  await registerUserRoutes(app)
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)
  await registerYjsHandler(app, documentManager)

  return app
}
