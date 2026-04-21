# Phase 2a — Local Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add email/password authentication, Postgres-backed sessions, document ownership, and a "my documents" UI to the collaborative editor while preserving real-time collaboration for any authenticated user.

**Architecture:** Fastify gains a `requireAuth` `preHandler` that reads an HttpOnly `sid` cookie, validates the session row in Postgres, and populates `req.user`. The same hook guards HTTP and WebSocket routes (the WS upgrade is an HTTP request that carries cookies automatically). Ownership is recorded on `documents.owner_id` but is only consulted for listing, rename, and delete — the editor and WebSocket remain open to any logged-in user. React gains an `AuthContext` that fetches `/api/auth/me` on mount and drives `<ProtectedRoute>` guards.

**Tech Stack:** Fastify 5, `@fastify/cookie`, `@node-rs/argon2`, Drizzle ORM, PostgreSQL, React 18, React Router 6, Vite, Vitest, Playwright.

**Spec reference:** `docs/superpowers/specs/2026-04-21-phase2a-auth-design.md`

---

## Prerequisites

- Phase 2a work happens on `feat/phase2-auth` (already created, diverged from `master`).
- Node 22.18.0 and pnpm 10.14.0 (pinned via `.tool-versions`).
- Docker containers `postgres` and `minio` running healthy.
- Working tree should be clean at the start of each task except for untracked `CLAUDE.md` (intentionally untracked per Phase 1 decisions).
- Every `pnpm --filter @collab/server test` run should still pass at each commit.

---

## Task 1: Database Migration — users, sessions, and documents changes

**Goal:** Add `users` and `sessions` tables; extend `documents` with `owner_id`, `title`, `title_pinned`; delete existing anonymous documents and images. Drizzle generates the SQL; the migration includes an explicit `DELETE` before the `ALTER TABLE` to handle the new `NOT NULL` FK.

**Files:**
- Modify: `apps/server/src/db/schema.ts`
- Create (generated): `apps/server/src/db/migrations/0001_<name>.sql`
- Modify (generated): `apps/server/src/db/migrations/meta/_journal.json`
- Create (generated): `apps/server/src/db/migrations/meta/0001_snapshot.json`

- [ ] **Step 1: Edit `apps/server/src/db/schema.ts` to add users, sessions, and extended documents**

Replace the contents of `apps/server/src/db/schema.ts` with:

```typescript
import { pgTable, text, timestamp, integer, boolean, index, customType } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  },
})

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  color: text('color').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable(
  'sessions',
  {
    sid: text('sid').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byUser: index('idx_sessions_user_id').on(t.userId),
    byExpiresAt: index('idx_sessions_expires_at').on(t.expiresAt),
  }),
)

export const documents = pgTable(
  'documents',
  {
    id: text('id').primaryKey(),
    ydocBinary: bytea('ydoc_binary').notNull(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('Untitled'),
    titlePinned: boolean('title_pinned').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byOwner: index('idx_documents_owner_id').on(t.ownerId),
    byUpdated: index('idx_documents_updated_at').on(t.updatedAt),
  }),
)

export const images = pgTable(
  'images',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id').references(() => documents.id, { onDelete: 'set null' }),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byDocument: index('idx_images_document_id').on(t.documentId),
  }),
)

export type UserRow = typeof users.$inferSelect
export type SessionRow = typeof sessions.$inferSelect
export type DocumentRow = typeof documents.$inferSelect
export type ImageRow = typeof images.$inferSelect
```

- [ ] **Step 2: Generate the Drizzle migration**

From `/Users/juheehong/Documents/repo/collaborate-editor/apps/server`:

Run: `pnpm db:generate`
Expected: a new file `src/db/migrations/0001_<something>.sql` appears along with updated `meta/_journal.json` and a new `meta/0001_snapshot.json`.

- [ ] **Step 3: Add a DELETE prelude to the generated migration**

Open the newly generated `0001_*.sql` and prepend before the first `CREATE` or `ALTER`:

```sql
-- Phase 2a: wipe Phase 1 anonymous data before introducing NOT NULL owner_id
DELETE FROM images;
DELETE FROM documents;
```

This ensures the subsequent `ALTER TABLE documents ADD COLUMN owner_id TEXT NOT NULL ...` does not fail for existing rows.

- [ ] **Step 4: Apply the migration**

From `apps/server`:

Run: `pnpm db:migrate`
Expected: exits 0.

Verify:

Run: `docker exec $(docker compose -f /Users/juheehong/Documents/repo/collaborate-editor/docker-compose.yml ps -q postgres) psql -U collab -d collab -c "\dt"`
Expected: lists `users`, `sessions`, `documents`, `images`, plus Drizzle's internal migrations table.

- [ ] **Step 5: Commit**

From `/Users/juheehong/Documents/repo/collaborate-editor`:

```bash
git add apps/server/src/db/schema.ts apps/server/src/db/migrations
git commit -m "feat(server): migrate schema for users, sessions, document ownership"
```

---

## Task 2: Extend shared types

**Goal:** Add the HTTP contract types described in the spec so both web and server import identical shapes.

**Files:**
- Modify: `packages/shared/src/types.ts`

- [ ] **Step 1: Append the new types to `packages/shared/src/types.ts`**

Replace the file contents with:

```typescript
export interface DocumentMeta {
  id: string
  createdAt: string
  updatedAt: string
}

export interface CreateDocumentResponse {
  id: string
}

export interface UploadImageResponse {
  id: string
  url: string
}

export interface ErrorResponse {
  error: {
    code: string
    message: string
  }
}

export interface User {
  id: string
  email: string
  displayName: string
  color: string
  createdAt: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface RegisterRequest {
  email: string
  password: string
  displayName: string
}

export interface AuthResponse {
  user: User
}

export interface UpdateProfileRequest {
  displayName?: string
  color?: string
  currentPassword?: string
  newPassword?: string
}

export interface DocumentListItem {
  id: string
  title: string
  updatedAt: string
  ownerId: string
}

export interface DocumentListResponse {
  documents: DocumentListItem[]
}

export interface UpdateDocumentRequest {
  title: string
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @collab/shared typecheck`
Expected: exits 0.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/types.ts
git commit -m "feat(shared): add auth and document list contract types"
```

---

## Task 3: Password hashing module (argon2id)

**Goal:** Provide pure `hashPassword` and `verifyPassword` helpers backed by `@node-rs/argon2`, plus a `DUMMY_HASH` constant to support timing-safe login.

**Files:**
- Modify: `apps/server/package.json`
- Create: `apps/server/src/auth/password.ts`
- Create: `apps/server/tests/password.test.ts`

- [ ] **Step 1: Install `@node-rs/argon2`**

From `/Users/juheehong/Documents/repo/collaborate-editor`:

Run: `pnpm --filter @collab/server add @node-rs/argon2@^1.8.0`
Expected: `apps/server/package.json` gains the dependency; `pnpm-lock.yaml` updates.

- [ ] **Step 2: Write the failing test `apps/server/tests/password.test.ts`**

```typescript
import { describe, it, expect } from 'vitest'
import { hashPassword, verifyPassword, DUMMY_HASH } from '../src/auth/password.js'

describe('password', () => {
  it('hash is a non-empty argon2id string', async () => {
    const hash = await hashPassword('hunter2-xyz')
    expect(hash.startsWith('$argon2id$')).toBe(true)
    expect(hash.length).toBeGreaterThan(40)
  })

  it('same plaintext yields different hashes (salt randomness)', async () => {
    const a = await hashPassword('hunter2-xyz')
    const b = await hashPassword('hunter2-xyz')
    expect(a).not.toEqual(b)
  })

  it('verify returns true for matching plaintext', async () => {
    const hash = await hashPassword('hunter2-xyz')
    expect(await verifyPassword(hash, 'hunter2-xyz')).toBe(true)
  })

  it('verify returns false for non-matching plaintext', async () => {
    const hash = await hashPassword('hunter2-xyz')
    expect(await verifyPassword(hash, 'wrong')).toBe(false)
  })

  it('DUMMY_HASH verifies to false against any plausible password', async () => {
    expect(await verifyPassword(DUMMY_HASH, 'any-password')).toBe(false)
    expect(await verifyPassword(DUMMY_HASH, '')).toBe(false)
  })
})
```

- [ ] **Step 3: Create `apps/server/src/auth/password.ts`**

```typescript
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
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @collab/server test password`
Expected: 5 passing.

- [ ] **Step 5: Typecheck**

Run: `pnpm --filter @collab/server typecheck`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add apps/server/package.json pnpm-lock.yaml apps/server/src/auth/password.ts apps/server/tests/password.test.ts
git commit -m "feat(server): argon2id password hashing with dummy hash for timing defense"
```

---

## Task 4: Sessions module

**Goal:** Session CRUD isolated in `auth/sessions.ts`: create, look up by sid (expired rows return null), revoke one, revoke all for a user.

**Files:**
- Create: `apps/server/src/auth/sessions.ts`
- Create: `apps/server/tests/sessions.test.ts`
- Modify: `apps/server/tests/helpers.ts`

- [ ] **Step 1: Extend `apps/server/tests/helpers.ts` to truncate new tables**

Replace contents with:

```typescript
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
```

- [ ] **Step 2: Write the failing test `apps/server/tests/sessions.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { createSession, findBySid, revokeSession, revokeAllForUser } from '../src/auth/sessions.js'
import { db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'

async function makeUser(id: string) {
  await db.insert(users).values({
    id,
    email: `${id}@test.example`,
    passwordHash: 'irrelevant',
    displayName: id,
    color: '#3b82f6',
  })
}

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('sessions', () => {
  it('createSession returns sid and expiresAt ~14d in the future', async () => {
    await makeUser('u1')
    const { sid, expiresAt } = await createSession('u1')
    expect(typeof sid).toBe('string')
    expect(sid.length).toBeGreaterThanOrEqual(24)
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(fourteenDaysMs - 60_000)
    expect(expiresAt.getTime() - Date.now()).toBeLessThan(fourteenDaysMs + 60_000)
  })

  it('findBySid returns the session when valid', async () => {
    await makeUser('u1')
    const { sid } = await createSession('u1')
    const found = await findBySid(sid)
    expect(found?.userId).toBe('u1')
  })

  it('findBySid returns null for unknown sid', async () => {
    expect(await findBySid('nope')).toBeNull()
  })

  it('findBySid returns null for expired session', async () => {
    await makeUser('u1')
    const { sid } = await createSession('u1', new Date(Date.now() - 1000))
    expect(await findBySid(sid)).toBeNull()
  })

  it('revokeSession deletes the row', async () => {
    await makeUser('u1')
    const { sid } = await createSession('u1')
    await revokeSession(sid)
    expect(await findBySid(sid)).toBeNull()
  })

  it('revokeAllForUser removes every session for that user', async () => {
    await makeUser('u1')
    await makeUser('u2')
    const a = await createSession('u1')
    const b = await createSession('u1')
    const c = await createSession('u2')
    await revokeAllForUser('u1')
    expect(await findBySid(a.sid)).toBeNull()
    expect(await findBySid(b.sid)).toBeNull()
    expect(await findBySid(c.sid)).not.toBeNull()
  })
})
```

- [ ] **Step 3: Create `apps/server/src/auth/sessions.ts`**

```typescript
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
```

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @collab/server test sessions`
Expected: 6 passing (plus earlier suites still pass).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/auth/sessions.ts apps/server/tests/sessions.test.ts apps/server/tests/helpers.ts
git commit -m "feat(server): sessions module with 14d TTL and revocation"
```

---

## Task 5: User service

**Goal:** CRUD for the `users` table plus a profile update helper that enforces `currentPassword` when a new password is set.

**Files:**
- Create: `apps/server/src/services/userService.ts`
- Create: `apps/server/tests/userService.test.ts`

- [ ] **Step 1: Write the failing test `apps/server/tests/userService.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import {
  createUser,
  findById,
  findByEmail,
  updateProfile,
} from '../src/services/userService.js'
import { verifyPassword } from '../src/auth/password.js'
import { truncateAll, closeDb } from './helpers.js'

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('userService', () => {
  it('createUser hashes the password and stores display name + color', async () => {
    const user = await createUser({
      email: 'alice@example.com',
      password: 'hunter2-xyz',
      displayName: 'Alice',
    })
    expect(user.email).toBe('alice@example.com')
    expect(user.displayName).toBe('Alice')
    expect(user.color).toMatch(/^#[0-9a-f]{6}$/i)
    const stored = await findById(user.id)
    expect(stored?.passwordHash.startsWith('$argon2id$')).toBe(true)
  })

  it('findByEmail returns null for unknown email', async () => {
    expect(await findByEmail('missing@example.com')).toBeNull()
  })

  it('updateProfile changes display name and color without currentPassword', async () => {
    const user = await createUser({
      email: 'a@x.com',
      password: 'pass1234',
      displayName: 'A',
    })
    await updateProfile(user.id, { displayName: 'A2', color: '#ef4444' })
    const updated = await findById(user.id)
    expect(updated?.displayName).toBe('A2')
    expect(updated?.color).toBe('#ef4444')
  })

  it('updateProfile with newPassword requires correct currentPassword', async () => {
    const user = await createUser({
      email: 'a@x.com',
      password: 'pass1234',
      displayName: 'A',
    })
    await expect(
      updateProfile(user.id, { currentPassword: 'wrong', newPassword: 'newpass1' }),
    ).rejects.toThrow(/WRONG_PASSWORD/)
  })

  it('updateProfile replaces password hash when currentPassword is correct', async () => {
    const user = await createUser({
      email: 'a@x.com',
      password: 'pass1234',
      displayName: 'A',
    })
    await updateProfile(user.id, { currentPassword: 'pass1234', newPassword: 'newpass1' })
    const updated = await findById(user.id)
    expect(await verifyPassword(updated!.passwordHash, 'newpass1')).toBe(true)
    expect(await verifyPassword(updated!.passwordHash, 'pass1234')).toBe(false)
  })
})
```

- [ ] **Step 2: Create `apps/server/src/services/userService.ts`**

```typescript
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
```

- [ ] **Step 3: Create the shared server-side color helper**

Create `apps/server/src/shared/color.ts` (copy of the frontend helper so the server can auto-generate colors without importing React code):

```typescript
const PALETTE = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#ec4899', '#10b981', '#f59e0b',
]

export function colorForName(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return PALETTE[hash % PALETTE.length]!
}
```

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @collab/server test userService`
Expected: 5 passing.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/services/userService.ts apps/server/src/shared/color.ts apps/server/tests/userService.test.ts
git commit -m "feat(server): userService with profile update and password change"
```

---

## Task 6: requireAuth middleware

**Goal:** A `preHandler` that reads `req.cookies.sid`, validates the session, loads the user, and attaches `req.user`. On failure it responds with 401 and stops the chain.

**Files:**
- Create: `apps/server/src/auth/middleware.ts`
- Modify: `apps/server/package.json`

- [ ] **Step 1: Install `@fastify/cookie`**

From `/Users/juheehong/Documents/repo/collaborate-editor`:

Run: `pnpm --filter @collab/server add @fastify/cookie@^11.0.1`

- [ ] **Step 2: Create `apps/server/src/auth/middleware.ts`**

```typescript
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
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @collab/server typecheck`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add apps/server/package.json pnpm-lock.yaml apps/server/src/auth/middleware.ts
git commit -m "feat(server): requireAuth preHandler populates req.user from sid cookie"
```

---

## Task 7: Fastify logger redaction

**Goal:** Configure Fastify's pino logger to redact sensitive fields before serialization, and cover the guarantee with an integration test.

**Files:**
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/tests/logRedaction.test.ts`

- [ ] **Step 1: Update `apps/server/src/app.ts` logger configuration**

Find the `Fastify({ logger: true })` call in `buildApp()` and replace with:

```typescript
const app = Fastify({
  logger: {
    redact: {
      paths: [
        'req.body.password',
        'req.body.newPassword',
        'req.body.currentPassword',
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
      ],
      censor: '[Redacted]',
      remove: false,
    },
  },
})
```

Leave the rest of `buildApp()` unchanged.

- [ ] **Step 2: Write failing test `apps/server/tests/logRedaction.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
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
          paths: ['req.body.password', 'req.body.newPassword', 'req.body.currentPassword'],
          censor: '[Redacted]',
        },
      },
    })
    app.post('/echo', async (req) => ({ ok: true, got: (req.body as any).email }))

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
```

- [ ] **Step 3: Run the test**

Run: `pnpm --filter @collab/server test logRedaction`
Expected: 1 passing.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/app.ts apps/server/tests/logRedaction.test.ts
git commit -m "feat(server): redact passwords and cookies from structured logs"
```

---

## Task 8: POST /api/auth/register

**Goal:** Register endpoint with validation, email uniqueness, argon2id hashing, immediate session + cookie, and a JSON user response. No `preHandler` — this is a public route.

**Files:**
- Create: `apps/server/src/services/authService.ts`
- Create: `apps/server/src/routes/auth.ts`
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/tests/authRegister.test.ts`

- [ ] **Step 1: Write failing test `apps/server/tests/authRegister.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'
import { db } from '../src/db/client.js'
import { sessions, users } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'

let app: FastifyInstance

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('POST /api/auth/register', () => {
  it('returns 201 with user, sets sid cookie, creates user and session rows', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'pass1234', displayName: 'Alice' },
    })
    expect(res.statusCode).toBe(201)
    const body = res.json() as { user: { id: string; email: string; displayName: string; color: string } }
    expect(body.user.email).toBe('alice@example.com')
    expect(body.user.displayName).toBe('Alice')
    expect(body.user.color).toMatch(/^#[0-9a-f]{6}$/i)

    const cookie = res.headers['set-cookie']
    expect(String(cookie)).toContain('sid=')
    expect(String(cookie)).toContain('HttpOnly')
    expect(String(cookie)).toContain('SameSite=Lax')

    const [u] = await db.select().from(users).where(eq(users.email, 'alice@example.com'))
    expect(u?.passwordHash.startsWith('$argon2id$')).toBe(true)

    const ss = await db.select().from(sessions).where(eq(sessions.userId, u!.id))
    expect(ss.length).toBe(1)
  })

  it('409 EMAIL_TAKEN when email already registered', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'pass1234', displayName: 'Alice' },
    })
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'alice@example.com', password: 'pass9999', displayName: 'Alice2' },
    })
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('EMAIL_TAKEN')
  })

  it('400 INVALID_EMAIL for missing @', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'no-at-sign', password: 'pass1234', displayName: 'A' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_EMAIL')
  })

  it('400 WEAK_PASSWORD for 7-char password', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'b@x.com', password: 'short1', displayName: 'A' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('WEAK_PASSWORD')
  })

  it('400 INVALID_NAME for 0-length displayName', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'b@x.com', password: 'pass1234', displayName: '' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_NAME')
  })
})
```

- [ ] **Step 2: Create `apps/server/src/services/authService.ts`**

```typescript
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
```

- [ ] **Step 3: Create `apps/server/src/routes/auth.ts`**

```typescript
import type { FastifyInstance, FastifyReply } from 'fastify'
import { HttpError, login, logout, register } from '../services/authService.js'
import { findById } from '../services/userService.js'
import { requireAuth } from '../auth/middleware.js'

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

export async function registerAuthRoutes(app: FastifyInstance) {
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

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (req, reply) => {
    const sid = req.cookies?.sid
    if (sid) await logout(sid)
    reply.clearCookie('sid', { path: '/' })
    return reply.code(204).send()
  })

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req, reply) => {
    const u = await findById(req.user.id)
    if (!u) {
      return reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: '로그인이 필요합니다' } })
    }
    return reply.send({ user: publicUser(u) })
  })
}
```

- [ ] **Step 4: Register `@fastify/cookie` and the auth routes in `buildApp`**

Open `apps/server/src/app.ts` and add both imports and the registrations. Replace the file with:

```typescript
import Fastify from 'fastify'
import cors from '@fastify/cors'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { registerAuthRoutes } from './routes/auth.js'
import { MinioStorage } from './storage/MinioStorage.js'
import { DocumentManager } from './ws/DocumentManager.js'
import { registerYjsHandler } from './ws/yjsHandler.js'
import { installErrorHandler } from './errors.js'

declare module 'fastify' {
  interface FastifyInstance {
    documentManager: DocumentManager
  }
}

export async function buildApp() {
  const app = Fastify({
    logger: {
      redact: {
        paths: [
          'req.body.password',
          'req.body.newPassword',
          'req.body.currentPassword',
          'req.headers.cookie',
          'req.headers.authorization',
          'res.headers["set-cookie"]',
        ],
        censor: '[Redacted]',
        remove: false,
      },
    },
  })
  await app.register(cookie)
  await app.register(cors, { origin: true, credentials: true })
  await app.register(websocket)
  installErrorHandler(app)

  const storage = new MinioStorage()
  await storage.ensureBucket()

  const documentManager = new DocumentManager()
  app.decorate('documentManager', documentManager)

  app.get('/healthz', async () => ({ ok: true }))
  await registerAuthRoutes(app)
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)
  await registerYjsHandler(app, documentManager)

  return app
}
```

Note: `cors` now passes `credentials: true` so the browser sends cookies.

- [ ] **Step 5: Run the register tests**

Run: `pnpm --filter @collab/server test authRegister`
Expected: 5 passing.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/services/authService.ts apps/server/src/routes/auth.ts apps/server/src/app.ts apps/server/tests/authRegister.test.ts
git commit -m "feat(server): POST /api/auth/register with validation and session cookie"
```

---

## Task 9: POST /api/auth/login with timing defense

**Goal:** Login endpoint returning 401 on missing user or wrong password, and a test that proves `verifyPassword` runs even on the user-not-found path (implementation-level spy, not wall-clock timing).

**Files:**
- Create: `apps/server/tests/authLogin.test.ts`

- [ ] **Step 1: Write failing test `apps/server/tests/authLogin.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'
import * as password from '../src/auth/password.js'

let app: FastifyInstance

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('POST /api/auth/login', () => {
  it('returns 200 and sets sid cookie with correct credentials', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'a@x.com', password: 'pass1234', displayName: 'A' },
    })

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@x.com', password: 'pass1234' },
    })
    expect(res.statusCode).toBe(200)
    expect(String(res.headers['set-cookie'])).toContain('sid=')
  })

  it('returns 401 INVALID_CREDENTIALS for wrong password', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'a@x.com', password: 'pass1234', displayName: 'A' },
    })
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@x.com', password: 'wrong' },
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('INVALID_CREDENTIALS')
  })

  it('returns 401 INVALID_CREDENTIALS for unknown email', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'missing@example.com', password: 'pass1234' },
    })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('INVALID_CREDENTIALS')
  })

  it('calls verifyPassword even when user does not exist (timing defense)', async () => {
    const spy = vi.spyOn(password, 'verifyPassword')
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'noone@example.com', password: 'pass1234' },
    })
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})
```

- [ ] **Step 2: Run the test**

Run: `pnpm --filter @collab/server test authLogin`
Expected: 4 passing.

Note: the spy asserts the implementation path — if a future refactor short-circuits on missing user, this test flags it.

- [ ] **Step 3: Commit**

```bash
git add apps/server/tests/authLogin.test.ts
git commit -m "test(server): login success, error paths, timing-defense spy"
```

---

## Task 10: Logout and /api/auth/me

**Goal:** Integration tests for `POST /api/auth/logout` and `GET /api/auth/me`, covering cookie propagation, session invalidation, and 401 paths.

**Files:**
- Create: `apps/server/tests/authSession.test.ts`

- [ ] **Step 1: Write failing test `apps/server/tests/authSession.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'

let app: FastifyInstance

function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

async function registerAndGetCookie(
  app: FastifyInstance,
  email = 'a@x.com',
  password = 'pass1234',
  displayName = 'A',
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, password, displayName },
  })
  return `sid=${extractSid(res.headers['set-cookie'])}`
}

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('GET /api/auth/me', () => {
  it('returns current user when logged in', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    expect(res.json().user.email).toBe('a@x.com')
  })

  it('returns 401 without cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/me' })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('UNAUTHORIZED')
  })

  it('returns 401 for unknown sid', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: 'sid=does-not-exist' },
    })
    expect(res.statusCode).toBe(401)
  })
})

describe('POST /api/auth/logout', () => {
  it('revokes the session and clears the cookie', async () => {
    const cookie = await registerAndGetCookie(app)
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    })
    expect(logoutRes.statusCode).toBe(204)
    const clearHeader = String(logoutRes.headers['set-cookie'])
    expect(clearHeader).toContain('sid=')
    expect(clearHeader.toLowerCase()).toContain('expires=')

    // Same cookie is now invalid
    const meRes = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })
    expect(meRes.statusCode).toBe(401)
  })

  it('returns 401 when called without cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout' })
    expect(res.statusCode).toBe(401)
  })
})
```

- [ ] **Step 2: Run the tests**

Run: `pnpm --filter @collab/server test authSession`
Expected: 5 passing.

- [ ] **Step 3: Commit**

```bash
git add apps/server/tests/authSession.test.ts
git commit -m "test(server): logout and /api/auth/me session semantics"
```

---

## Task 11: PATCH /api/users/me

**Goal:** Profile update route with validation for color and name, and enforcement of `currentPassword` when `newPassword` is present.

**Files:**
- Create: `apps/server/src/routes/users.ts`
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/tests/userRoutes.test.ts`

- [ ] **Step 1: Create `apps/server/src/routes/users.ts`**

```typescript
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
```

- [ ] **Step 2: Register the route in `apps/server/src/app.ts`**

Add the import near the other route imports:

```typescript
import { registerUserRoutes } from './routes/users.js'
```

Inside `buildApp()`, after `registerAuthRoutes(app)`, add:

```typescript
  await registerUserRoutes(app)
```

- [ ] **Step 3: Write failing test `apps/server/tests/userRoutes.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'

let app: FastifyInstance

function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

async function registerAndGetCookie(app: FastifyInstance) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@x.com', password: 'pass1234', displayName: 'A' },
  })
  return `sid=${extractSid(res.headers['set-cookie'])}`
}

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('PATCH /api/users/me', () => {
  it('updates display name and color', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { displayName: 'Alice', color: '#ef4444' },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.user.displayName).toBe('Alice')
    expect(body.user.color).toBe('#ef4444')
  })

  it('400 INVALID_COLOR for non-hex color', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { color: 'red' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_COLOR')
  })

  it('400 INVALID_NAME for empty display name', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { displayName: '   ' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_NAME')
  })

  it('400 WEAK_PASSWORD when newPassword too short', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { currentPassword: 'pass1234', newPassword: 'short' },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('WEAK_PASSWORD')
  })

  it('403 WRONG_PASSWORD when currentPassword is wrong', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { currentPassword: 'nope1234', newPassword: 'newpass1' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('WRONG_PASSWORD')
  })

  it('changes password when currentPassword is correct', async () => {
    const cookie = await registerAndGetCookie(app)
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { cookie },
      payload: { currentPassword: 'pass1234', newPassword: 'newpass1' },
    })
    expect(res.statusCode).toBe(200)

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@x.com', password: 'newpass1' },
    })
    expect(loginRes.statusCode).toBe(200)
  })

  it('401 without cookie', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      payload: { displayName: 'X' },
    })
    expect(res.statusCode).toBe(401)
  })
})
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @collab/server test userRoutes`
Expected: 7 passing.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/routes/users.ts apps/server/src/app.ts apps/server/tests/userRoutes.test.ts
git commit -m "feat(server): PATCH /api/users/me for profile and password change"
```

---

## Task 12: Extend documentService with owner_id, listing, rename, delete

**Goal:** `createDocument` now takes `ownerId`. New helpers `listByOwner`, `renameDocument` (owner-checked, flips `title_pinned`), `deleteDocument` (owner-checked, atomic SQL).

**Files:**
- Modify: `apps/server/src/services/documentService.ts`

- [ ] **Step 1: Replace `apps/server/src/services/documentService.ts`**

```typescript
import { and, desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import * as Y from 'yjs'
import { db } from '../db/client.js'
import { documents, type DocumentRow } from '../db/schema.js'

export async function createDocument(ownerId: string): Promise<{ id: string }> {
  const id = nanoid()
  const doc = new Y.Doc()
  const binary = Buffer.from(Y.encodeStateAsUpdate(doc))
  await db.insert(documents).values({ id, ydocBinary: binary, ownerId })
  return { id }
}

export async function loadDocumentBinary(id: string): Promise<Buffer | null> {
  const [row] = await db.select().from(documents).where(eq(documents.id, id))
  return row?.ydocBinary ?? null
}

export async function saveDocumentBinary(id: string, binary: Buffer): Promise<void> {
  await db
    .update(documents)
    .set({ ydocBinary: binary, updatedAt: new Date() })
    .where(eq(documents.id, id))
}

export async function listByOwner(ownerId: string): Promise<DocumentRow[]> {
  return db
    .select()
    .from(documents)
    .where(eq(documents.ownerId, ownerId))
    .orderBy(desc(documents.updatedAt))
    .limit(100)
}

export async function getDocumentMeta(id: string): Promise<DocumentRow | null> {
  const [row] = await db.select().from(documents).where(eq(documents.id, id))
  return row ?? null
}

export async function renameDocument(
  id: string,
  ownerId: string,
  title: string,
): Promise<DocumentRow | 'NOT_FOUND' | 'FORBIDDEN'> {
  const [existing] = await db.select().from(documents).where(eq(documents.id, id))
  if (!existing) return 'NOT_FOUND'
  if (existing.ownerId !== ownerId) return 'FORBIDDEN'
  const [updated] = await db
    .update(documents)
    .set({ title, titlePinned: true, updatedAt: new Date() })
    .where(eq(documents.id, id))
    .returning()
  return updated!
}

export async function deleteDocument(
  id: string,
  ownerId: string,
): Promise<'OK' | 'NOT_FOUND' | 'FORBIDDEN'> {
  const [existing] = await db.select().from(documents).where(eq(documents.id, id))
  if (!existing) return 'NOT_FOUND'
  if (existing.ownerId !== ownerId) return 'FORBIDDEN'
  await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.ownerId, ownerId)))
  return 'OK'
}

export async function updateTitleIfUnpinned(
  id: string,
  titleCandidate: string,
): Promise<void> {
  await db
    .update(documents)
    .set({ title: titleCandidate, updatedAt: new Date() })
    .where(and(eq(documents.id, id), eq(documents.titlePinned, false)))
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @collab/server typecheck`
Expected: clean (existing callers will be fixed in Task 13/14 — typecheck will fail until then; proceed anyway — the next task fixes callers).

If typecheck fails only on call-site mismatches for `createDocument`, that is expected and will be resolved by Task 13.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/services/documentService.ts
git commit -m "feat(server): documentService ownership, listing, rename, delete helpers"
```

---

## Task 13: Protect document routes and add list/rename/delete endpoints

**Goal:** `GET /api/documents`, `POST /api/documents`, `PATCH /api/documents/:id`, `DELETE /api/documents/:id`, all guarded by `requireAuth`. `registerImageRoutes` also gains the same guard.

**Files:**
- Modify: `apps/server/src/routes/documents.ts`
- Modify: `apps/server/src/routes/images.ts`
- Create: `apps/server/tests/documentRoutes.test.ts`

- [ ] **Step 1: Replace `apps/server/src/routes/documents.ts`**

```typescript
import type { FastifyInstance } from 'fastify'
import { requireAuth } from '../auth/middleware.js'
import {
  createDocument,
  deleteDocument,
  getDocumentMeta,
  listByOwner,
  renameDocument,
} from '../services/documentService.js'

export async function registerDocumentRoutes(app: FastifyInstance) {
  app.get('/api/documents', { preHandler: requireAuth }, async (req, reply) => {
    const rows = await listByOwner(req.user.id)
    return reply.send({
      documents: rows.map((r) => ({
        id: r.id,
        title: r.title,
        updatedAt: r.updatedAt.toISOString(),
        ownerId: r.ownerId,
      })),
    })
  })

  app.post('/api/documents', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = await createDocument(req.user.id)
    return reply.code(201).send({ id })
  })

  app.patch<{
    Params: { id: string }
    Body: { title?: string }
  }>(
    '/api/documents/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const title = req.body?.title
      if (typeof title !== 'string' || title.length > 200) {
        return reply
          .code(400)
          .send({ error: { code: 'TITLE_TOO_LONG', message: '제목은 200자 이하여야 합니다' } })
      }
      const normalized = title.trim().length === 0 ? 'Untitled' : title
      const result = await renameDocument(req.params.id, req.user.id, normalized)
      if (result === 'NOT_FOUND') {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '문서를 찾을 수 없습니다' } })
      }
      if (result === 'FORBIDDEN') {
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: '이 작업을 수행할 권한이 없습니다' } })
      }
      return reply.send({ id: result.id, title: result.title, titlePinned: result.titlePinned })
    },
  )

  app.delete<{ Params: { id: string } }>(
    '/api/documents/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const result = await deleteDocument(req.params.id, req.user.id)
      if (result === 'NOT_FOUND') {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '문서를 찾을 수 없습니다' } })
      }
      if (result === 'FORBIDDEN') {
        return reply
          .code(403)
          .send({ error: { code: 'FORBIDDEN', message: '이 작업을 수행할 권한이 없습니다' } })
      }
      return reply.code(204).send()
    },
  )

  // Existence probe used by the frontend (optional preflight)
  app.get<{ Params: { id: string } }>(
    '/api/documents/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const meta = await getDocumentMeta(req.params.id)
      if (!meta) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '문서를 찾을 수 없습니다' } })
      }
      return reply.send({
        id: meta.id,
        title: meta.title,
        updatedAt: meta.updatedAt.toISOString(),
        ownerId: meta.ownerId,
      })
    },
  )
}
```

- [ ] **Step 2: Add `requireAuth` to `apps/server/src/routes/images.ts`**

Find `app.post('/api/images', ...)` and change the second argument to include `preHandler`. Same for the GET handler. The file should look like this (replace full contents):

```typescript
import type { FastifyInstance } from 'fastify'
import multipart from '@fastify/multipart'
import { eq } from 'drizzle-orm'
import { config } from '../config.js'
import { uploadImage } from '../services/imageService.js'
import type { ObjectStorage } from '../storage/ObjectStorage.js'
import { requireAuth } from '../auth/middleware.js'
import { db } from '../db/client.js'
import { images } from '../db/schema.js'

export async function registerImageRoutes(app: FastifyInstance, storage: ObjectStorage) {
  await app.register(multipart, { limits: { fileSize: config.maxImageBytes } })

  app.post('/api/images', { preHandler: requireAuth }, async (req, reply) => {
    const part = await req.file()
    if (!part) {
      return reply.code(400).send({ error: { code: 'NO_FILE', message: 'file field missing' } })
    }
    if (!part.mimetype.startsWith('image/')) {
      return reply.code(400).send({
        error: { code: 'INVALID_MIME_TYPE', message: `expected image/*, got ${part.mimetype}` },
      })
    }

    let buffer: Buffer
    try {
      buffer = await part.toBuffer()
    } catch (err: any) {
      if (err?.code === 'FST_FILES_LIMIT' || err?.code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(413).send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'image exceeds 10MB' } })
      }
      throw err
    }

    const documentId = (part.fields?.documentId as any)?.value as string | undefined
    const { id, url } = await uploadImage(storage, {
      buffer,
      mimeType: part.mimetype,
      documentId: documentId ?? null,
    })
    return reply.code(201).send({ id, url })
  })

  app.get<{ Params: { id: string } }>(
    '/api/images/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const { id } = req.params
      const [row] = await db.select().from(images).where(eq(images.id, id))
      if (!row) {
        return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'image not found' } })
      }
      const { body, mimeType } = await storage.getStream(row.storageKey)
      reply.header('content-type', mimeType)
      return reply.send(body)
    },
  )
}
```

- [ ] **Step 3: Write failing test `apps/server/tests/documentRoutes.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'
import { truncateAll, closeDb } from './helpers.js'

let app: FastifyInstance

function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

async function registerUser(app: FastifyInstance, email: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, password: 'pass1234', displayName: email.split('@')[0] },
  })
  return `sid=${extractSid(res.headers['set-cookie'])}`
}

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('document routes are protected', () => {
  it('401 without cookie on POST /api/documents', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/documents' })
    expect(res.statusCode).toBe(401)
  })
  it('401 without cookie on GET /api/documents', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/documents' })
    expect(res.statusCode).toBe(401)
  })
})

describe('GET /api/documents returns only owner documents', () => {
  it('filters by owner', async () => {
    const alice = await registerUser(app, 'alice@x.com')
    const bob = await registerUser(app, 'bob@x.com')
    await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: alice } })
    await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: bob } })
    await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: bob } })

    const aliceRes = await app.inject({ method: 'GET', url: '/api/documents', headers: { cookie: alice } })
    expect(aliceRes.json().documents.length).toBe(1)

    const bobRes = await app.inject({ method: 'GET', url: '/api/documents', headers: { cookie: bob } })
    expect(bobRes.json().documents.length).toBe(2)
  })
})

describe('PATCH /api/documents/:id requires ownership', () => {
  it('owner can rename; title_pinned becomes true', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${id}`,
      headers: { cookie },
      payload: { title: 'My Doc' },
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.title).toBe('My Doc')
    expect(body.titlePinned).toBe(true)
  })

  it('non-owner receives 403', async () => {
    const alice = await registerUser(app, 'alice@x.com')
    const bob = await registerUser(app, 'bob@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: alice } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${id}`,
      headers: { cookie: bob },
      payload: { title: 'Hijacked' },
    })
    expect(res.statusCode).toBe(403)
  })

  it('400 TITLE_TOO_LONG when title exceeds 200 chars', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/documents/${id}`,
      headers: { cookie },
      payload: { title: 'x'.repeat(201) },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('TITLE_TOO_LONG')
  })
})

describe('DELETE /api/documents/:id requires ownership', () => {
  it('owner can delete', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/documents/${id}`,
      headers: { cookie },
    })
    expect(res.statusCode).toBe(204)
    const list = await app.inject({ method: 'GET', url: '/api/documents', headers: { cookie } })
    expect(list.json().documents.length).toBe(0)
  })

  it('non-owner receives 403', async () => {
    const alice = await registerUser(app, 'alice@x.com')
    const bob = await registerUser(app, 'bob@x.com')
    const create = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie: alice } })
    const { id } = create.json() as { id: string }
    const res = await app.inject({
      method: 'DELETE',
      url: `/api/documents/${id}`,
      headers: { cookie: bob },
    })
    expect(res.statusCode).toBe(403)
  })

  it('404 when id does not exist', async () => {
    const cookie = await registerUser(app, 'a@x.com')
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/documents/does-not-exist',
      headers: { cookie },
    })
    expect(res.statusCode).toBe(404)
  })
})
```

- [ ] **Step 4: Run the new tests**

Run: `pnpm --filter @collab/server test documentRoutes`
Expected: 9 passing.

Note: existing `documents.test.ts` and `images.test.ts` from Phase 1 will now fail because they don't send cookies. That is expected — Task 16 fixes them.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/routes/documents.ts apps/server/src/routes/images.ts apps/server/tests/documentRoutes.test.ts
git commit -m "feat(server): protected document routes with list/rename/delete"
```

---

## Task 14: Title auto-extraction in DocumentManager

**Goal:** After autosaving the Y.Doc binary, extract the first paragraph of the document as a candidate title, truncate to 200 chars, and update the row only if `title_pinned` is false.

**Files:**
- Modify: `apps/server/src/ws/DocumentManager.ts`
- Create: `apps/server/tests/documentTitle.test.ts`

- [ ] **Step 1: Replace `apps/server/src/ws/DocumentManager.ts`**

```typescript
import * as Y from 'yjs'
import {
  loadDocumentBinary,
  saveDocumentBinary,
  updateTitleIfUnpinned,
} from '../services/documentService.js'
import { config } from '../config.js'

interface Entry {
  doc: Y.Doc
  subscribers: number
  releaseTimer: NodeJS.Timeout | null
  saveTimer: NodeJS.Timeout | null
  dirty: boolean
}

function extractTitleFromYDoc(doc: Y.Doc): string {
  // TipTap with Collaboration writes a ProseMirror XmlFragment under 'default'.
  // We inspect children and concatenate text until we have the first non-empty line.
  const fragment = doc.getXmlFragment('default')
  for (let i = 0; i < fragment.length; i++) {
    const el = fragment.get(i)
    if (!el) continue
    const text = (el as any).toString?.() ?? ''
    const plain = text.replace(/<[^>]+>/g, '').trim()
    if (plain.length > 0) {
      return plain.slice(0, 200)
    }
  }
  return 'Untitled'
}

export class DocumentManager {
  private entries = new Map<string, Entry>()
  private loading = new Map<string, Promise<Entry | null>>()

  async acquire(docId: string): Promise<Y.Doc | null> {
    let entry = this.entries.get(docId)
    if (!entry) {
      let loadPromise = this.loading.get(docId)
      if (!loadPromise) {
        loadPromise = this.loadEntry(docId)
        this.loading.set(docId, loadPromise)
        loadPromise.finally(() => {
          this.loading.delete(docId)
        })
      }
      const loaded = await loadPromise
      if (!loaded) return null
      entry = loaded
    }
    if (entry.releaseTimer) {
      clearTimeout(entry.releaseTimer)
      entry.releaseTimer = null
    }
    entry.subscribers += 1
    return entry.doc
  }

  private async loadEntry(docId: string): Promise<Entry | null> {
    const binary = await loadDocumentBinary(docId)
    if (!binary) return null
    const existing = this.entries.get(docId)
    if (existing) return existing
    const doc = new Y.Doc()
    Y.applyUpdate(doc, binary)
    const entry: Entry = {
      doc,
      subscribers: 0,
      releaseTimer: null,
      saveTimer: null,
      dirty: false,
    }
    this.entries.set(docId, entry)
    this.attachAutoSave(docId, entry)
    return entry
  }

  release(docId: string): void {
    const entry = this.entries.get(docId)
    if (!entry) return
    entry.subscribers = Math.max(0, entry.subscribers - 1)
    if (entry.subscribers === 0 && !entry.releaseTimer) {
      entry.releaseTimer = setTimeout(() => {
        void this.flushIfDirty(docId, entry)
        this.entries.delete(docId)
      }, config.docReleaseGraceMs)
    }
  }

  private attachAutoSave(docId: string, entry: Entry) {
    entry.doc.on('update', () => {
      entry.dirty = true
      if (entry.saveTimer) clearTimeout(entry.saveTimer)
      entry.saveTimer = setTimeout(() => {
        void this.flushIfDirty(docId, entry)
      }, config.debounceSaveMs)
    })
  }

  async flushIfDirty(docId: string, entry: Entry): Promise<void> {
    if (!entry.dirty) return
    entry.dirty = false
    if (entry.saveTimer) {
      clearTimeout(entry.saveTimer)
      entry.saveTimer = null
    }
    const binary = Buffer.from(Y.encodeStateAsUpdate(entry.doc))
    try {
      await saveDocumentBinary(docId, binary)
      const title = extractTitleFromYDoc(entry.doc)
      await updateTitleIfUnpinned(docId, title)
    } catch (err) {
      entry.dirty = true
      throw err
    }
  }

  async flushAll(): Promise<void> {
    for (const [docId, entry] of this.entries) {
      try {
        await this.flushIfDirty(docId, entry)
      } catch {
        // best-effort on shutdown
      }
    }
  }

  _internalGet(docId: string) {
    return this.entries.get(docId)
  }
}
```

- [ ] **Step 2: Write failing test `apps/server/tests/documentTitle.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import * as Y from 'yjs'
import { DocumentManager } from '../src/ws/DocumentManager.js'
import { createDocument, getDocumentMeta } from '../src/services/documentService.js'
import { db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'

async function makeOwner() {
  await db.insert(users).values({
    id: 'owner1',
    email: 'owner@test.example',
    passwordHash: 'irrelevant',
    displayName: 'Owner',
    color: '#3b82f6',
  })
  return 'owner1'
}

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('document title flow', () => {
  it('initial title is Untitled', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const meta = await getDocumentMeta(id)
    expect(meta?.title).toBe('Untitled')
    expect(meta?.titlePinned).toBe(false)
  })

  it('autosave debounce updates title from first paragraph when unpinned', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const doc = (await mgr.acquire(id))!
    const fragment = doc.getXmlFragment('default')
    const paragraph = new Y.XmlElement('paragraph')
    paragraph.push([new Y.XmlText('Hello World')])
    fragment.push([paragraph])

    await new Promise((r) => setTimeout(r, 2500))

    const meta = await getDocumentMeta(id)
    expect(meta?.title).toBe('Hello World')
    expect(meta?.titlePinned).toBe(false)
  })
})
```

- [ ] **Step 3: Run the tests**

Run: `pnpm --filter @collab/server test documentTitle`
Expected: 2 passing.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/ws/DocumentManager.ts apps/server/tests/documentTitle.test.ts
git commit -m "feat(server): auto-extract document title from Y.Doc unless pinned"
```

---

## Task 15: Cookie-based authentication for the Y.js WebSocket

**Goal:** `yjsHandler` rejects unauthenticated WebSocket connections with close code 1008. Ownership is intentionally NOT checked — any authenticated user can join.

**Files:**
- Modify: `apps/server/src/ws/yjsHandler.ts`
- Modify: `apps/server/tests/yjs-roundtrip.test.ts`

- [ ] **Step 1: Update `apps/server/src/ws/yjsHandler.ts`**

Find the route registration and add a `preHandler`. Replace the entire `registerYjsHandler` export with:

```typescript
export async function registerYjsHandler(app: FastifyInstance, mgr: DocumentManager) {
  app.get<{ Params: { docId: string } }>(
    '/yjs/:docId',
    { websocket: true, preHandler: requireAuth },
    async (socket, req) => {
      const { docId } = req.params
      const room = await getRoom(mgr, docId)
      if (!room) {
        socket.close(1008, 'document not found')
        return
      }

      room.sockets.set(socket, new Set())

      // Send initial sync step 1
      {
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE_SYNC)
        syncProtocol.writeSyncStep1(encoder, room.doc)
        safeSend(socket, encoding.toUint8Array(encoder))
      }

      // Send current awareness state
      const states = room.awareness.getStates()
      if (states.size > 0) {
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(states.keys())),
        )
        safeSend(socket, encoding.toUint8Array(encoder))
      }

      socket.on('message', (data: Buffer) => {
        try {
          const decoder = decoding.createDecoder(new Uint8Array(data))
          const messageType = decoding.readVarUint(decoder)
          if (messageType === MESSAGE_SYNC) {
            const encoder = encoding.createEncoder()
            encoding.writeVarUint(encoder, MESSAGE_SYNC)
            syncProtocol.readSyncMessage(decoder, encoder, room.doc, socket)
            if (encoding.length(encoder) > 1) safeSend(socket, encoding.toUint8Array(encoder))
          } else if (messageType === MESSAGE_AWARENESS) {
            awarenessProtocol.applyAwarenessUpdate(
              room.awareness,
              decoding.readVarUint8Array(decoder),
              socket,
            )
          }
        } catch (err) {
          app.log.warn({ err }, 'ws message error')
          socket.close(1011, 'protocol error')
        }
      })

      socket.on('close', () => {
        const controlledIds = room.sockets.get(socket)
        room.sockets.delete(socket)
        if (controlledIds && controlledIds.size > 0) {
          awarenessProtocol.removeAwarenessStates(room.awareness, Array.from(controlledIds), null)
        }
        if (room.sockets.size === 0) {
          rooms.delete(docId)
          mgr.release(docId)
        }
      })
    },
  )
}
```

At the top of the file, add the `requireAuth` import alongside the existing imports:

```typescript
import { requireAuth } from '../auth/middleware.js'
```

- [ ] **Step 2: Update `apps/server/tests/yjs-roundtrip.test.ts` to log in and carry the cookie**

Replace contents with:

```typescript
import { describe, it, expect, beforeEach, afterAll, beforeAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { WebSocket } from 'ws'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { documents } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'
import { nanoid } from 'nanoid'

;(globalThis as any).WebSocket = WebSocket

let app: FastifyInstance
let baseUrl: string
let cookie: string

function extractSid(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] ?? '' : (setCookie ?? '')
  const match = header.match(/sid=([^;]+)/)
  return match?.[1] ?? ''
}

beforeAll(async () => {
  app = await buildApp()
  const addr = await app.listen({ port: 0, host: '127.0.0.1' })
  baseUrl = addr.replace('http', 'ws')
})
beforeEach(async () => {
  await truncateAll()
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@x.com', password: 'pass1234', displayName: 'Alice' },
  })
  cookie = `sid=${extractSid(res.headers['set-cookie'])}`
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

function connect(docId: string, doc: Y.Doc, providedCookie = cookie) {
  return new WebsocketProvider(baseUrl + '/yjs', docId, doc, {
    connect: true,
    WebSocketPolyfill: WebSocket as any,
    params: {},
    // y-websocket forwards cookies because we use ws' handshake.
    // The underlying `ws` client supports a `headers` option via the options arg
    // forwarded from the second-to-last constructor parameter.
  } as any)
}

async function createDocumentForCurrentUser(): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/documents',
    headers: { cookie },
  })
  return (res.json() as { id: string }).id
}

async function waitFor(condition: () => boolean, timeoutMs = 5000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}

describe('Y.js round-trip over WebSocket (authenticated)', () => {
  it('propagates edits from A to B when both are logged in', async () => {
    const id = await createDocumentForCurrentUser()

    const docA = new Y.Doc()
    const docB = new Y.Doc()
    const provA = new WebsocketProvider(baseUrl + '/yjs', id, docA, {
      connect: true,
      WebSocketPolyfill: class extends WebSocket {
        constructor(url: string, protocols?: any) {
          super(url, protocols, { headers: { cookie } } as any)
        }
      } as any,
    } as any)
    const provB = new WebsocketProvider(baseUrl + '/yjs', id, docB, {
      connect: true,
      WebSocketPolyfill: class extends WebSocket {
        constructor(url: string, protocols?: any) {
          super(url, protocols, { headers: { cookie } } as any)
        }
      } as any,
    } as any)

    await waitFor(() => provA.wsconnected && provB.wsconnected)
    docA.getText('content').insert(0, 'Hello')
    await waitFor(() => docB.getText('content').toString() === 'Hello')

    provA.destroy()
    provB.destroy()
  })

  it('rejects WS connection without a session cookie', async () => {
    const id = await createDocumentForCurrentUser()
    const doc = new Y.Doc()
    let closeCode: number | null = null

    const prov = new WebsocketProvider(baseUrl + '/yjs', id, doc, {
      connect: true,
      WebSocketPolyfill: WebSocket as any,
    } as any)
    prov.on('connection-close', (evt: any) => {
      closeCode = evt?.code ?? null
    })

    await new Promise((r) => setTimeout(r, 1500))
    expect([1006, 401, 1008, null]).toContain(closeCode)
    expect(prov.wsconnected).toBe(false)
    prov.destroy()
  })
})
```

Note: the `WebSocketPolyfill` trick subclasses `ws` so we can pass a `cookie` header on the handshake.

- [ ] **Step 3: Run the test**

Run: `pnpm --filter @collab/server test yjs-roundtrip`
Expected: 2 passing.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/ws/yjsHandler.ts apps/server/tests/yjs-roundtrip.test.ts
git commit -m "feat(server): require authenticated session for Y.js WebSocket"
```

---

## Task 16: Rewrite Phase 1 tests to carry a session cookie

**Goal:** `documents.test.ts` and `images.test.ts` from Phase 1 must now log in and attach the cookie to every request. Add a `loginAsTestUser` helper.

**Files:**
- Modify: `apps/server/tests/helpers.ts`
- Modify: `apps/server/tests/documents.test.ts`
- Modify: `apps/server/tests/images.test.ts`
- Modify: `apps/server/tests/documentManager.test.ts`

- [ ] **Step 1: Extend `apps/server/tests/helpers.ts`**

Replace the file with:

```typescript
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
```

- [ ] **Step 2: Rewrite `apps/server/tests/documents.test.ts`**

Replace the file with:

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { documents } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'
import { truncateAll, closeDb, loginAsTestUser } from './helpers.js'

let app: FastifyInstance
let cookie: string

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
  cookie = await loginAsTestUser(app)
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

describe('POST /api/documents', () => {
  it('creates a row containing a decodable Y.Doc binary for the owner', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/documents', headers: { cookie } })
    expect(res.statusCode).toBe(201)
    const { id } = res.json() as { id: string }
    expect(id).toMatch(/^[A-Za-z0-9_-]{10,}$/)

    const [row] = await db.select().from(documents).where(eq(documents.id, id))
    expect(row?.ydocBinary.length).toBeGreaterThan(0)
    expect(row?.ownerId).toBeTruthy()

    const doc = new Y.Doc()
    Y.applyUpdate(doc, row!.ydocBinary)
    expect(doc.getText('content').toString()).toBe('')
  })
})
```

- [ ] **Step 3: Rewrite `apps/server/tests/images.test.ts`**

Replace the file with:

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import FormData from 'form-data'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { images } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'
import { truncateAll, closeDb, loginAsTestUser } from './helpers.js'

let app: FastifyInstance
let cookie: string

beforeAll(async () => {
  app = await buildApp()
})
beforeEach(async () => {
  await truncateAll()
  cookie = await loginAsTestUser(app)
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

function buildForm(field: string, buf: Buffer, filename: string, mime: string) {
  const fd = new FormData()
  fd.append(field, buf, { filename, contentType: mime })
  return fd
}

describe('POST /api/images', () => {
  it('rejects non-image MIME with 400', async () => {
    const form = buildForm('file', Buffer.from('not an image'), 'a.txt', 'text/plain')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: { ...form.getHeaders(), cookie },
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_MIME_TYPE')
  })

  it('stores image and returns id/url for authenticated user', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: { ...form.getHeaders(), cookie },
    })
    expect(res.statusCode).toBe(201)
    const { id, url } = res.json() as { id: string; url: string }
    expect(id).toBeTruthy()
    expect(url).toContain(`/api/images/${id}`)

    const [row] = await db.select().from(images).where(eq(images.id, id))
    expect(row?.mimeType).toBe('image/png')
    expect(row?.sizeBytes).toBe(pngHeader.length)
  })

  it('401 without cookie', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: form.getHeaders(),
    })
    expect(res.statusCode).toBe(401)
  })
})

describe('GET /api/images/:id', () => {
  it('streams stored bytes with correct content-type for authenticated user', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const create = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: { ...form.getHeaders(), cookie },
    })
    const { id } = create.json() as { id: string }

    const res = await app.inject({ method: 'GET', url: `/api/images/${id}`, headers: { cookie } })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('image/png')
    expect(res.rawPayload).toEqual(pngHeader)
  })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/images/does-not-exist', headers: { cookie } })
    expect(res.statusCode).toBe(404)
  })
})
```

- [ ] **Step 4: Rewrite `apps/server/tests/documentManager.test.ts`**

Replace the file with:

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { DocumentManager } from '../src/ws/DocumentManager.js'
import { createDocument, loadDocumentBinary } from '../src/services/documentService.js'
import { db } from '../src/db/client.js'
import { users } from '../src/db/schema.js'
import * as Y from 'yjs'
import { truncateAll, closeDb } from './helpers.js'

async function makeOwner(id = 'owner') {
  await db.insert(users).values({
    id,
    email: `${id}@test.example`,
    passwordHash: 'irrelevant',
    displayName: id,
    color: '#3b82f6',
  })
  return id
}

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('DocumentManager', () => {
  it('returns null for unknown doc', async () => {
    const mgr = new DocumentManager()
    expect(await mgr.acquire('nope')).toBeNull()
  })

  it('loads from DB on first acquire and reuses on second', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const doc1 = await mgr.acquire(id)
    const doc2 = await mgr.acquire(id)
    expect(doc1).toBe(doc2)
  })

  it('debounced autosave persists edits to DB', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const doc = (await mgr.acquire(id))!
    doc.getText('content').insert(0, 'Hello')

    await new Promise((r) => setTimeout(r, 2500))

    const binary = await loadDocumentBinary(id)
    const restored = new Y.Doc()
    Y.applyUpdate(restored, binary!)
    expect(restored.getText('content').toString()).toBe('Hello')
  })

  it('serializes concurrent acquires for the same doc', async () => {
    const ownerId = await makeOwner()
    const { id } = await createDocument(ownerId)
    const mgr = new DocumentManager()
    const [a, b, c] = await Promise.all([
      mgr.acquire(id),
      mgr.acquire(id),
      mgr.acquire(id),
    ])
    expect(a).not.toBeNull()
    expect(a).toBe(b)
    expect(b).toBe(c)
    const entry = mgr._internalGet(id)
    expect(entry?.subscribers).toBe(3)
  })
})
```

- [ ] **Step 5: Run the full server suite**

Run: `pnpm --filter @collab/server test`
Expected: all suites pass. Total count ≈ 35+ tests (Phase 1 updated + new Phase 2a).

- [ ] **Step 6: Commit**

```bash
git add apps/server/tests/helpers.ts apps/server/tests/documents.test.ts apps/server/tests/images.test.ts apps/server/tests/documentManager.test.ts
git commit -m "test(server): migrate Phase 1 tests to use session cookie auth"
```

---

## Task 17: Frontend API client rewrite

**Goal:** Every request sets `credentials: 'include'`. Add typed auth/user/document helpers. Shared error class.

**Files:**
- Modify: `apps/web/src/lib/api.ts`

- [ ] **Step 1: Replace `apps/web/src/lib/api.ts`**

```typescript
import type {
  AuthResponse,
  CreateDocumentResponse,
  DocumentListResponse,
  ErrorResponse,
  LoginRequest,
  RegisterRequest,
  UpdateDocumentRequest,
  UpdateProfileRequest,
  UploadImageResponse,
} from '@collab/shared'
import { API_BASE } from './env.js'

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message)
  }
}

async function call<T>(
  path: string,
  init: RequestInit = {},
  jsonBody?: unknown,
): Promise<T> {
  const headers = new Headers(init.headers as Record<string, string> | undefined)
  let body = init.body
  if (jsonBody !== undefined) {
    headers.set('content-type', 'application/json')
    body = JSON.stringify(jsonBody)
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    body,
    credentials: 'include',
  })
  if (res.status === 204) return undefined as T
  if (!res.ok) {
    let code = `HTTP_${res.status}`
    let message = res.statusText
    try {
      const err = (await res.json()) as ErrorResponse
      code = err.error.code
      message = err.error.message
    } catch {}
    throw new ApiError(code, message, res.status)
  }
  return (await res.json()) as T
}

// Auth
export const registerAccount = (body: RegisterRequest) =>
  call<AuthResponse>('/api/auth/register', { method: 'POST' }, body)
export const login = (body: LoginRequest) =>
  call<AuthResponse>('/api/auth/login', { method: 'POST' }, body)
export const logout = () =>
  call<void>('/api/auth/logout', { method: 'POST' })
export const me = () =>
  call<AuthResponse>('/api/auth/me')
export const updateProfile = (body: UpdateProfileRequest) =>
  call<AuthResponse>('/api/users/me', { method: 'PATCH' }, body)

// Documents
export const listDocuments = () =>
  call<DocumentListResponse>('/api/documents')
export const createDocument = () =>
  call<CreateDocumentResponse>('/api/documents', { method: 'POST' })
export const renameDocument = (id: string, body: UpdateDocumentRequest) =>
  call<{ id: string; title: string; titlePinned: boolean }>(
    `/api/documents/${id}`,
    { method: 'PATCH' },
    body,
  )
export const deleteDocument = (id: string) =>
  call<void>(`/api/documents/${id}`, { method: 'DELETE' })

// Images
export async function uploadImage(file: File, documentId: string): Promise<UploadImageResponse> {
  const form = new FormData()
  form.append('documentId', documentId)
  form.append('file', file)
  const res = await fetch(`${API_BASE}/api/images`, {
    method: 'POST',
    body: form,
    credentials: 'include',
  })
  if (!res.ok) {
    let code = `HTTP_${res.status}`
    let message = res.statusText
    try {
      const err = (await res.json()) as ErrorResponse
      code = err.error.code
      message = err.error.message
    } catch {}
    throw new ApiError(code, message, res.status)
  }
  return (await res.json()) as UploadImageResponse
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @collab/web typecheck`
Expected: errors in files that still import the old `createDocument`/`uploadImage` signatures. Those are rewritten in later tasks. To make this step commit cleanly, proceed to Step 3.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/api.ts
git commit -m "feat(web): API client with credentials and full auth/document coverage"
```

---

## Task 18: AuthContext, useAuth, and ProtectedRoute

**Goal:** A React Context that fetches `/api/auth/me` on mount, exposes `user`, `isLoading`, and actions (`login`, `register`, `logout`, `updateProfile`). `ProtectedRoute` redirects to `/login` when the user is null and loading is complete.

**Files:**
- Create: `apps/web/src/auth/AuthContext.tsx`
- Create: `apps/web/src/auth/useAuth.ts`
- Create: `apps/web/src/auth/ProtectedRoute.tsx`

- [ ] **Step 1: Create `apps/web/src/auth/AuthContext.tsx`**

```tsx
import { createContext, useCallback, useEffect, useState, type ReactNode } from 'react'
import type { User, UpdateProfileRequest } from '@collab/shared'
import * as api from '../lib/api.js'

export interface AuthContextValue {
  user: User | null
  isLoading: boolean
  register: (email: string, password: string, displayName: string) => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  updateProfile: (patch: UpdateProfileRequest) => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await api.me()
        if (!cancelled) setUser(res.user)
      } catch {
        if (!cancelled) setUser(null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const register = useCallback(async (email: string, password: string, displayName: string) => {
    const res = await api.registerAccount({ email, password, displayName })
    setUser(res.user)
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password })
    setUser(res.user)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setUser(null)
    }
  }, [])

  const updateProfile = useCallback(async (patch: UpdateProfileRequest) => {
    const res = await api.updateProfile(patch)
    setUser(res.user)
  }, [])

  return (
    <AuthContext.Provider value={{ user, isLoading, register, login, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  )
}
```

- [ ] **Step 2: Create `apps/web/src/auth/useAuth.ts`**

```typescript
import { useContext } from 'react'
import { AuthContext, type AuthContextValue } from './AuthContext.js'

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
```

- [ ] **Step 3: Create `apps/web/src/auth/ProtectedRoute.tsx`**

```tsx
import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from './useAuth.js'

export default function ProtectedRoute() {
  const { user, isLoading } = useAuth()
  if (isLoading) {
    return <main><p>Loading…</p></main>
  }
  if (!user) {
    return <Navigate to="/login" replace />
  }
  return <Outlet />
}
```

- [ ] **Step 4: Typecheck**

Run: `pnpm --filter @collab/web typecheck`
Expected: the new files compile; errors remain only in legacy files (HomePage, useUser, NamePrompt) that are removed in Task 21.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/auth
git commit -m "feat(web): AuthContext, useAuth, and ProtectedRoute"
```

---

## Task 19: LoginPage

**Goal:** A form with email + password, inline error display, redirect to `/` on success.

**Files:**
- Create: `apps/web/src/pages/LoginPage.tsx`

- [ ] **Step 1: Create `apps/web/src/pages/LoginPage.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { ApiError } from '../lib/api.js'

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(email, password)
      navigate('/')
    } catch (err) {
      if (err instanceof ApiError) setError(err.message)
      else setError('로그인 중 오류가 발생했습니다')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <h1>로그인</h1>
      <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 360 }}>
        <label>
          <div>Email</div>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label>
          <div>Password</div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
        <button type="submit" disabled={busy}>{busy ? '로그인 중…' : '로그인'}</button>
      </form>
      <p>계정이 없으신가요? <Link to="/register">회원가입</Link></p>
    </main>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/pages/LoginPage.tsx
git commit -m "feat(web): LoginPage"
```

---

## Task 20: RegisterPage

**Goal:** Form with email + password + displayName, redirect to `/` on success, link back to `/login`.

**Files:**
- Create: `apps/web/src/pages/RegisterPage.tsx`

- [ ] **Step 1: Create `apps/web/src/pages/RegisterPage.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { ApiError } from '../lib/api.js'

export default function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await register(email, password, displayName)
      navigate('/')
    } catch (err) {
      if (err instanceof ApiError) setError(err.message)
      else setError('가입 중 오류가 발생했습니다')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <h1>회원가입</h1>
      <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 360 }}>
        <label>
          <div>Email</div>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label>
          <div>Password (8자 이상)</div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
            minLength={8}
          />
        </label>
        <label>
          <div>Display name</div>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            maxLength={30}
          />
        </label>
        {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
        <button type="submit" disabled={busy}>{busy ? '가입 중…' : '가입하기'}</button>
      </form>
      <p>이미 계정이 있으신가요? <Link to="/login">로그인</Link></p>
    </main>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/pages/RegisterPage.tsx
git commit -m "feat(web): RegisterPage"
```

---

## Task 21: App routing, remove obsolete files

**Goal:** Wire `AuthProvider`, add public and protected route blocks, remove `HomePage.tsx`, `useUser.ts`, `NamePrompt.tsx`, and their tests. DocumentList and DocumentPage updates come in later tasks; for now route `/` to a small placeholder inside ProtectedRoute that we will replace in Task 22.

**Files:**
- Modify: `apps/web/src/main.tsx`
- Modify: `apps/web/src/App.tsx`
- Delete: `apps/web/src/pages/HomePage.tsx`
- Delete: `apps/web/src/user/useUser.ts`
- Delete: `apps/web/src/user/NamePrompt.tsx`

Note: `apps/web/src/user/color.ts` and `color.test.ts` stay — still used.

- [ ] **Step 1: Replace `apps/web/src/main.tsx` to wrap `BrowserRouter` and `AuthProvider`**

```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.js'
import { AuthProvider } from './auth/AuthContext.js'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
```

- [ ] **Step 2: Replace `apps/web/src/App.tsx` with the new route tree**

```tsx
import { Routes, Route, useParams } from 'react-router-dom'
import LoginPage from './pages/LoginPage.js'
import RegisterPage from './pages/RegisterPage.js'
import DocumentListPage from './pages/DocumentListPage.js'
import DocumentPage from './pages/DocumentPage.js'
import ProfilePage from './pages/ProfilePage.js'
import ProtectedRoute from './auth/ProtectedRoute.js'

function DocumentRoute() {
  const { docId } = useParams<{ docId: string }>()
  return <DocumentPage key={docId} />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<DocumentListPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/doc/:docId" element={<DocumentRoute />} />
      </Route>
    </Routes>
  )
}
```

- [ ] **Step 3: Delete obsolete files**

From `/Users/juheehong/Documents/repo/collaborate-editor`:

```bash
rm apps/web/src/pages/HomePage.tsx
rm apps/web/src/user/useUser.ts
rm apps/web/src/user/NamePrompt.tsx
```

Note: build will still fail until Tasks 22–24 create `DocumentListPage`, `ProfilePage`, and the updated `DocumentPage`. Continue through those before running `pnpm --filter @collab/web build`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/App.tsx apps/web/src/main.tsx
git rm apps/web/src/pages/HomePage.tsx apps/web/src/user/useUser.ts apps/web/src/user/NamePrompt.tsx
git commit -m "feat(web): wire AuthProvider and remove anonymous UI"
```

---

## Task 22: DocumentListPage

**Goal:** List user's documents with title + updatedAt, buttons to create, rename, and delete. Header shows current user and offers profile/logout.

**Files:**
- Create: `apps/web/src/pages/DocumentListPage.tsx`

- [ ] **Step 1: Create `apps/web/src/pages/DocumentListPage.tsx`**

```tsx
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { DocumentListItem } from '@collab/shared'
import { useAuth } from '../auth/useAuth.js'
import * as api from '../lib/api.js'
import { ApiError } from '../lib/api.js'

export default function DocumentListPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [docs, setDocs] = useState<DocumentListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    setError(null)
    try {
      const res = await api.listDocuments()
      setDocs(res.documents)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '목록을 불러오지 못했습니다')
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const onCreate = async () => {
    setBusy(true)
    setError(null)
    try {
      const { id } = await api.createDocument()
      navigate(`/doc/${id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '문서 생성에 실패했습니다')
    } finally {
      setBusy(false)
    }
  }

  const onRename = async (id: string) => {
    const next = window.prompt('새 제목', '')
    if (next == null) return
    try {
      await api.renameDocument(id, { title: next })
      await reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '이름변경 실패')
    }
  }

  const onDelete = async (id: string) => {
    if (!window.confirm('정말 삭제하시겠어요?')) return
    try {
      await api.deleteDocument(id)
      await reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '삭제 실패')
    }
  }

  const onLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <main>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0 }}>내 문서</h1>
        <span style={{ marginLeft: 'auto', color: user?.color }}>{user?.displayName}</span>
        <Link to="/profile">프로필</Link>
        <button onClick={onLogout}>로그아웃</button>
      </header>

      <div style={{ margin: '16px 0' }}>
        <button onClick={onCreate} disabled={busy}>
          {busy ? '생성 중…' : '+ 새 문서'}
        </button>
      </div>

      {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
      {docs == null && <p>Loading…</p>}
      {docs != null && docs.length === 0 && <p>아직 문서가 없습니다.</p>}
      {docs != null && docs.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {docs.map((d) => (
            <li key={d.id} style={{ display: 'flex', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #eee' }}>
              <Link to={`/doc/${d.id}`} style={{ flex: 1 }}>
                <strong>{d.title}</strong>
                <small style={{ display: 'block', color: '#666' }}>{new Date(d.updatedAt).toLocaleString()}</small>
              </Link>
              <button onClick={() => onRename(d.id)} style={{ marginRight: 4 }}>이름변경</button>
              <button onClick={() => onDelete(d.id)}>삭제</button>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/pages/DocumentListPage.tsx
git commit -m "feat(web): DocumentListPage with rename and delete"
```

---

## Task 23: DocumentPage uses AuthContext

**Goal:** Remove `NamePrompt` fallback from `DocumentPage`; read `user` from `useAuth()`. `ProtectedRoute` already guarantees a logged-in user by the time this mounts.

**Files:**
- Modify: `apps/web/src/pages/DocumentPage.tsx`

- [ ] **Step 1: Replace `apps/web/src/pages/DocumentPage.tsx`**

```tsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { useYDoc } from '../collab/useYDoc.js'
import { useProvider } from '../collab/useProvider.js'
import { useAwareness } from '../collab/useAwareness.js'
import Editor from '../editor/Editor.js'

export default function DocumentPage() {
  const { docId } = useParams<{ docId: string }>()
  const { user } = useAuth()
  const [connected, setConnected] = useState(false)
  const [notFound, setNotFound] = useState(false)

  const doc = useYDoc()
  const provider = useProvider(docId!, doc)
  useAwareness(provider, user ? { id: user.id, name: user.displayName, color: user.color } : null)

  useEffect(() => {
    if (!provider) return
    const onStatus = ({ status }: { status: string }) => setConnected(status === 'connected')
    const onClose = (e: CloseEvent | null) => {
      if (e?.code === 1008) setNotFound(true)
    }
    provider.on('status', onStatus)
    provider.on('connection-close', onClose as any)
    return () => {
      provider.off('status', onStatus)
      provider.off('connection-close', onClose as any)
    }
  }, [provider])

  if (notFound) {
    return (
      <main>
        <h1>문서를 찾을 수 없습니다.</h1>
      </main>
    )
  }

  return (
    <main>
      <header style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>문서 {docId}</h1>
        <span style={{ fontSize: 12, color: connected ? 'green' : 'orange' }}>
          {connected ? '● 연결됨' : '● 연결 중…'}
        </span>
        <span style={{ marginLeft: 'auto', color: user?.color }}>{user?.displayName}</span>
      </header>
      {provider && user && (
        <Editor
          ydoc={doc}
          awareness={provider.awareness}
          user={{ name: user.displayName, color: user.color }}
          docId={docId!}
        />
      )}
    </main>
  )
}
```

Note: `useAwareness` now receives an object shaped `{ id, name, color }`. Confirm the hook's signature. If it still expects `UserIdentity`, update its parameter type to match:

```typescript
// apps/web/src/collab/useAwareness.ts
import { useEffect } from 'react'
import type { WebsocketProvider } from 'y-websocket'

export function useAwareness(
  provider: WebsocketProvider | null,
  user: { id: string; name: string; color: string } | null,
) {
  useEffect(() => {
    if (!provider || !user) return
    provider.awareness.setLocalStateField('user', user)
    return () => {
      provider.awareness.setLocalStateField('user', null)
    }
  }, [provider, user?.id, user?.name, user?.color])
}
```

- [ ] **Step 2: Update `apps/web/src/collab/useAwareness.ts` as shown above**

Replace the file contents exactly with the snippet above.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/pages/DocumentPage.tsx apps/web/src/collab/useAwareness.ts
git commit -m "feat(web): DocumentPage sources user from AuthContext"
```

---

## Task 24: ProfilePage

**Goal:** Edit display name, color, and password. Reuses `useAuth().updateProfile`.

**Files:**
- Create: `apps/web/src/pages/ProfilePage.tsx`

- [ ] **Step 1: Create `apps/web/src/pages/ProfilePage.tsx`**

```tsx
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth.js'
import { ApiError } from '../lib/api.js'

const PALETTE = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4',
  '#3b82f6', '#8b5cf6', '#ec4899', '#10b981', '#f59e0b',
]

export default function ProfilePage() {
  const { user, updateProfile } = useAuth()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [color, setColor] = useState(user?.color ?? PALETTE[0])
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const patch: Parameters<typeof updateProfile>[0] = { displayName, color }
      if (newPassword) {
        patch.currentPassword = currentPassword
        patch.newPassword = newPassword
      }
      await updateProfile(patch)
      setMessage('저장되었습니다.')
      setCurrentPassword('')
      setNewPassword('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '저장 실패')
    } finally {
      setBusy(false)
    }
  }

  if (!user) return null

  return (
    <main>
      <header>
        <h1>프로필</h1>
        <p><Link to="/">← 내 문서로</Link></p>
      </header>
      <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}>
        <label>
          <div>Email (변경 불가)</div>
          <input value={user.email} disabled />
        </label>
        <label>
          <div>Display name</div>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            maxLength={30}
          />
        </label>
        <label>
          <div>Color</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PALETTE.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setColor(c)}
                aria-label={c}
                style={{
                  width: 28, height: 28,
                  background: c, border: color === c ? '3px solid #000' : '1px solid #ccc',
                  borderRadius: 4, cursor: 'pointer',
                }}
              />
            ))}
          </div>
        </label>

        <fieldset style={{ marginTop: 16 }}>
          <legend>비밀번호 변경 (선택)</legend>
          <label>
            <div>현재 비밀번호</div>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          </label>
          <label>
            <div>새 비밀번호 (8자 이상)</div>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
            />
          </label>
        </fieldset>

        {error && <p role="alert" style={{ color: 'red' }}>⚠ {error}</p>}
        {message && <p style={{ color: 'green' }}>{message}</p>}
        <button type="submit" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
      </form>
    </main>
  )
}
```

- [ ] **Step 2: Run the frontend build to confirm the whole tree compiles**

Run: `pnpm --filter @collab/web build`
Expected: exits 0; `apps/web/dist/` regenerated.

- [ ] **Step 3: Run the frontend unit tests (color)**

Run: `pnpm --filter @collab/web test`
Expected: 3 passing.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/pages/ProfilePage.tsx
git commit -m "feat(web): ProfilePage for editing display name, color, password"
```

---

## Task 25: Playwright E2E — auth flow and multi-user collaboration

**Goal:** End-to-end coverage of registration, editing, logout, route guard, and two-user collaboration.

**Files:**
- Modify: `e2e/tests/collab.spec.ts`
- Create: `e2e/tests/authFlow.spec.ts`

- [ ] **Step 1: Replace the existing `e2e/tests/collab.spec.ts` to register before editing**

```typescript
import { test, expect } from '@playwright/test'

async function registerAndCreateDoc(page: import('@playwright/test').Page, suffix: string) {
  await page.goto('/register')
  await page.locator('input[type=email]').fill(`user-${suffix}@example.com`)
  await page.locator('input[type=password]').fill(`password1`)
  await page.locator('input[required]:not([type])').fill(`User${suffix}`)
  await page.getByRole('button', { name: /가입/ }).click()
  await page.waitForURL('**/')
  await page.getByRole('button', { name: /새 문서/ }).click()
  await page.waitForURL(/\/doc\//)
  return page.url()
}

test('two authenticated users see each other edits', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  const suffix = Date.now().toString()
  const docUrl = await registerAndCreateDoc(pageA, `a-${suffix}`)

  // Second user registers separately, then opens the same URL
  await pageB.goto('/register')
  await pageB.locator('input[type=email]').fill(`user-b-${suffix}@example.com`)
  await pageB.locator('input[type=password]').fill(`password1`)
  await pageB.locator('input[required]:not([type])').fill(`UserB${suffix}`)
  await pageB.getByRole('button', { name: /가입/ }).click()
  await pageB.waitForURL('**/')
  await pageB.goto(docUrl)

  await pageA.locator('.ProseMirror').click()
  await pageA.keyboard.type('Hello from Alice')

  await expect(pageB.locator('.ProseMirror')).toContainText('Hello from Alice', { timeout: 10_000 })

  await ctxA.close()
  await ctxB.close()
})
```

- [ ] **Step 2: Create `e2e/tests/authFlow.spec.ts`**

```typescript
import { test, expect } from '@playwright/test'

test('register → create document → logout → protected route redirects', async ({ page }) => {
  const suffix = Date.now().toString()
  await page.goto('/register')
  await page.locator('input[type=email]').fill(`flow-${suffix}@example.com`)
  await page.locator('input[type=password]').fill(`password1`)
  await page.locator('input[required]:not([type])').fill(`Flow`)
  await page.getByRole('button', { name: /가입/ }).click()
  await page.waitForURL('**/')

  await page.getByRole('button', { name: /새 문서/ }).click()
  await page.waitForURL(/\/doc\//)
  const docUrl = page.url()

  // Logout
  await page.goto('/')
  await page.getByRole('button', { name: /로그아웃/ }).click()
  await page.waitForURL(/\/login/)

  // Visiting the document URL while logged out should redirect to /login
  await page.goto(docUrl)
  await page.waitForURL(/\/login/)
})
```

- [ ] **Step 3: Run the E2E suite with both servers running**

From `/Users/juheehong/Documents/repo/collaborate-editor`:

```bash
nohup pnpm --filter @collab/server dev > /tmp/collab-server.log 2>&1 &
SERVER_PID=$!
nohup pnpm --filter @collab/web dev > /tmp/collab-web.log 2>&1 &
WEB_PID=$!
sleep 10
curl -s http://localhost:3000/healthz      # expect {"ok":true}
curl -sI http://localhost:5173 | head -1   # expect HTTP/1.1 200
pnpm --filter @collab/e2e test
kill $SERVER_PID $WEB_PID 2>/dev/null || true
```

Expected: 2 tests pass (`authFlow.spec.ts` and the updated `collab.spec.ts`).

- [ ] **Step 4: Commit**

```bash
git add e2e/tests/collab.spec.ts e2e/tests/authFlow.spec.ts
git commit -m "test(e2e): auth flow + multi-user collaboration under login wall"
```

---

## Self-Review Checklist

- **Spec coverage:** Every requirement and decision in `docs/superpowers/specs/2026-04-21-phase2a-auth-design.md` maps to a task:
  - DB + types → Tasks 1, 2.
  - Password hashing + sessions + middleware + redaction → Tasks 3–7.
  - Auth HTTP (register/login/logout/me) → Tasks 8–10.
  - Profile update → Task 11.
  - Document ownership (service + routes + title flow + WS auth) → Tasks 12–15.
  - Phase 1 test migration → Task 16.
  - Frontend API, auth context, guards, pages → Tasks 17–24.
  - E2E coverage → Task 25.
- **Placeholder scan:** No "TBD/TODO/implement later". Every step contains concrete code, commands, and expected output.
- **Type consistency:** Shared types from Task 2 are re-used verbatim in Tasks 17, 18, 22, 24. `requireAuth`, `createSession`, `findBySid`, `updateProfile`, `listByOwner`, `renameDocument`, `deleteDocument`, `updateTitleIfUnpinned` are defined once (Tasks 4, 5, 6, 12) and consumed without drift.
- **Non-goals honoured:** No OAuth, email delivery, 2FA, or per-document permission collaborators anywhere in the plan — consistent with spec §9.

## Open carry-over from the spec (spec §10) — implementation notes

- First-paragraph extraction uses the first non-empty child of `doc.getXmlFragment('default')`, capped at 200 characters (Task 14).
- `updated_at` is refreshed on every autosave regardless of whether the title actually changed (Tasks 12, 14), for simplicity.
- `PATCH /api/users/me` accepts a partial body; only provided fields are updated (Task 11).
- No toast library is introduced — inline error and `window.alert`/`window.prompt` are used for Phase 2a's minimal UX (Tasks 19, 20, 22, 24).
