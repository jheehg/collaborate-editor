import Fastify from 'fastify'
import cors from '@fastify/cors'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { registerPublicAuthRoutes, registerProtectedAuthRoutes } from './routes/auth.js'
import { registerUserRoutes } from './routes/users.js'
import { MinioStorage } from './storage/MinioStorage.js'
import { DocumentManager } from './ws/DocumentManager.js'
import { registerYjsHandler } from './ws/yjsHandler.js'
import { installErrorHandler } from './errors.js'
import { requireAuth } from './auth/middleware.js'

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

  // Public routes
  app.get('/healthz', async () => ({ ok: true }))
  await registerPublicAuthRoutes(app)

  // Protected routes — requireAuth applied once via addHook within this encapsulated plugin
  await app.register(async (protectedApp) => {
    protectedApp.addHook('preHandler', requireAuth)

    await registerProtectedAuthRoutes(protectedApp)
    await registerUserRoutes(protectedApp)
    await registerDocumentRoutes(protectedApp)
    await registerImageRoutes(protectedApp, storage)
    await registerYjsHandler(protectedApp, documentManager)
  })

  return app
}
