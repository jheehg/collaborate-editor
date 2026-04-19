import type { FastifyInstance } from 'fastify'

export class HttpError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message)
  }
}

export function installErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
    }
    if ((err as any).statusCode === 413) {
      return reply
        .code(413)
        .send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'request body too large' } })
    }
    app.log.error({ err }, 'unhandled error')
    return reply
      .code(500)
      .send({ error: { code: 'INTERNAL', message: 'internal server error' } })
  })
}
