import { describe, it, expect } from 'vitest'
import Fastify from 'fastify'
import { Writable } from 'node:stream'

describe('logger redaction', () => {
  it('password in request body is replaced with [Redacted]', async () => {
    const captured: string[] = []
    const stream = new Writable({
      write(chunk, _enc, cb) {
        captured.push(chunk.toString())
        cb()
      },
    })

    const app = Fastify({
      logger: {
        stream,
        redact: {
          paths: [
            'req.body.password',
            'req.body.newPassword',
            'req.body.currentPassword',
            'body.password',
          ],
          censor: '[Redacted]',
        },
      },
    })
    app.post('/echo', async (req) => {
      req.log.info({ body: req.body }, 'echo')
      return { ok: true }
    })

    await app.inject({
      method: 'POST',
      url: '/echo',
      payload: { email: 'a@b.com', password: 'super-secret-xyz-123' },
      headers: { 'content-type': 'application/json' },
    })
    await app.close()

    const combined = captured.join('')
    expect(combined).not.toContain('super-secret-xyz-123')
    expect(combined).toContain('[Redacted]')
  })
})
