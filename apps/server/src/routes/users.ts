import type { FastifyInstance } from 'fastify'
import { requireAuth } from '../auth/middleware.js'
import { findById, updateProfile } from '../services/userService.js'

const COLOR_RE = /^#[0-9a-fA-F]{6}$/

export async function registerUserRoutes(app: FastifyInstance) {
  app.patch<{
    Body: {
      displayName?: string
      color?: string
      currentPassword?: string
      newPassword?: string
    }
  }>('/api/users/me', { preHandler: requireAuth }, async (req, reply) => {
    const patch = req.body ?? {}

    if (patch.displayName !== undefined) {
      const trimmed = patch.displayName.trim()
      if (trimmed.length < 1 || patch.displayName.length > 30) {
        return reply.code(400).send({ error: { code: 'INVALID_NAME', message: '이름은 1~30자여야 합니다' } })
      }
      patch.displayName = trimmed
    }
    if (patch.color !== undefined && !COLOR_RE.test(patch.color)) {
      return reply.code(400).send({ error: { code: 'INVALID_COLOR', message: '유효한 색상이 아닙니다' } })
    }
    if (patch.newPassword !== undefined && patch.newPassword.length < 8) {
      return reply.code(400).send({ error: { code: 'WEAK_PASSWORD', message: '비밀번호는 8자 이상이어야 합니다' } })
    }

    try {
      await updateProfile(req.user.id, patch)
    } catch (err: any) {
      if (err?.code === 'WRONG_PASSWORD') {
        return reply.code(403).send({ error: { code: 'WRONG_PASSWORD', message: '현재 비밀번호가 일치하지 않습니다' } })
      }
      throw err
    }

    const updated = await findById(req.user.id)
    return reply.send({
      user: {
        id: updated!.id,
        email: updated!.email,
        displayName: updated!.displayName,
        color: updated!.color,
        createdAt: updated!.createdAt.toISOString(),
      },
    })
  })
}
