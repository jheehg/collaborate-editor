import type { FastifyInstance, FastifyReply } from 'fastify'
import { HttpError, login, logout, register } from '../services/authService.js'
import { findById } from '../services/userService.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function setSidCookie(reply: FastifyReply, sid: string, expiresAt: Date) {
  reply.setCookie('sid', sid, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  })
}

function publicUser(u: { id: string; email: string; displayName: string; color: string; createdAt: Date }) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    color: u.color,
    createdAt: u.createdAt.toISOString(),
  }
}

// Routes that do NOT require authentication
export async function registerPublicAuthRoutes(app: FastifyInstance) {
  app.post<{
    Body: { email?: string; password?: string; displayName?: string }
  }>('/api/auth/register', async (req, reply) => {
    const { email, password, displayName } = req.body ?? {}
    if (!email || !EMAIL_RE.test(email)) {
      return reply.code(400).send({ error: { code: 'INVALID_EMAIL', message: '올바른 이메일 형식이 아닙니다' } })
    }
    if (!password || password.length < 8) {
      return reply.code(400).send({ error: { code: 'WEAK_PASSWORD', message: '비밀번호는 8자 이상이어야 합니다' } })
    }
    if (!displayName || displayName.trim().length < 1 || displayName.length > 30) {
      return reply.code(400).send({ error: { code: 'INVALID_NAME', message: '이름은 1~30자여야 합니다' } })
    }

    try {
      const { user, sid, expiresAt } = await register({
        email,
        password,
        displayName: displayName.trim(),
      })
      setSidCookie(reply, sid, expiresAt)
      return reply.code(201).send({ user: publicUser(user) })
    } catch (err) {
      if (err instanceof HttpError) {
        return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
      }
      throw err
    }
  })

  app.post<{ Body: { email?: string; password?: string } }>('/api/auth/login', async (req, reply) => {
    const { email, password } = req.body ?? {}
    if (!email || !password) {
      return reply.code(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: '이메일 또는 비밀번호가 올바르지 않습니다' },
      })
    }
    try {
      const { user, sid, expiresAt } = await login({ email, password })
      setSidCookie(reply, sid, expiresAt)
      return reply.code(200).send({ user: publicUser(user) })
    } catch (err) {
      if (err instanceof HttpError) {
        return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
      }
      throw err
    }
  })
}

// Routes that REQUIRE authentication (register under a preHandler-scoped block)
export async function registerProtectedAuthRoutes(app: FastifyInstance) {
  app.post('/api/auth/logout', async (req, reply) => {
    const sid = req.cookies?.sid
    if (sid) await logout(sid)
    reply.clearCookie('sid', { path: '/' })
    return reply.code(204).send()
  })

  app.get('/api/auth/me', async (req, reply) => {
    const u = await findById(req.user.id)
    if (!u) {
      return reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } })
    }
    return reply.send({ user: publicUser(u) })
  })
}
