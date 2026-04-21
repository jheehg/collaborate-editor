import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2'

const OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const

export async function hashPassword(plain: string): Promise<string> {
  return argonHash(plain, OPTIONS)
}

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await argonVerify(hashed, plain)
  } catch {
    return false
  }
}

// Pre-computed hash used on the negative login path so we always pay the
// argon2 cost even when the user does not exist. Defeats user enumeration
// via response-time observation. The plaintext is impossible to guess and
// never valid for a real account.
export const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzYWx0$JYE1pGJMX8b+51OmcFnC9HHr0Z/2m5Xza+lqy2TzZxE'
