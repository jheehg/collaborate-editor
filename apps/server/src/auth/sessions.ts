import { and, eq, gt } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '../db/client.js'
import { sessions, type SessionRow } from '../db/schema.js'

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000

export async function createSession(
  userId: string,
  overrideExpiresAt?: Date,
): Promise<{ sid: string; expiresAt: Date }> {
  const sid = nanoid(32)
  const expiresAt = overrideExpiresAt ?? new Date(Date.now() + SESSION_TTL_MS)
  await db.insert(sessions).values({ sid, userId, expiresAt })
  return { sid, expiresAt }
}

export async function findBySid(sid: string): Promise<SessionRow | null> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.sid, sid), gt(sessions.expiresAt, new Date())))
  return row ?? null
}

export async function revokeSession(sid: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.sid, sid))
}

export async function revokeAllForUser(userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId))
}
