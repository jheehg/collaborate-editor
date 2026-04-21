import type { UserRow } from '../db/schema.js'
import * as users from './userService.js'
import { createSession, revokeSession } from '../auth/sessions.js'
import { verifyPassword, DUMMY_HASH } from '../auth/password.js'

export class HttpError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message)
  }
}

export async function register(input: {
  email: string
  password: string
  displayName: string
}): Promise<{ user: UserRow; sid: string; expiresAt: Date }> {
  const existing = await users.findByEmail(input.email)
  if (existing) {
    throw new HttpError(409, 'EMAIL_TAKEN', '이미 가입된 이메일입니다')
  }
  const user = await users.createUser(input)
  const session = await createSession(user.id)
  return { user, ...session }
}

export async function login(input: {
  email: string
  password: string
}): Promise<{ user: UserRow; sid: string; expiresAt: Date }> {
  const user = await users.findByEmail(input.email)
  const hashToCheck = user?.passwordHash ?? DUMMY_HASH
  const valid = await verifyPassword(hashToCheck, input.password)
  if (!user || !valid) {
    throw new HttpError(
      401,
      'INVALID_CREDENTIALS',
      '이메일 또는 비밀번호가 올바르지 않습니다',
    )
  }
  const session = await createSession(user.id)
  return { user, ...session }
}

export async function logout(sid: string): Promise<void> {
  await revokeSession(sid)
}
