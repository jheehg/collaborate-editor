import type { FastifyInstance } from 'fastify'

export function installShutdownHooks(app: FastifyInstance) {
  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down')
    try {
      await app.documentManager.flushAll()
    } finally {
      await app.close()
      process.exit(0)
    }
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}
