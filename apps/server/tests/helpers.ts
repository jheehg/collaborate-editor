import type { FastifyInstance } from 'fastify'
import { sql, db } from '../src/db/client.js'
import { documents, images, sessions, users } from '../src/db/schema.js'

export async function truncateAll() {
  await db.delete(images)
  await db.delete(documents)
  await db.delete(sessions)
  await db.delete(users)
}

export async function closeDb() {
  await sql.end({ timeout: 5 })
}

export function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

export async function loginAsTestUser(
  app: FastifyInstance,
  email = 'test@example.com',
  password = 'password1',
  displayName = 'Tester',
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, password, displayName },
  })
  return `sid=${extractSid(res.headers['set-cookie'])}`
}
