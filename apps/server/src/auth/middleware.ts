import type { FastifyReply, FastifyRequest } from 'fastify'
import { findBySid } from './sessions.js'
import { findById } from '../services/userService.js'

export interface AuthedUser {
  id: string
  email: string
  displayName: string
  color: string
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthedUser
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const sid = req.cookies?.sid
  if (!sid) {
    return reply
      .code(401)
      .send({ error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } })
  }
  const session = await findBySid(sid)
  if (!session) {
    return reply
      .code(401)
      .send({ error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } })
  }
  const user = await findById(session.userId)
  if (!user) {
    return reply
      .code(401)
      .send({ error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } })
  }
  req.user = {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    color: user.color,
  }
}
