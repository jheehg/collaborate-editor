import { eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from '../db/client.js'
import { users, type UserRow } from '../db/schema.js'
import { hashPassword, verifyPassword } from '../auth/password.js'
import { colorForName } from '../shared/color.js'

export interface CreateUserInput {
  email: string
  password: string
  displayName: string
}

export interface ProfileUpdate {
  displayName?: string
  color?: string
  currentPassword?: string
  newPassword?: string
}

export async function createUser(input: CreateUserInput): Promise<UserRow> {
  const id = nanoid()
  const passwordHash = await hashPassword(input.password)
  const color = colorForName(input.displayName)
  const [row] = await db
    .insert(users)
    .values({
      id,
      email: input.email,
      passwordHash,
      displayName: input.displayName,
      color,
    })
    .returning()
  return row!
}

export async function findById(id: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id))
  return row ?? null
}

export async function findByEmail(email: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.email, email))
  return row ?? null
}

export async function updateProfile(id: string, patch: ProfileUpdate): Promise<void> {
  const set: Partial<typeof users.$inferInsert> = { updatedAt: new Date() }
  if (patch.displayName !== undefined) set.displayName = patch.displayName
  if (patch.color !== undefined) set.color = patch.color

  if (patch.newPassword !== undefined) {
    if (!patch.currentPassword) {
      const err = new Error('WRONG_PASSWORD') as Error & { code: string }
      err.code = 'WRONG_PASSWORD'
      throw err
    }
    const existing = await findById(id)
    if (!existing) throw new Error('NOT_FOUND')
    const ok = await verifyPassword(existing.passwordHash, patch.currentPassword)
    if (!ok) {
      const err = new Error('WRONG_PASSWORD') as Error & { code: string }
      err.code = 'WRONG_PASSWORD'
      throw err
    }
    set.passwordHash = await hashPassword(patch.newPassword)
  }

  await db.update(users).set(set).where(eq(users.id, id))
}
