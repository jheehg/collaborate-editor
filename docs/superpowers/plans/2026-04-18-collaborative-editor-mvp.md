# Collaborative Editor MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Phase-1 MVP collaborative rich-text editor where multiple anonymous users can edit the same document concurrently with conflict-free merges, live cursor/name awareness, rich formatting (bold/italic/heading/link/table/image), and persistent auto-save.

**Architecture:** Monorepo with `apps/web` (React + Vite + TipTap + Y.js client), `apps/server` (Fastify serving both HTTP `/api/*` and WebSocket `/yjs/:docId` on one port), `packages/shared` (TypeScript types). Real-time state is the server's in-memory `Y.Doc`; PostgreSQL holds the encoded Y.js binary as backup, flushed on a 2-second debounce. Images are uploaded via HTTP multipart and stored in MinIO (S3-compatible) behind an `ObjectStorage` interface.

**Tech Stack:** Node.js 22.18, TypeScript, Fastify, `@fastify/websocket`, Y.js, `y-websocket`, Drizzle ORM, PostgreSQL, MinIO (AWS SDK v3), React 18, Vite, TipTap (StarterKit + Link + Image + Table + Collaboration + CollaborationCursor), Vitest, Playwright (optional), pnpm workspaces, Docker Compose.

**Spec reference:** `docs/superpowers/specs/2026-04-18-collaborative-editor-mvp-design.md`

---

## Prerequisites

- Node.js 22.18.0 installed (matches `.tool-versions`)
- pnpm 9+ installed globally (`npm i -g pnpm`)
- Docker + Docker Compose running locally
- Git configured; working on the default branch

---

## Task 1: Monorepo Scaffold and Infrastructure

**Goal:** Set up pnpm workspace, TypeScript base config, and Docker Compose for Postgres + MinIO. No application code yet.

**Files:**
- Create: `pnpm-workspace.yaml`
- Create: `package.json`
- Create: `tsconfig.base.json`
- Create: `docker-compose.yml`
- Create: `.env.example`
- Create: `.gitignore`

- [ ] **Step 1: Create `pnpm-workspace.yaml`**

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

- [ ] **Step 2: Create root `package.json`**

```json
{
  "name": "collaborate-editor",
  "private": true,
  "packageManager": "pnpm@9.15.0",
  "scripts": {
    "dev": "pnpm -r --parallel dev",
    "build": "pnpm -r build",
    "test": "pnpm -r test",
    "typecheck": "pnpm -r typecheck",
    "infra:up": "docker compose up -d",
    "infra:down": "docker compose down",
    "infra:logs": "docker compose logs -f"
  },
  "engines": {
    "node": ">=22.18.0"
  }
}
```

- [ ] **Step 3: Create `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true
  }
}
```

- [ ] **Step 4: Create `docker-compose.yml`**

```yaml
services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    ports:
      - "5432:5432"
    environment:
      POSTGRES_USER: collab
      POSTGRES_PASSWORD: collab
      POSTGRES_DB: collab
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U collab"]
      interval: 3s
      timeout: 3s
      retries: 10

  minio:
    image: minio/minio:latest
    restart: unless-stopped
    ports:
      - "9000:9000"
      - "9001:9001"
    environment:
      MINIO_ROOT_USER: minioadmin
      MINIO_ROOT_PASSWORD: minioadmin
    command: server /data --console-address ":9001"
    volumes:
      - minio_data:/data
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:9000/minio/health/live"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  postgres_data:
  minio_data:
```

- [ ] **Step 5: Create `.env.example`**

```env
# Server
PORT=3000
DATABASE_URL=postgres://collab:collab@localhost:5432/collab

# MinIO (S3 compatible)
S3_ENDPOINT=http://localhost:9000
S3_REGION=us-east-1
S3_ACCESS_KEY=minioadmin
S3_SECRET_KEY=minioadmin
S3_BUCKET=collab-images
S3_PUBLIC_BASE=http://localhost:3000/api/images

# Web
VITE_API_BASE=http://localhost:3000
VITE_WS_BASE=ws://localhost:3000
```

- [ ] **Step 6: Create `.gitignore`**

```
node_modules
dist
.env
.env.local
*.log
.DS_Store
.turbo
.vite
coverage
```

- [ ] **Step 7: Bring infrastructure up**

Run: `docker compose up -d`
Expected: two containers `postgres` and `minio` in `healthy` state.
Verify: `docker compose ps` shows both `Up (healthy)`.

- [ ] **Step 8: Commit**

```bash
git add pnpm-workspace.yaml package.json tsconfig.base.json docker-compose.yml .env.example .gitignore
git commit -m "chore: monorepo scaffold and Docker infrastructure"
```

---

## Task 2: Shared Types Package

**Goal:** A tiny `packages/shared` that exports the HTTP contract types used by both web and server.

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/types.ts`

- [ ] **Step 1: Create `packages/shared/package.json`**

```json
{
  "name": "@collab/shared",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/types.ts",
  "types": "./src/types.ts",
  "exports": {
    ".": "./src/types.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.5.0"
  }
}
```

- [ ] **Step 2: Create `packages/shared/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "noEmit": true,
    "rootDir": "src"
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create `packages/shared/src/types.ts`**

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
  name: string
  color: string
}
```

- [ ] **Step 4: Install and typecheck**

Run: `pnpm install`
Run: `pnpm --filter @collab/shared typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): add HTTP contract types"
```

---

## Task 3: Server Scaffold

**Goal:** Create `apps/server` with Fastify, Vitest, and a health endpoint reachable at `/healthz`. No business logic yet.

**Files:**
- Create: `apps/server/package.json`
- Create: `apps/server/tsconfig.json`
- Create: `apps/server/vitest.config.ts`
- Create: `apps/server/src/config.ts`
- Create: `apps/server/src/app.ts`
- Create: `apps/server/src/index.ts`
- Create: `apps/server/tests/health.test.ts`

- [ ] **Step 1: Create `apps/server/package.json`**

```json
{
  "name": "@collab/server",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "tsx src/db/migrate.ts"
  },
  "dependencies": {
    "@aws-sdk/client-s3": "^3.650.0",
    "@aws-sdk/s3-request-presigner": "^3.650.0",
    "@collab/shared": "workspace:*",
    "@fastify/cors": "^10.0.1",
    "@fastify/multipart": "^9.0.1",
    "@fastify/websocket": "^11.0.1",
    "drizzle-orm": "^0.36.0",
    "fastify": "^5.0.0",
    "nanoid": "^5.0.7",
    "pg": "^8.13.0",
    "postgres": "^3.4.5",
    "yjs": "^13.6.20",
    "y-protocols": "^1.0.6",
    "lib0": "^0.2.99"
  },
  "devDependencies": {
    "@types/node": "^22.7.0",
    "@types/ws": "^8.5.12",
    "drizzle-kit": "^0.28.0",
    "tsx": "^4.19.1",
    "typescript": "^5.5.0",
    "vitest": "^2.1.1",
    "ws": "^8.18.0"
  }
}
```

- [ ] **Step 2: Create `apps/server/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src",
    "types": ["node"]
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create `apps/server/vitest.config.ts`**

```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
})
```

- [ ] **Step 4: Create `apps/server/src/config.ts`**

```typescript
import 'dotenv/config'

function required(key: string): string {
  const v = process.env[key]
  if (!v) throw new Error(`Missing env var: ${key}`)
  return v
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required('DATABASE_URL'),
  s3: {
    endpoint: required('S3_ENDPOINT'),
    region: process.env.S3_REGION ?? 'us-east-1',
    accessKey: required('S3_ACCESS_KEY'),
    secretKey: required('S3_SECRET_KEY'),
    bucket: required('S3_BUCKET'),
    publicBase: required('S3_PUBLIC_BASE'),
  },
  maxImageBytes: 10 * 1024 * 1024,
  debounceSaveMs: 2000,
  docReleaseGraceMs: 5 * 60 * 1000,
}
```

- [ ] **Step 5: Create `apps/server/src/app.ts`**

```typescript
import Fastify from 'fastify'
import cors from '@fastify/cors'

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  app.get('/healthz', async () => ({ ok: true }))

  return app
}
```

- [ ] **Step 6: Create `apps/server/src/index.ts`**

```typescript
import { buildApp } from './app.js'
import { config } from './config.js'

const app = await buildApp()

app.listen({ port: config.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exit(1)
})
```

- [ ] **Step 7: Write the failing test `apps/server/tests/health.test.ts`**

```typescript
import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.js'

let app: FastifyInstance

beforeAll(async () => {
  app = await buildApp()
})
afterAll(async () => {
  await app.close()
})

describe('GET /healthz', () => {
  it('returns { ok: true }', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true })
  })
})
```

- [ ] **Step 8: Install deps and copy env**

Run: `pnpm install`
Run: `cp .env.example apps/server/.env`

- [ ] **Step 9: Run the test**

Run: `pnpm --filter @collab/server test`
Expected: 1 passing test.

- [ ] **Step 10: Commit**

```bash
git add apps/server .env.example
git commit -m "feat(server): Fastify scaffold with health endpoint"
```

---

## Task 4: Database Layer (Drizzle + Schema + Migrations)

**Goal:** Define the `documents` and `images` tables with Drizzle, produce SQL migrations, and provide a typed DB client.

**Files:**
- Create: `apps/server/drizzle.config.ts`
- Create: `apps/server/src/db/schema.ts`
- Create: `apps/server/src/db/client.ts`
- Create: `apps/server/src/db/migrate.ts`
- Create: `apps/server/tests/helpers.ts`
- Create: `apps/server/tests/db.test.ts`

- [ ] **Step 1: Create `apps/server/drizzle.config.ts`**

```typescript
import type { Config } from 'drizzle-kit'

export default {
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://collab:collab@localhost:5432/collab',
  },
} satisfies Config
```

- [ ] **Step 2: Create `apps/server/src/db/schema.ts`**

```typescript
import { pgTable, text, timestamp, integer, index, customType } from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea'
  },
})

export const documents = pgTable('documents', {
  id: text('id').primaryKey(),
  ydocBinary: bytea('ydoc_binary').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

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

export type DocumentRow = typeof documents.$inferSelect
export type ImageRow = typeof images.$inferSelect
```

- [ ] **Step 3: Create `apps/server/src/db/client.ts`**

```typescript
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { config } from '../config.js'
import * as schema from './schema.js'

export const sql = postgres(config.databaseUrl, { max: 10 })
export const db = drizzle(sql, { schema })
export type DB = typeof db
```

- [ ] **Step 4: Create `apps/server/src/db/migrate.ts`**

```typescript
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { db, sql } from './client.js'

await migrate(db, { migrationsFolder: './src/db/migrations' })
await sql.end()
```

- [ ] **Step 5: Generate migration**

Run: `cd apps/server && pnpm db:generate`
Expected: new SQL file under `src/db/migrations/`.

- [ ] **Step 6: Apply migration**

Run: `cd apps/server && pnpm db:migrate`
Expected: success; verify with `docker exec -it <postgres-container> psql -U collab -c "\dt"` listing `documents` and `images`.

- [ ] **Step 7: Create `apps/server/tests/helpers.ts`**

```typescript
import { sql, db } from '../src/db/client.js'
import { documents, images } from '../src/db/schema.js'

export async function truncateAll() {
  await db.delete(images)
  await db.delete(documents)
}

export async function closeDb() {
  await sql.end({ timeout: 5 })
}
```

- [ ] **Step 8: Write failing test `apps/server/tests/db.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { db } from '../src/db/client.js'
import { documents } from '../src/db/schema.js'
import { truncateAll, closeDb } from './helpers.js'
import { eq } from 'drizzle-orm'

beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await closeDb()
})

describe('documents table', () => {
  it('round-trips id and bytea', async () => {
    const payload = Buffer.from([1, 2, 3, 4, 5])
    await db.insert(documents).values({ id: 'abc', ydocBinary: payload })

    const [row] = await db.select().from(documents).where(eq(documents.id, 'abc'))
    expect(row?.ydocBinary).toEqual(payload)
  })
})
```

- [ ] **Step 9: Run the test**

Run: `pnpm --filter @collab/server test`
Expected: health test + db test both pass.

- [ ] **Step 10: Commit**

```bash
git add apps/server/drizzle.config.ts apps/server/src/db apps/server/tests/helpers.ts apps/server/tests/db.test.ts
git commit -m "feat(server): Drizzle schema + migrations for documents and images"
```

---

## Task 5: ObjectStorage Interface + MinioStorage

**Goal:** Abstract object storage behind an interface; implement against MinIO via AWS SDK v3. Real MinIO is used in tests.

**Files:**
- Create: `apps/server/src/storage/ObjectStorage.ts`
- Create: `apps/server/src/storage/MinioStorage.ts`
- Create: `apps/server/tests/storage.test.ts`

- [ ] **Step 1: Create `apps/server/src/storage/ObjectStorage.ts`**

```typescript
export interface ObjectStorage {
  ensureBucket(): Promise<void>
  upload(key: string, body: Buffer, mimeType: string): Promise<void>
  getStream(key: string): Promise<{ body: NodeJS.ReadableStream; mimeType: string; size: number }>
  publicUrl(id: string): string
}
```

- [ ] **Step 2: Create `apps/server/src/storage/MinioStorage.ts`**

```typescript
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3'
import type { ObjectStorage } from './ObjectStorage.js'
import { config } from '../config.js'

export class MinioStorage implements ObjectStorage {
  private client: S3Client
  private bucket: string

  constructor() {
    this.client = new S3Client({
      endpoint: config.s3.endpoint,
      region: config.s3.region,
      credentials: { accessKeyId: config.s3.accessKey, secretAccessKey: config.s3.secretKey },
      forcePathStyle: true,
    })
    this.bucket = config.s3.bucket
  }

  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }))
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }))
    }
  }

  async upload(key: string, body: Buffer, mimeType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: mimeType,
      }),
    )
  }

  async getStream(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
    if (!res.Body) throw new Error('Empty body from S3')
    return {
      body: res.Body as NodeJS.ReadableStream,
      mimeType: res.ContentType ?? 'application/octet-stream',
      size: Number(res.ContentLength ?? 0),
    }
  }

  publicUrl(id: string): string {
    return `${config.s3.publicBase}/${id}`
  }
}
```

- [ ] **Step 3: Write failing test `apps/server/tests/storage.test.ts`**

```typescript
import { describe, it, expect, beforeAll } from 'vitest'
import { MinioStorage } from '../src/storage/MinioStorage.js'

const storage = new MinioStorage()

beforeAll(async () => {
  await storage.ensureBucket()
})

describe('MinioStorage', () => {
  it('uploads and reads back the same bytes', async () => {
    const key = `test/${Date.now()}.bin`
    const payload = Buffer.from('hello-minio')
    await storage.upload(key, payload, 'application/octet-stream')

    const { body, mimeType, size } = await storage.getStream(key)
    const chunks: Buffer[] = []
    for await (const chunk of body as any) chunks.push(Buffer.from(chunk))
    const read = Buffer.concat(chunks)

    expect(read.toString()).toBe('hello-minio')
    expect(mimeType).toBe('application/octet-stream')
    expect(size).toBe(payload.length)
  })
})
```

- [ ] **Step 4: Run the test**

Run: `pnpm --filter @collab/server test`
Expected: storage test passes (MinIO must be running).

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/storage apps/server/tests/storage.test.ts
git commit -m "feat(server): ObjectStorage interface with MinIO implementation"
```

---

## Task 6: Document Service + POST /api/documents

**Goal:** HTTP endpoint that creates a new document row with an empty Y.Doc binary, returning `{ id }`.

**Files:**
- Create: `apps/server/src/services/documentService.ts`
- Create: `apps/server/src/routes/documents.ts`
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/tests/documents.test.ts`

- [ ] **Step 1: Create `apps/server/src/services/documentService.ts`**

```typescript
import { nanoid } from 'nanoid'
import * as Y from 'yjs'
import { db } from '../db/client.js'
import { documents } from '../db/schema.js'
import { eq } from 'drizzle-orm'

export async function createDocument(): Promise<{ id: string }> {
  const id = nanoid()
  const doc = new Y.Doc()
  const binary = Buffer.from(Y.encodeStateAsUpdate(doc))
  await db.insert(documents).values({ id, ydocBinary: binary })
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
```

- [ ] **Step 2: Create `apps/server/src/routes/documents.ts`**

```typescript
import type { FastifyInstance } from 'fastify'
import { createDocument } from '../services/documentService.js'

export async function registerDocumentRoutes(app: FastifyInstance) {
  app.post('/api/documents', async (_req, reply) => {
    const { id } = await createDocument()
    return reply.code(201).send({ id })
  })
}
```

- [ ] **Step 3: Modify `apps/server/src/app.ts`** — register routes

```typescript
import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerDocumentRoutes } from './routes/documents.js'

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)

  return app
}
```

- [ ] **Step 4: Write failing test `apps/server/tests/documents.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { documents } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'
import { truncateAll, closeDb } from './helpers.js'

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

describe('POST /api/documents', () => {
  it('creates a row containing a decodable Y.Doc binary', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/documents' })
    expect(res.statusCode).toBe(201)
    const { id } = res.json() as { id: string }
    expect(id).toMatch(/^[A-Za-z0-9_-]{10,}$/)

    const [row] = await db.select().from(documents).where(eq(documents.id, id))
    expect(row?.ydocBinary.length).toBeGreaterThan(0)

    const doc = new Y.Doc()
    Y.applyUpdate(doc, row!.ydocBinary)
    expect(doc.getText('content').toString()).toBe('')
  })
})
```

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @collab/server test`
Expected: all passing.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/services apps/server/src/routes apps/server/src/app.ts apps/server/tests/documents.test.ts
git commit -m "feat(server): POST /api/documents creates empty Y.Doc"
```

---

## Task 7: Image Service + POST /api/images

**Goal:** Accept `multipart/form-data` image uploads, validate MIME and size, store in MinIO, record metadata, return `{ id, url }`.

**Files:**
- Create: `apps/server/src/services/imageService.ts`
- Create: `apps/server/src/routes/images.ts`
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/tests/images.test.ts`

- [ ] **Step 1: Create `apps/server/src/services/imageService.ts`**

```typescript
import { nanoid } from 'nanoid'
import { db } from '../db/client.js'
import { images } from '../db/schema.js'
import type { ObjectStorage } from '../storage/ObjectStorage.js'

export interface UploadInput {
  buffer: Buffer
  mimeType: string
  documentId?: string | null
}

export async function uploadImage(
  storage: ObjectStorage,
  input: UploadInput,
): Promise<{ id: string; url: string }> {
  const id = nanoid()
  const key = `images/${id}`
  await storage.upload(key, input.buffer, input.mimeType)
  await db.insert(images).values({
    id,
    documentId: input.documentId ?? null,
    storageKey: key,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.length,
  })
  return { id, url: storage.publicUrl(id) }
}
```

- [ ] **Step 2: Create `apps/server/src/routes/images.ts`**

```typescript
import type { FastifyInstance } from 'fastify'
import multipart from '@fastify/multipart'
import { config } from '../config.js'
import { uploadImage } from '../services/imageService.js'
import type { ObjectStorage } from '../storage/ObjectStorage.js'

export async function registerImageRoutes(app: FastifyInstance, storage: ObjectStorage) {
  await app.register(multipart, {
    limits: { fileSize: config.maxImageBytes },
  })

  app.post('/api/images', async (req, reply) => {
    const part = await req.file()
    if (!part) {
      return reply.code(400).send({ error: { code: 'NO_FILE', message: 'file field missing' } })
    }
    if (!part.mimetype.startsWith('image/')) {
      return reply
        .code(400)
        .send({ error: { code: 'INVALID_MIME_TYPE', message: `expected image/*, got ${part.mimetype}` } })
    }

    let buffer: Buffer
    try {
      buffer = await part.toBuffer()
    } catch (err: any) {
      if (err?.code === 'FST_FILES_LIMIT' || err?.code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply
          .code(413)
          .send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'image exceeds 10MB' } })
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
}
```

- [ ] **Step 3: Modify `apps/server/src/app.ts`** — wire MinioStorage and image routes

```typescript
import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { MinioStorage } from './storage/MinioStorage.js'

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  const storage = new MinioStorage()
  await storage.ensureBucket()

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)

  return app
}
```

- [ ] **Step 4: Write failing test `apps/server/tests/images.test.ts`**

```typescript
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import FormData from 'form-data'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/client.js'
import { images } from '../src/db/schema.js'
import { eq } from 'drizzle-orm'
import { truncateAll, closeDb } from './helpers.js'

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
      headers: form.getHeaders(),
    })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('INVALID_MIME_TYPE')
  })

  it('stores image and returns id/url', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const res = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: form.getHeaders(),
    })
    expect(res.statusCode).toBe(201)
    const { id, url } = res.json() as { id: string; url: string }
    expect(id).toBeTruthy()
    expect(url).toContain(`/api/images/${id}`)

    const [row] = await db.select().from(images).where(eq(images.id, id))
    expect(row?.mimeType).toBe('image/png')
    expect(row?.sizeBytes).toBe(pngHeader.length)
  })
})
```

- [ ] **Step 5: Install `form-data`**

Run: `pnpm --filter @collab/server add -D form-data`

- [ ] **Step 6: Run tests**

Run: `pnpm --filter @collab/server test`
Expected: all passing including the two image tests.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/services/imageService.ts apps/server/src/routes/images.ts apps/server/src/app.ts apps/server/tests/images.test.ts apps/server/package.json
git commit -m "feat(server): POST /api/images with MIME + size validation"
```

---

## Task 8: Image Serving — GET /api/images/:id

**Goal:** Stream an image's bytes from MinIO given its public id, with the correct `Content-Type`.

**Files:**
- Modify: `apps/server/src/routes/images.ts`
- Modify: `apps/server/tests/images.test.ts`

- [ ] **Step 1: Modify `apps/server/src/routes/images.ts`** — add GET handler (add below the POST handler, inside the same registration function)

```typescript
  app.get<{ Params: { id: string } }>('/api/images/:id', async (req, reply) => {
    const { id } = req.params
    const { db } = await import('../db/client.js')
    const { images } = await import('../db/schema.js')
    const { eq } = await import('drizzle-orm')
    const [row] = await db.select().from(images).where(eq(images.id, id))
    if (!row) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'image not found' } })
    }
    const { body, mimeType } = await storage.getStream(row.storageKey)
    reply.header('content-type', mimeType)
    return reply.send(body)
  })
```

- [ ] **Step 2: Add failing test to `apps/server/tests/images.test.ts`** — append inside the `describe('POST /api/images', ...)` or create a new describe block

```typescript
describe('GET /api/images/:id', () => {
  it('streams stored bytes with correct content-type', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const form = buildForm('file', pngHeader, 'x.png', 'image/png')
    const create = await app.inject({
      method: 'POST',
      url: '/api/images',
      payload: form,
      headers: form.getHeaders(),
    })
    const { id } = create.json() as { id: string }

    const res = await app.inject({ method: 'GET', url: `/api/images/${id}` })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('image/png')
    expect(res.rawPayload).toEqual(pngHeader)
  })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/images/does-not-exist' })
    expect(res.statusCode).toBe(404)
  })
})
```

- [ ] **Step 3: Run tests**

Run: `pnpm --filter @collab/server test`
Expected: all image tests passing.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/routes/images.ts apps/server/tests/images.test.ts
git commit -m "feat(server): GET /api/images/:id streams object from MinIO"
```

---

## Task 9: DocumentManager — Load, Reuse, Release Y.Docs

**Goal:** In-memory registry of Y.Docs keyed by `docId`. First access loads from DB; subsequent access reuses; releases after a grace period with zero subscribers.

**Files:**
- Create: `apps/server/src/ws/DocumentManager.ts`
- Create: `apps/server/tests/documentManager.test.ts`

- [ ] **Step 1: Create `apps/server/src/ws/DocumentManager.ts`**

```typescript
import * as Y from 'yjs'
import { loadDocumentBinary, saveDocumentBinary } from '../services/documentService.js'
import { config } from '../config.js'

interface Entry {
  doc: Y.Doc
  subscribers: number
  releaseTimer: NodeJS.Timeout | null
  saveTimer: NodeJS.Timeout | null
  dirty: boolean
}

export class DocumentManager {
  private entries = new Map<string, Entry>()

  async acquire(docId: string): Promise<Y.Doc | null> {
    let entry = this.entries.get(docId)
    if (!entry) {
      const binary = await loadDocumentBinary(docId)
      if (!binary) return null
      const doc = new Y.Doc()
      Y.applyUpdate(doc, binary)
      entry = { doc, subscribers: 0, releaseTimer: null, saveTimer: null, dirty: false }
      this.entries.set(docId, entry)
      this.attachAutoSave(docId, entry)
    }
    if (entry.releaseTimer) {
      clearTimeout(entry.releaseTimer)
      entry.releaseTimer = null
    }
    entry.subscribers += 1
    return entry.doc
  }

  release(docId: string): void {
    const entry = this.entries.get(docId)
    if (!entry) return
    entry.subscribers = Math.max(0, entry.subscribers - 1)
    if (entry.subscribers === 0) {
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
    entry.saveTimer = null
    const binary = Buffer.from(Y.encodeStateAsUpdate(entry.doc))
    try {
      await saveDocumentBinary(docId, binary)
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

  // Test-only accessor
  _internalGet(docId: string) {
    return this.entries.get(docId)
  }
}
```

- [ ] **Step 2: Write failing test `apps/server/tests/documentManager.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { DocumentManager } from '../src/ws/DocumentManager.js'
import { createDocument } from '../src/services/documentService.js'
import { loadDocumentBinary } from '../src/services/documentService.js'
import * as Y from 'yjs'
import { truncateAll, closeDb } from './helpers.js'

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
    const { id } = await createDocument()
    const mgr = new DocumentManager()
    const doc1 = await mgr.acquire(id)
    const doc2 = await mgr.acquire(id)
    expect(doc1).toBe(doc2)
  })

  it('debounced autosave persists edits to DB', async () => {
    const { id } = await createDocument()
    const mgr = new DocumentManager()
    const doc = (await mgr.acquire(id))!
    doc.getText('content').insert(0, 'Hello')

    await new Promise((r) => setTimeout(r, 2500))

    const binary = await loadDocumentBinary(id)
    const restored = new Y.Doc()
    Y.applyUpdate(restored, binary!)
    expect(restored.getText('content').toString()).toBe('Hello')
  })
})
```

- [ ] **Step 3: Run tests**

Run: `pnpm --filter @collab/server test documentManager`
Expected: 3 passing.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/ws/DocumentManager.ts apps/server/tests/documentManager.test.ts
git commit -m "feat(server): DocumentManager with debounced autosave"
```

---

## Task 10: Graceful Shutdown Flush

**Goal:** On `SIGINT`/`SIGTERM`, flush all in-memory Y.Docs to DB before the process exits.

**Files:**
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/src/shutdown.ts`
- Modify: `apps/server/src/index.ts`

- [ ] **Step 1: Modify `apps/server/src/app.ts`** — expose DocumentManager on the app

```typescript
import Fastify from 'fastify'
import cors from '@fastify/cors'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { MinioStorage } from './storage/MinioStorage.js'
import { DocumentManager } from './ws/DocumentManager.js'

declare module 'fastify' {
  interface FastifyInstance {
    documentManager: DocumentManager
  }
}

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })

  const storage = new MinioStorage()
  await storage.ensureBucket()

  const documentManager = new DocumentManager()
  app.decorate('documentManager', documentManager)

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)

  return app
}
```

- [ ] **Step 2: Create `apps/server/src/shutdown.ts`**

```typescript
import type { FastifyInstance } from 'fastify'

export function installShutdownHooks(app: FastifyInstance) {
  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down')
    try {
      await app.documentManager.flushAll()
    } finally {
      await app.close()
      process.exit(0)
    }
  }
  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}
```

- [ ] **Step 3: Modify `apps/server/src/index.ts`**

```typescript
import { buildApp } from './app.js'
import { config } from './config.js'
import { installShutdownHooks } from './shutdown.js'

const app = await buildApp()
installShutdownHooks(app)

app.listen({ port: config.port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exit(1)
})
```

- [ ] **Step 4: Typecheck**

Run: `pnpm --filter @collab/server typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/app.ts apps/server/src/shutdown.ts apps/server/src/index.ts
git commit -m "feat(server): graceful shutdown flushes Y.Docs to DB"
```

---

## Task 11: WebSocket Handler — /yjs/:docId

**Goal:** Wire `@fastify/websocket`, implement the Y.js sync + awareness protocol over WS, broadcast updates, hook DocumentManager for autosave. Integration test performs a two-client round trip using a real `y-websocket` client.

**Files:**
- Create: `apps/server/src/ws/yjsHandler.ts`
- Modify: `apps/server/src/app.ts`
- Create: `apps/server/tests/yjs-roundtrip.test.ts`

- [ ] **Step 1: Create `apps/server/src/ws/yjsHandler.ts`**

```typescript
import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import * as Y from 'yjs'
import * as syncProtocol from 'y-protocols/sync'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import { DocumentManager } from './DocumentManager.js'

const MESSAGE_SYNC = 0
const MESSAGE_AWARENESS = 1

interface Room {
  doc: Y.Doc
  awareness: awarenessProtocol.Awareness
  sockets: Set<WebSocket>
}

const rooms = new Map<string, Room>()

async function getRoom(mgr: DocumentManager, docId: string): Promise<Room | null> {
  if (rooms.has(docId)) return rooms.get(docId)!
  const doc = await mgr.acquire(docId)
  if (!doc) return null
  const awareness = new awarenessProtocol.Awareness(doc)
  const room: Room = { doc, awareness, sockets: new Set() }
  rooms.set(docId, room)

  doc.on('update', (update: Uint8Array, origin: unknown) => {
    const encoder = encoding.createEncoder()
    encoding.writeVarUint(encoder, MESSAGE_SYNC)
    syncProtocol.writeUpdate(encoder, update)
    const msg = encoding.toUint8Array(encoder)
    for (const ws of room.sockets) {
      if (ws !== origin) safeSend(ws, msg)
    }
  })

  awareness.on(
    'update',
    (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const changed = added.concat(updated, removed)
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS)
      encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changed))
      const msg = encoding.toUint8Array(encoder)
      for (const ws of room.sockets) {
        if (ws !== origin) safeSend(ws, msg)
      }
    },
  )

  return room
}

function safeSend(ws: WebSocket, data: Uint8Array) {
  if (ws.readyState === ws.OPEN) ws.send(data)
}

export async function registerYjsHandler(app: FastifyInstance, mgr: DocumentManager) {
  app.get<{ Params: { docId: string } }>(
    '/yjs/:docId',
    { websocket: true },
    async (socket, req) => {
      const { docId } = req.params
      const room = await getRoom(mgr, docId)
      if (!room) {
        socket.close(1008, 'document not found')
        return
      }

      room.sockets.add(socket)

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
        room.sockets.delete(socket)
        awarenessProtocol.removeAwarenessStates(room.awareness, [room.doc.clientID], null)
        if (room.sockets.size === 0) {
          rooms.delete(docId)
          mgr.release(docId)
        }
      })
    },
  )
}
```

- [ ] **Step 2: Modify `apps/server/src/app.ts`** — register `@fastify/websocket` and the Y.js handler

```typescript
import Fastify from 'fastify'
import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import { registerDocumentRoutes } from './routes/documents.js'
import { registerImageRoutes } from './routes/images.js'
import { MinioStorage } from './storage/MinioStorage.js'
import { DocumentManager } from './ws/DocumentManager.js'
import { registerYjsHandler } from './ws/yjsHandler.js'

declare module 'fastify' {
  interface FastifyInstance {
    documentManager: DocumentManager
  }
}

export async function buildApp() {
  const app = Fastify({ logger: true })
  await app.register(cors, { origin: true })
  await app.register(websocket)

  const storage = new MinioStorage()
  await storage.ensureBucket()

  const documentManager = new DocumentManager()
  app.decorate('documentManager', documentManager)

  app.get('/healthz', async () => ({ ok: true }))
  await registerDocumentRoutes(app)
  await registerImageRoutes(app, storage)
  await registerYjsHandler(app, documentManager)

  return app
}
```

- [ ] **Step 3: Write failing test `apps/server/tests/yjs-roundtrip.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterAll, beforeAll } from 'vitest'
import type { FastifyInstance } from 'fastify'
import * as Y from 'yjs'
// eslint-disable-next-line @typescript-eslint/no-var-requires
import { WebsocketProvider } from 'y-websocket'
import { WebSocket } from 'ws'
import { buildApp } from '../src/app.js'
import { createDocument } from '../src/services/documentService.js'
import { truncateAll, closeDb } from './helpers.js'

;(globalThis as any).WebSocket = WebSocket

let app: FastifyInstance
let baseUrl: string

beforeAll(async () => {
  app = await buildApp()
  const addr = await app.listen({ port: 0, host: '127.0.0.1' })
  baseUrl = addr.replace('http', 'ws')
})
beforeEach(async () => {
  await truncateAll()
})
afterAll(async () => {
  await app.close()
  await closeDb()
})

function connect(docId: string, doc: Y.Doc) {
  return new WebsocketProvider(baseUrl + '/yjs', docId, doc, {
    connect: true,
    WebSocketPolyfill: WebSocket as any,
    params: {},
  })
}

async function waitFor(condition: () => boolean, timeoutMs = 5000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}

describe('Y.js round-trip over WebSocket', () => {
  it('propagates edits from A to B', async () => {
    const { id } = await createDocument()

    const docA = new Y.Doc()
    const docB = new Y.Doc()
    const provA = connect(id, docA)
    const provB = connect(id, docB)

    await waitFor(() => provA.wsconnected && provB.wsconnected)

    docA.getText('content').insert(0, 'Hello')

    await waitFor(() => docB.getText('content').toString() === 'Hello')
    expect(docB.getText('content').toString()).toBe('Hello')

    provA.destroy()
    provB.destroy()
  })
})
```

- [ ] **Step 4: Install `ws` + `y-websocket` for tests**

Run: `pnpm --filter @collab/server add -D y-websocket`
Note: `ws` is already listed.

- [ ] **Step 5: Run test**

Run: `pnpm --filter @collab/server test yjs-roundtrip`
Expected: passing.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/ws/yjsHandler.ts apps/server/src/app.ts apps/server/tests/yjs-roundtrip.test.ts apps/server/package.json
git commit -m "feat(server): WebSocket Y.js sync + awareness protocol"
```

---

## Task 12: Global Error Handler

**Goal:** Standardize unknown errors to `{ error: { code, message } }` with status 500; map known validation errors consistently.

**Files:**
- Create: `apps/server/src/errors.ts`
- Modify: `apps/server/src/app.ts`

- [ ] **Step 1: Create `apps/server/src/errors.ts`**

```typescript
import type { FastifyInstance } from 'fastify'

export class HttpError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message)
  }
}

export function installErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
    }
    if ((err as any).statusCode === 413) {
      return reply
        .code(413)
        .send({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'request body too large' } })
    }
    app.log.error({ err }, 'unhandled error')
    return reply
      .code(500)
      .send({ error: { code: 'INTERNAL', message: 'internal server error' } })
  })
}
```

- [ ] **Step 2: Modify `apps/server/src/app.ts`** — register the error handler after plugins

```typescript
// inside buildApp(), immediately after app.register(cors) and websocket
import { installErrorHandler } from './errors.js'
...
installErrorHandler(app)
```

- [ ] **Step 3: Run all tests**

Run: `pnpm --filter @collab/server test`
Expected: every earlier suite still passes.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/errors.ts apps/server/src/app.ts
git commit -m "feat(server): global error handler with typed HttpError"
```

---

## Task 13: Web Scaffold (Vite + React + React Router + Vitest)

**Goal:** Create `apps/web` with a minimal running Vite app, routing, and Vitest. Displays a placeholder home page.

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/tsconfig.node.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/vitest.config.ts`
- Create: `apps/web/index.html`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/App.tsx`
- Create: `apps/web/src/pages/HomePage.tsx`
- Create: `apps/web/src/styles.css`

- [ ] **Step 1: Create `apps/web/package.json`**

```json
{
  "name": "@collab/web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "typecheck": "tsc --noEmit -p tsconfig.json"
  },
  "dependencies": {
    "@collab/shared": "workspace:*",
    "@tiptap/extension-collaboration": "^2.8.0",
    "@tiptap/extension-collaboration-cursor": "^2.8.0",
    "@tiptap/extension-image": "^2.8.0",
    "@tiptap/extension-link": "^2.8.0",
    "@tiptap/extension-table": "^2.8.0",
    "@tiptap/extension-table-cell": "^2.8.0",
    "@tiptap/extension-table-header": "^2.8.0",
    "@tiptap/extension-table-row": "^2.8.0",
    "@tiptap/react": "^2.8.0",
    "@tiptap/starter-kit": "^2.8.0",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.26.0",
    "yjs": "^13.6.20",
    "y-websocket": "^2.0.4"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.5.0",
    "@testing-library/react": "^16.0.1",
    "@types/react": "^18.3.3",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.1",
    "jsdom": "^25.0.0",
    "typescript": "^5.5.0",
    "vite": "^5.4.0",
    "vitest": "^2.1.1"
  }
}
```

- [ ] **Step 2: Create `apps/web/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "types": ["vite/client"],
    "noEmit": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create `apps/web/tsconfig.node.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "composite": true,
    "types": ["node"]
  },
  "include": ["vite.config.ts"]
}
```

- [ ] **Step 4: Create `apps/web/vite.config.ts`**

```typescript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
})
```

- [ ] **Step 5: Create `apps/web/vitest.config.ts`**

```typescript
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', globals: false, setupFiles: [] },
})
```

- [ ] **Step 6: Create `apps/web/index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Collaborate Editor</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 7: Create `apps/web/src/main.tsx`**

```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.js'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
```

- [ ] **Step 8: Create `apps/web/src/App.tsx`**

```tsx
import { Routes, Route } from 'react-router-dom'
import HomePage from './pages/HomePage.js'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
    </Routes>
  )
}
```

- [ ] **Step 9: Create `apps/web/src/pages/HomePage.tsx`**

```tsx
export default function HomePage() {
  return (
    <main>
      <h1>Collaborate Editor</h1>
    </main>
  )
}
```

- [ ] **Step 10: Create `apps/web/src/styles.css`**

```css
body { font-family: -apple-system, system-ui, sans-serif; margin: 0; }
main { max-width: 900px; margin: 24px auto; padding: 0 16px; }
```

- [ ] **Step 11: Install and verify dev server**

Run: `pnpm install`
Run: `pnpm --filter @collab/web dev`
Expected: Vite serves at `http://localhost:5173` and the page shows "Collaborate Editor". Stop with Ctrl+C.

- [ ] **Step 12: Commit**

```bash
git add apps/web
git commit -m "feat(web): Vite + React + Router scaffold"
```

---

## Task 14: User Module (color + useUser + NamePrompt)

**Goal:** Stable name→color hash; `useUser` hook persisting to `localStorage`; `NamePrompt` modal for first visit.

**Files:**
- Create: `apps/web/src/user/color.ts`
- Create: `apps/web/src/user/useUser.ts`
- Create: `apps/web/src/user/NamePrompt.tsx`
- Create: `apps/web/src/user/color.test.ts`

- [ ] **Step 1: Create `apps/web/src/user/color.ts`**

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

- [ ] **Step 2: Write failing test `apps/web/src/user/color.test.ts`**

```typescript
import { describe, it, expect } from 'vitest'
import { colorForName } from './color.js'

describe('colorForName', () => {
  it('is stable for the same name', () => {
    expect(colorForName('jheehg')).toBe(colorForName('jheehg'))
  })
  it('returns a hex color', () => {
    expect(colorForName('alice')).toMatch(/^#[0-9a-f]{6}$/i)
  })
  it('handles empty string', () => {
    expect(colorForName('')).toMatch(/^#[0-9a-f]{6}$/i)
  })
})
```

- [ ] **Step 3: Create `apps/web/src/user/useUser.ts`**

```typescript
import { useEffect, useState } from 'react'
import { nanoid } from 'nanoid'
import { colorForName } from './color.js'

const KEY = 'collab:user'

export interface UserIdentity {
  id: string
  name: string
  color: string
}

function load(): UserIdentity | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as UserIdentity
    return parsed.id && parsed.name ? parsed : null
  } catch {
    return null
  }
}

export function useUser() {
  const [user, setUser] = useState<UserIdentity | null>(() => load())

  const save = (name: string) => {
    const next: UserIdentity = {
      id: user?.id ?? nanoid(),
      name,
      color: colorForName(name),
    }
    localStorage.setItem(KEY, JSON.stringify(next))
    setUser(next)
  }

  useEffect(() => {
    if (user) localStorage.setItem(KEY, JSON.stringify(user))
  }, [user])

  return { user, save }
}
```

- [ ] **Step 4: Create `apps/web/src/user/NamePrompt.tsx`**

```tsx
import { useState } from 'react'

interface Props {
  onSubmit: (name: string) => void
}

export default function NamePrompt({ onSubmit }: Props) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const trimmed = value.trim()
    if (trimmed.length < 1 || trimmed.length > 30) {
      setError('이름은 1–30자여야 합니다.')
      return
    }
    onSubmit(trimmed)
  }

  return (
    <div role="dialog" aria-label="이름 입력"
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div style={{ background: 'white', padding: 24, borderRadius: 8, minWidth: 320 }}>
        <h2>이름을 입력하세요</h2>
        <input
          autoFocus value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
          style={{ width: '100%', padding: 8, fontSize: 16 }}
        />
        {error && <p style={{ color: 'red' }}>{error}</p>}
        <button onClick={submit} style={{ marginTop: 12 }}>시작</button>
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Run tests**

Run: `pnpm --filter @collab/web test`
Expected: 3 passing color tests.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/user
git commit -m "feat(web): user identity with color hashing and name prompt"
```

---

## Task 15: API Client

**Goal:** Typed fetch wrapper for the three endpoints used by the web app.

**Files:**
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/lib/env.ts`

- [ ] **Step 1: Create `apps/web/src/lib/env.ts`**

```typescript
export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:3000'
export const WS_BASE = import.meta.env.VITE_WS_BASE ?? 'ws://localhost:3000'
```

- [ ] **Step 2: Create `apps/web/src/lib/api.ts`**

```typescript
import type { CreateDocumentResponse, UploadImageResponse, ErrorResponse } from '@collab/shared'
import { API_BASE } from './env.js'

async function parseOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let code = 'HTTP_' + res.status
    let message = res.statusText
    try {
      const body = (await res.json()) as ErrorResponse
      code = body.error.code
      message = body.error.message
    } catch {}
    const err = new Error(message)
    ;(err as any).code = code
    throw err
  }
  return (await res.json()) as T
}

export async function createDocument(): Promise<CreateDocumentResponse> {
  return parseOrThrow(await fetch(`${API_BASE}/api/documents`, { method: 'POST' }))
}

export async function uploadImage(file: File, documentId: string): Promise<UploadImageResponse> {
  const form = new FormData()
  form.append('documentId', documentId)
  form.append('file', file)
  return parseOrThrow(
    await fetch(`${API_BASE}/api/images`, { method: 'POST', body: form }),
  )
}
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @collab/web typecheck`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib
git commit -m "feat(web): typed API client for documents and images"
```

---

## Task 16: HomePage — Create and Navigate

**Goal:** Replace placeholder `HomePage` with a button that calls `createDocument()` and navigates to `/doc/:id`. Show the name prompt before allowing creation if the user has no name.

**Files:**
- Modify: `apps/web/src/pages/HomePage.tsx`
- Modify: `apps/web/src/App.tsx`
- Create: `apps/web/src/pages/DocumentPage.tsx` (placeholder only for now)

- [ ] **Step 1: Create placeholder `apps/web/src/pages/DocumentPage.tsx`**

```tsx
import { useParams } from 'react-router-dom'

export default function DocumentPage() {
  const { docId } = useParams()
  return <main><h1>Document: {docId}</h1></main>
}
```

- [ ] **Step 2: Modify `apps/web/src/App.tsx`**

```tsx
import { Routes, Route } from 'react-router-dom'
import HomePage from './pages/HomePage.js'
import DocumentPage from './pages/DocumentPage.js'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/doc/:docId" element={<DocumentPage />} />
    </Routes>
  )
}
```

- [ ] **Step 3: Modify `apps/web/src/pages/HomePage.tsx`**

```tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUser } from '../user/useUser.js'
import NamePrompt from '../user/NamePrompt.js'
import { createDocument } from '../lib/api.js'

export default function HomePage() {
  const { user, save } = useUser()
  const [showPrompt, setShowPrompt] = useState(false)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  const handleNew = async () => {
    if (!user) {
      setShowPrompt(true)
      return
    }
    setBusy(true)
    try {
      const { id } = await createDocument()
      navigate(`/doc/${id}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <h1>Collaborate Editor</h1>
      {user && <p>환영합니다, <strong style={{ color: user.color }}>{user.name}</strong>.</p>}
      <button onClick={handleNew} disabled={busy}>
        {busy ? '생성 중…' : '새 문서 만들기'}
      </button>
      {showPrompt && (
        <NamePrompt
          onSubmit={(name) => {
            save(name)
            setShowPrompt(false)
          }}
        />
      )}
    </main>
  )
}
```

- [ ] **Step 4: Manual verification**

Run: server and web in two terminals:
- `pnpm --filter @collab/server dev`
- `pnpm --filter @collab/web dev`

Open `http://localhost:5173`. Click "새 문서 만들기". On first visit, enter a name; on second click a document is created and URL becomes `/doc/<nanoid>`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/App.tsx apps/web/src/pages/HomePage.tsx apps/web/src/pages/DocumentPage.tsx
git commit -m "feat(web): home page creates document and navigates"
```

---

## Task 17: Collaboration Hooks (useYDoc, useProvider, useAwareness)

**Goal:** Three small hooks that own the lifecycle of a Y.Doc, its WebSocket provider, and awareness fields, scoped to the current document route.

**Files:**
- Create: `apps/web/src/collab/useYDoc.ts`
- Create: `apps/web/src/collab/useProvider.ts`
- Create: `apps/web/src/collab/useAwareness.ts`

- [ ] **Step 1: Create `apps/web/src/collab/useYDoc.ts`**

```typescript
import { useEffect, useState } from 'react'
import * as Y from 'yjs'

export function useYDoc(docId: string): Y.Doc {
  const [doc] = useState(() => new Y.Doc())

  useEffect(() => {
    return () => doc.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  return doc
}
```

- [ ] **Step 2: Create `apps/web/src/collab/useProvider.ts`**

```typescript
import { useEffect, useState } from 'react'
import * as Y from 'yjs'
import { WebsocketProvider } from 'y-websocket'
import { WS_BASE } from '../lib/env.js'

export function useProvider(docId: string, doc: Y.Doc): WebsocketProvider | null {
  const [provider, setProvider] = useState<WebsocketProvider | null>(null)

  useEffect(() => {
    const p = new WebsocketProvider(`${WS_BASE}/yjs`, docId, doc, { connect: true })
    setProvider(p)
    return () => {
      p.destroy()
      setProvider(null)
    }
  }, [docId, doc])

  return provider
}
```

- [ ] **Step 3: Create `apps/web/src/collab/useAwareness.ts`**

```typescript
import { useEffect } from 'react'
import type { WebsocketProvider } from 'y-websocket'
import type { UserIdentity } from '../user/useUser.js'

export function useAwareness(provider: WebsocketProvider | null, user: UserIdentity | null) {
  useEffect(() => {
    if (!provider || !user) return
    provider.awareness.setLocalStateField('user', {
      id: user.id,
      name: user.name,
      color: user.color,
    })
    return () => {
      provider.awareness.setLocalStateField('user', null)
    }
  }, [provider, user?.id, user?.name, user?.color])
}
```

- [ ] **Step 4: Typecheck**

Run: `pnpm --filter @collab/web typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/collab
git commit -m "feat(web): collab hooks for Y.Doc, provider, awareness"
```

---

## Task 18: Editor Component and Extensions

**Goal:** TipTap editor wired to the injected `ydoc` and `awareness`, with StarterKit + Link + Image + Table + Collaboration + CollaborationCursor.

**Files:**
- Create: `apps/web/src/editor/extensions.ts`
- Create: `apps/web/src/editor/Editor.tsx`

- [ ] **Step 1: Create `apps/web/src/editor/extensions.ts`**

```typescript
import StarterKit from '@tiptap/starter-kit'
import Link from '@tiptap/extension-link'
import Image from '@tiptap/extension-image'
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCursor from '@tiptap/extension-collaboration-cursor'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'

interface Options {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
}

export function buildExtensions({ ydoc, awareness, user }: Options) {
  return [
    StarterKit.configure({ history: false }),
    Link.configure({ openOnClick: false }),
    Image,
    Table.configure({ resizable: true }),
    TableRow,
    TableCell,
    TableHeader,
    Collaboration.configure({ document: ydoc }),
    CollaborationCursor.configure({ provider: { awareness } as any, user }),
  ]
}
```

- [ ] **Step 2: Create `apps/web/src/editor/Editor.tsx`**

```tsx
import { useEditor, EditorContent } from '@tiptap/react'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import { buildExtensions } from './extensions.js'

interface Props {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
}

export default function Editor({ ydoc, awareness, user }: Props) {
  const editor = useEditor({
    extensions: buildExtensions({ ydoc, awareness, user }),
  })
  return <EditorContent editor={editor} />
}
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @collab/web typecheck`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/editor
git commit -m "feat(web): TipTap editor with collaboration extensions"
```

---

## Task 19: DocumentPage — Full Wiring

**Goal:** Real DocumentPage that loads the name prompt if needed, creates Y.Doc + provider + awareness, and renders the editor with a connection status banner.

**Files:**
- Modify: `apps/web/src/pages/DocumentPage.tsx`

- [ ] **Step 1: Replace `apps/web/src/pages/DocumentPage.tsx`**

```tsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useUser } from '../user/useUser.js'
import NamePrompt from '../user/NamePrompt.js'
import { useYDoc } from '../collab/useYDoc.js'
import { useProvider } from '../collab/useProvider.js'
import { useAwareness } from '../collab/useAwareness.js'
import Editor from '../editor/Editor.js'

export default function DocumentPage() {
  const { docId } = useParams<{ docId: string }>()
  const { user, save } = useUser()
  const [connected, setConnected] = useState(false)
  const [notFound, setNotFound] = useState(false)

  const doc = useYDoc(docId!)
  const provider = useProvider(docId!, doc)
  useAwareness(provider, user)

  useEffect(() => {
    if (!provider) return
    const onStatus = ({ status }: { status: string }) => setConnected(status === 'connected')
    const onClose = (e: { code?: number }) => {
      if (e?.code === 1008) setNotFound(true)
    }
    provider.on('status', onStatus)
    provider.on('connection-close', onClose)
    return () => {
      provider.off('status', onStatus)
      provider.off('connection-close', onClose)
    }
  }, [provider])

  if (!user) return <NamePrompt onSubmit={save} />
  if (notFound) return <main><h1>문서를 찾을 수 없습니다.</h1></main>

  return (
    <main>
      <header style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h1 style={{ margin: 0 }}>문서 {docId}</h1>
        <span style={{ fontSize: 12, color: connected ? 'green' : 'orange' }}>
          {connected ? '● 연결됨' : '● 연결 중…'}
        </span>
        <span style={{ marginLeft: 'auto', color: user.color }}>{user.name}</span>
      </header>
      {provider && <Editor ydoc={doc} awareness={provider.awareness} user={user} />}
    </main>
  )
}
```

- [ ] **Step 2: Manual verification**

With server and web both running, open two browsers (or two incognito windows) at the same `/doc/<id>`. Type in one; the other should show the text live, with the other user's cursor + name visible.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/pages/DocumentPage.tsx
git commit -m "feat(web): document page with live collaboration"
```

---

## Task 20: Toolbar

**Goal:** Minimal toolbar above the editor: Bold, Italic, H1, H2, Bulleted list, Link, Insert Table, Insert Image (from URL for now — file upload comes in Task 21).

**Files:**
- Create: `apps/web/src/editor/Toolbar.tsx`
- Modify: `apps/web/src/editor/Editor.tsx`

- [ ] **Step 1: Create `apps/web/src/editor/Toolbar.tsx`**

```tsx
import type { Editor } from '@tiptap/react'

interface Props {
  editor: Editor | null
}

export default function Toolbar({ editor }: Props) {
  if (!editor) return null

  const btn = (label: string, action: () => void, active?: boolean) => (
    <button
      onClick={action}
      style={{
        fontWeight: active ? 'bold' : 'normal',
        background: active ? '#eee' : 'transparent',
      }}
    >
      {label}
    </button>
  )

  const promptUrl = (label: string) => {
    const url = window.prompt(`${label} URL`)
    return url?.trim() || null
  }

  return (
    <div style={{ display: 'flex', gap: 4, padding: '8px 0', flexWrap: 'wrap' }}>
      {btn('B', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
      {btn('I', () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'))}
      {btn('H1', () => editor.chain().focus().toggleHeading({ level: 1 }).run(), editor.isActive('heading', { level: 1 }))}
      {btn('H2', () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 }))}
      {btn('• List', () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList'))}
      {btn('🔗 Link', () => {
        const href = promptUrl('Link')
        if (href) editor.chain().focus().setLink({ href }).run()
      })}
      {btn('⊞ Table', () =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      )}
      {btn('🖼 Image', () => {
        const src = promptUrl('Image')
        if (src) editor.chain().focus().setImage({ src }).run()
      })}
    </div>
  )
}
```

- [ ] **Step 2: Modify `apps/web/src/editor/Editor.tsx`** — render the toolbar

```tsx
import { useEditor, EditorContent } from '@tiptap/react'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import { buildExtensions } from './extensions.js'
import Toolbar from './Toolbar.js'

interface Props {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
}

export default function Editor({ ydoc, awareness, user }: Props) {
  const editor = useEditor({
    extensions: buildExtensions({ ydoc, awareness, user }),
  })
  return (
    <>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </>
  )
}
```

- [ ] **Step 3: Manual verification**

Reload the document page; the toolbar buttons apply formatting and insert a 3x3 table.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/editor/Toolbar.tsx apps/web/src/editor/Editor.tsx
git commit -m "feat(web): editor toolbar with basic formatting and table/image insert"
```

---

## Task 21: Image Upload Integration

**Goal:** Intercept paste/drop of images in the editor, upload via `POST /api/images`, then insert an `<img>` with the returned URL.

**Files:**
- Create: `apps/web/src/editor/ImageUploadHandler.ts`
- Modify: `apps/web/src/editor/Editor.tsx`

- [ ] **Step 1: Create `apps/web/src/editor/ImageUploadHandler.ts`**

```typescript
import type { Editor } from '@tiptap/react'
import { uploadImage } from '../lib/api.js'

export function wireImageUpload(editor: Editor, docId: string) {
  const handleFiles = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue
      try {
        const { url } = await uploadImage(file, docId)
        editor.chain().focus().setImage({ src: url }).run()
      } catch (err) {
        console.error('image upload failed', err)
        window.alert('이미지 업로드 실패')
      }
    }
  }

  editor.view.dom.addEventListener('paste', (event) => {
    const items = (event as ClipboardEvent).clipboardData?.files
    if (items && items.length > 0) {
      event.preventDefault()
      void handleFiles(items)
    }
  })

  editor.view.dom.addEventListener('drop', (event) => {
    const files = (event as DragEvent).dataTransfer?.files
    if (files && files.length > 0) {
      event.preventDefault()
      void handleFiles(files)
    }
  })
}
```

- [ ] **Step 2: Modify `apps/web/src/editor/Editor.tsx`** — wire the uploader

```tsx
import { useEditor, EditorContent } from '@tiptap/react'
import { useEffect } from 'react'
import type * as Y from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import { buildExtensions } from './extensions.js'
import Toolbar from './Toolbar.js'
import { wireImageUpload } from './ImageUploadHandler.js'

interface Props {
  ydoc: Y.Doc
  awareness: Awareness
  user: { name: string; color: string }
  docId: string
}

export default function Editor({ ydoc, awareness, user, docId }: Props) {
  const editor = useEditor({
    extensions: buildExtensions({ ydoc, awareness, user }),
  })

  useEffect(() => {
    if (!editor) return
    wireImageUpload(editor, docId)
  }, [editor, docId])

  return (
    <>
      <Toolbar editor={editor} />
      <EditorContent editor={editor} />
    </>
  )
}
```

- [ ] **Step 3: Modify `apps/web/src/pages/DocumentPage.tsx`** — pass `docId` prop

Find the `<Editor ydoc={doc} awareness={provider.awareness} user={user} />` line and replace with:

```tsx
<Editor ydoc={doc} awareness={provider.awareness} user={user} docId={docId!} />
```

- [ ] **Step 4: Manual verification**

In a document page, drag a small PNG onto the editor. It uploads, then appears as an `<img>` referencing `/api/images/<id>`. Confirm the image is visible in a second browser on the same document.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/editor/ImageUploadHandler.ts apps/web/src/editor/Editor.tsx apps/web/src/pages/DocumentPage.tsx
git commit -m "feat(web): paste/drop image upload through editor"
```

---

## Task 22 (Optional): Playwright E2E Smoke Test

**Goal:** One end-to-end test that opens the app in two browser contexts, creates a document in one, visits it in both, types in one, and asserts propagation to the other.

**Files:**
- Create: `e2e/package.json`
- Create: `e2e/playwright.config.ts`
- Create: `e2e/tests/collab.spec.ts`

Skip this task if you prefer to manually verify.

- [ ] **Step 1: Create `e2e/package.json`**

```json
{
  "name": "@collab/e2e",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "playwright test"
  },
  "devDependencies": {
    "@playwright/test": "^1.48.0"
  }
}
```

- [ ] **Step 2: Install Playwright**

Run: `pnpm install`
Run: `pnpm --filter @collab/e2e exec playwright install chromium`

- [ ] **Step 3: Create `e2e/playwright.config.ts`**

```typescript
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:5173' },
})
```

- [ ] **Step 4: Create `e2e/tests/collab.spec.ts`**

```typescript
import { test, expect } from '@playwright/test'

test('two users see each other edits', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  await pageA.goto('/')
  await pageA.getByRole('button', { name: /새 문서/ }).click()
  await pageA.getByRole('textbox').fill('Alice')
  await pageA.getByRole('button', { name: '시작' }).click()
  await pageA.getByRole('button', { name: /새 문서/ }).click()
  await pageA.waitForURL(/\/doc\//)

  const url = pageA.url()
  await pageB.goto(url)
  await pageB.getByRole('textbox').fill('Bob')
  await pageB.getByRole('button', { name: '시작' }).click()

  await pageA.locator('.ProseMirror').click()
  await pageA.keyboard.type('Hello from Alice')

  await expect(pageB.locator('.ProseMirror')).toContainText('Hello from Alice', { timeout: 10_000 })
})
```

- [ ] **Step 5: Run the E2E test**

With server and web running (`pnpm dev` in root):
Run: `pnpm --filter @collab/e2e test`
Expected: 1 passing test.

- [ ] **Step 6: Commit**

```bash
git add e2e
git commit -m "test(e2e): Playwright two-user collaboration smoke"
```

---

## Self-Review Checklist (done after writing this plan)

- **Spec coverage:** Requirements 1 (cursor display), 2 (conflict-free), 3 (frontend/backend split), 4 (persistence) map to Tasks 11+17+19 (awareness/cursors), 9+11+17 (Y.js CRDT), 1+13 (split), 9+10 (debounce save + shutdown flush). Image storage abstraction → Task 5. All spec sections 1–10 are covered.
- **Placeholder scan:** No TBD/TODO. Every code step contains concrete code. Error-handling tasks (12) specify actual handler logic, not "add appropriate error handling".
- **Type consistency:** `DocumentManager.acquire/release/flushAll` used consistently across Tasks 9, 10, 11. `ObjectStorage` interface methods (`ensureBucket/upload/getStream/publicUrl`) used identically in Tasks 5, 7, 8. Shared types (`CreateDocumentResponse`, `UploadImageResponse`, `ErrorResponse`) consumed by web API client (Task 15) match server responses (Tasks 6, 7, 8).
- **Open spec questions** (from spec §10): debounce window committed to 2s via `config.debounceSaveMs`. Image GET uses streaming (Task 8), not presigned redirect — documented in plan. Max document size: not enforced in Phase 1, consistent with spec.
