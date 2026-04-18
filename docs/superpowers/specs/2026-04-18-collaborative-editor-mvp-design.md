# Collaborative Editor MVP — Design Spec

**Date**: 2026-04-18
**Status**: Phase 1 (MVP) of phased evolution toward a Notion-style service (C-tier ambition)
**Owner**: jheehg

## 1. Purpose and Scope

Build the minimum viable version of a collaborative rich-text editor where multiple users can edit the same document simultaneously with no merge conflicts, see each other's cursors in real time, and have content persisted.

This is Phase 1 of a phased roadmap:

- **Phase 1 (this spec)**: Anonymous multi-user editing of a single document at a time, rich text (bold/italic/heading/link/table/image), auto-save.
- **Phase 2**: Authentication, "my documents" list.
- **Phase 3**: Workspaces, permissions, shared links.
- **Phase 4**: Version history, object storage migration.
- **Phase 5**: Comments, search, notifications.

Out of scope for Phase 1: auth, document list UI, folders, permissions, version history, comments, search.

## 2. Requirements

From the user's original statement:

1. Each connected user's editing location must be visible to others (live cursor/selection display).
2. Two users editing the same region must not cause conflicts (conflict-free merge).
3. Frontend and backend are separated.
4. Editor content is persisted.

Additional clarifications captured during brainstorming:

- Editor style: **rich text WYSIWYG** with bold/italic/heading/link/table/image (not a markdown preview split view).
- Identity: **prompt for a nickname on first visit**, stored in localStorage; color derived by hashing the name.
- Save policy: **automatic save with debounce (~2 seconds)** after the last edit; persist the Y.js binary state.
- Document model: **multi-document**, each document reachable at `/doc/:id`; list/management UI deferred to Phase 2.
- Image storage: **MinIO (S3-compatible) running in Docker** during development; abstracted behind an `ObjectStorage` interface so production can swap to R2/S3/NCP by changing an endpoint.

## 3. Technology Choices

| Layer              | Choice                                                        |
| ------------------ | ------------------------------------------------------------- |
| Frontend framework | React + Vite + TypeScript                                     |
| Editor engine      | TipTap (ProseMirror-based)                                    |
| Collaboration      | Y.js + `y-websocket`                                          |
| TipTap extensions  | StarterKit, Link, Image, Table, Collaboration, CollaborationCursor |
| Backend            | Node.js 22.18 + Fastify + TypeScript                          |
| WebSocket          | `@fastify/websocket` on the same Fastify instance             |
| ORM                | Drizzle ORM                                                   |
| Database           | PostgreSQL (Docker)                                           |
| Object storage     | MinIO (Docker, S3-compatible), AWS SDK v3 client              |
| Monorepo           | pnpm workspace (`apps/web`, `apps/server`, `packages/shared`) |
| Test runner        | Vitest; Playwright for E2E (optional)                         |

## 4. Architecture

### 4.1 High-Level Topology

One Fastify process on a single port serves two protocols, routed by URL path:

- `/api/*` — HTTP (document CRUD, image upload/serve)
- `/yjs/:docId` — WebSocket (Y.js sync and awareness)

PostgreSQL and MinIO run as sibling Docker containers. The application (`apps/web`, `apps/server`) runs on the host via `pnpm dev` for HMR.

```
Browser (React + TipTap + Y.Doc + Awareness)
   │  HTTP /api/*          WebSocket /yjs/:docId
   ▼                       ▼
Fastify server (single process, port 3000)
   │                       │
   ├─ HTTP router          ├─ WebSocket router
   │   └─ services         │   └─ DocumentManager
   │       ├─ Drizzle → PostgreSQL
   │       └─ MinIO SDK → MinIO
```

### 4.2 Key Design Principles

1. **Two protocols, one server.** HTTP for one-shot/file operations; WebSocket for real-time CRDT and awareness. Sharing a port simplifies deployment, CORS, and dev proxying.
2. **Memory is truth, DB is backup.** The authoritative real-time state lives in the server's in-memory `Y.Doc` instance. PostgreSQL stores a binary snapshot for recovery and for bootstrapping new clients. DB writes are debounced to ~2s to minimize I/O.
3. **Infrastructure in Docker, apps on host.** `docker-compose.yml` brings up Postgres and MinIO; application processes run with `pnpm dev` for hot reload.
4. **Awareness is ephemeral.** Cursor positions and user identity are broadcast between clients via Y.js awareness; the server only relays and never persists them.
5. **Storage behind an interface.** `ObjectStorage` abstract interface with a `MinioStorage` implementation; swapping to R2/S3 in a later phase is an endpoint change, not a code rewrite.

### 4.3 Monorepo Layout

```
collaborate-editor/
├── apps/
│   ├── web/               # React + Vite frontend
│   └── server/            # Fastify backend
├── packages/
│   └── shared/            # Shared TypeScript types
├── docker-compose.yml     # postgres + minio
├── pnpm-workspace.yaml
├── package.json           # root scripts
└── .tool-versions         # nodejs 22.18.0
```

## 5. Component Structure

### 5.1 Frontend (`apps/web`)

```
src/
├── pages/
│   ├── HomePage.tsx         # "/" — "New document" button
│   └── DocumentPage.tsx     # "/doc/:id" — editor shell
├── editor/
│   ├── Editor.tsx           # TipTap editor; accepts injected ydoc/awareness/user
│   ├── extensions.ts        # StarterKit, Link, Image, Table, Collaboration, CollaborationCursor
│   ├── Toolbar.tsx          # formatting toolbar
│   └── ImageUploadHandler.ts # paste/drop → POST /api/images → insert <img>
├── collab/
│   ├── useYDoc.ts           # Y.Doc lifecycle hook
│   ├── useProvider.ts       # WebsocketProvider connect/disconnect
│   └── useAwareness.ts      # Awareness fields (cursor, user)
├── user/
│   ├── NamePrompt.tsx       # first-visit modal
│   ├── useUser.ts           # localStorage-backed user
│   └── color.ts             # name → color (hash)
├── lib/
│   └── api.ts               # typed fetch wrapper for /api/*
├── App.tsx                  # react-router routes
└── main.tsx
```

Responsibilities:

- `Editor.tsx` knows nothing about collaboration; it receives `ydoc`, `awareness`, and `user` from `DocumentPage` and passes them to the Collaboration extensions.
- `collab/` hooks manage the Y.Doc and WebsocketProvider lifecycle, tied to `DocumentPage` mount/unmount.
- `user/` owns identity: first visit prompts for a name, persists to localStorage, derives a stable color from the name.
- `ImageUploadHandler.ts` intercepts paste/drop, uploads via HTTP, then inserts the returned URL as a TipTap image node. Y.js propagates the URL change to other clients.

### 5.2 Backend (`apps/server`)

```
src/
├── index.ts                 # Fastify bootstrap; register plugins, routes
├── ws/
│   ├── yjsHandler.ts        # /yjs/:docId upgrade + message pump
│   ├── DocumentManager.ts   # Map<docId, Y.Doc> with load/release
│   └── persistence.ts       # per-doc debounce timer → DB flush
├── routes/
│   ├── documents.ts         # POST /api/documents, GET /api/documents/:id
│   └── images.ts            # POST /api/images, GET /api/images/:id
├── services/
│   ├── documentService.ts   # create + fetch (business logic)
│   └── imageService.ts      # upload + url issuing
├── db/
│   ├── client.ts            # Drizzle instance
│   ├── schema.ts            # documents, images tables
│   └── migrations/          # drizzle-kit output
├── storage/
│   ├── ObjectStorage.ts     # interface
│   └── MinioStorage.ts      # S3 SDK v3 implementation
└── config.ts                # env loading
```

Key mechanisms:

- **DocumentManager** owns each document's in-memory `Y.Doc`. On first connection it loads the binary from Postgres and applies it; subsequent connections reuse the same instance. When the last client leaves, the instance is kept for a 5-minute grace period before being released from memory.
- **persistence.ts** debounces DB writes per document. Each Y.Doc `update` event resets a 2-second timer; when the timer fires, `Y.encodeStateAsUpdate(ydoc)` is written to `documents.ydoc_binary`.
- **Routes → Services → DB/Storage** layering. Routes handle HTTP concerns (validation, status codes). Services own business rules. DB and Storage modules are pure I/O.

### 5.3 Shared Types (`packages/shared`)

```
src/types.ts
  - DocumentMeta             { id, createdAt, updatedAt }
  - CreateDocumentResponse   { id }
  - UploadImageResponse      { id, url }
  - User                     { id, name, color }
```

Frontend and backend import identical types, giving compile-time contract checking across the HTTP boundary.

### 5.4 Database Schema

```sql
CREATE TABLE documents (
  id            TEXT PRIMARY KEY,          -- nanoid
  ydoc_binary   BYTEA NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE images (
  id            TEXT PRIMARY KEY,          -- nanoid
  document_id   TEXT REFERENCES documents(id) ON DELETE SET NULL,
  storage_key   TEXT NOT NULL,             -- MinIO object key
  mime_type     TEXT NOT NULL,
  size_bytes    INT NOT NULL,
  uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_images_document_id ON images(document_id);
```

Notes:

- `document_id` is nullable so uploads started before the document is saved still succeed.
- `images` is a separate table (not denormalized into the Y.Doc) to support future orphan cleanup and analytics.

## 6. Data Flows

### 6.1 Create Document

1. User clicks "New document" on `HomePage`.
2. Frontend calls `POST /api/documents`.
3. `documentService.create()` generates a `nanoid`, creates an empty `Y.Doc`, encodes it, inserts the row.
4. Response `{ id }`; frontend navigates to `/doc/:id`.

### 6.2 Join and Initial Sync

1. `DocumentPage` mounts. If no user name in localStorage, `NamePrompt` collects one.
2. Hooks create `Y.Doc`, `WebsocketProvider` (`ws://host/yjs/:docId`), and set awareness fields (`cursor`, `user`).
3. Server's `DocumentManager.get(docId)` loads the binary from Postgres on first connect, reuses the in-memory doc for subsequent connects.
4. Y.js sync protocol exchanges state vectors and updates, converging the client's `Y.Doc` with the server's.
5. TipTap renders the converged state.

### 6.3 Real-Time Editing

1. User types; TipTap applies the change as a Y.js transaction.
2. Provider sends the update frame over WebSocket.
3. Server applies the update to the in-memory `Y.Doc`, broadcasts it to every other connection for the same `docId`, and calls `persistence.scheduleSave(docId)` to reset the debounce timer.
4. Other clients apply the update and TipTap re-renders.
5. When 2 seconds elapse with no further edits, the debounce timer flushes `encodeStateAsUpdate(ydoc)` to Postgres.

### 6.4 Awareness (Cursors and Names)

1. TipTap selection changes; the local client sets awareness fields `{ cursor, user }`.
2. Provider broadcasts the awareness delta.
3. Server relays to the other connections on the same `docId`; nothing is persisted.
4. `CollaborationCursor` extension on other clients renders remote cursors and selection highlights in each user's color.

### 6.5 Image Upload

1. User pastes or drops an image into the editor.
2. `ImageUploadHandler` inserts a placeholder node into the Y.Doc immediately (good UX).
3. Frontend sends `POST /api/images` as `multipart/form-data` with `documentId` and the file.
4. Server validates MIME (`image/*`) and size (≤ 10 MB), uploads the bytes to MinIO under a key like `images/<nanoid>`, inserts a row in `images`, and returns `{ id, url }`.
5. Frontend replaces the placeholder with an `<img src={url}>` node in the Y.Doc.
6. Y.js propagates the URL-bearing change to other clients; their browsers fetch `GET /api/images/:id`.
7. The GET endpoint resolves the storage key and either streams from MinIO or issues a redirect to a presigned URL.

## 7. Error Handling

### 7.1 Network and Connection Errors

- **Initial WebSocket failure**: `y-websocket` auto-reconnects with exponential backoff. UI shows a "Connecting..." banner during retries; editing remains allowed locally.
- **Mid-session disconnect**: UI shows an "Offline editing" banner. Local edits accumulate in the client's `Y.Doc`; they sync when the connection returns. (Phase 1 does not add IndexedDB persistence — closing the tab while offline loses un-synced edits. Phase 4 will add this.)
- **Server restart**: In-memory Y.Docs are lost. Each reconnecting client pushes its state, and the server rebuilds from the merged state + DB snapshot. On graceful shutdown the server flushes all in-memory Y.Docs to the DB synchronously to minimize loss.

### 7.2 DB and Storage Errors

- **Document not found on WS connect**: server sends a close frame with code meaning "not found"; frontend redirects to a "Document not found" page.
- **DB connection failure on load**: responds with a close code meaning "service unavailable"; provider auto-retries.
- **Debounce save failure**: logged, not surfaced to users; retried on the next debounce cycle. Three consecutive failures escalate log level to `error` (Sentry integration deferred to Phase 4).
- **MinIO upload failure**: `POST /api/images` returns 503; frontend marks the placeholder as "failed" with a retry button; the Y.Doc placeholder is not auto-removed (removing mid-edit would disturb cursors).

### 7.3 Input Validation

- MIME not matching `image/*`: 400 `INVALID_MIME_TYPE`, toast on client.
- Size > 10 MB: 413 `PAYLOAD_TOO_LARGE`, toast on client.
- Malformed `docId`: 400; client redirects to home.
- Name prompt validation happens client-side (1–30 chars, not whitespace-only).

### 7.4 CRDT and Collaboration

- **Invalid Y.Doc update received**: wrap `applyUpdate` in try/catch; on failure, close that connection. Server state is unaffected; other clients continue normally. The disconnecting client will reconnect and re-sync cleanly.
- **Awareness flood**: no rate limiting in Phase 1 (anonymous, small-scale assumption). Phase 2 will add per-user limits once auth exists.
- **Divergent concurrent edits**: CRDT semantics — both edits are merged into a converged state. This is a feature, not an error.

### 7.5 Error Response Format

```jsonc
{ "error": { "code": "INVALID_MIME_TYPE", "message": "..." } }
```

Clients branch on `code`; `message` is shown to users.

## 8. Testing Strategy

The emphasis is on **integration tests** of the backend, because most bugs in a collaborative editor surface at the intersection of WebSocket + CRDT + DB, not inside isolated units.

### 8.1 Tooling

- **Vitest** for backend and frontend unit + integration tests (Jest-compatible API, native ESM + Vite config reuse).
- **React Testing Library** for the minimal frontend unit coverage.
- **Playwright** for optional E2E (browser contexts give real multi-user simulation).
- **Real Postgres + MinIO** via a dedicated `docker-compose.test.yml` (or testcontainers). No SQLite/mock substitutes — `BYTEA` and transaction behavior must match production.

### 8.2 Required Integration Tests (backend)

1. `POST /api/documents` inserts a row with a non-empty `ydoc_binary`.
2. **Round-trip sync**: two Y.Docs connected over WS converge when one edits. (The single most important test.)
3. **Debounce save**: after an edit and 2.5 s of inactivity, the binary in the DB decodes back to the edited text.
4. **Image upload**: `POST /api/images` stores bytes in MinIO, inserts the metadata row, returns a working URL.
5. **Error paths**: unknown `docId` on WS, 10 MB+ image, non-image MIME.

### 8.3 Unit Tests

Backend: `MinioStorage` (upload → getUrl), any pure helpers.
Frontend: `color.ts` (name → color stability), `useAwareness` (fields set correctly). React component tests are deferred — simulating TipTap + Y.js in jsdom is not cost-effective for Phase 1.

### 8.4 E2E (Optional)

One Playwright spec with two browser contexts, both connecting to the same document, verifying that typing in A appears in B and that A's cursor is visible in B.

### 8.5 CI

GitHub Actions is nice-to-have for Phase 1 but not required. Phase 2 (once auth exists) makes CI necessary.

### 8.6 TDD Posture

Per the superpowers philosophy, tests precede implementation wherever feasible. Y.js/TipTap integration points may need a brief exploratory spike first, with tests written immediately after the shape is understood; pure API endpoints and services can be written test-first from the start.

## 9. Non-Goals for Phase 1

Explicitly excluded to keep scope tight; each becomes its own phase:

- Authentication and user accounts.
- A list/browse UI for documents.
- Workspaces, teams, sharing, or permissions.
- Version history or time-travel.
- Comments, mentions, notifications.
- Full-text search.
- Offline persistence via IndexedDB.
- Production-ready deployment (Docker app images, CI/CD, TLS, monitoring).
- Rate limiting and abuse protection beyond basic MIME/size checks.

## 10. Open Questions for Implementation Phase

These are not blockers for the spec but will need decisions when writing the plan:

- Exact debounce window (2 s chosen as default; may tune after measurement).
- Whether `GET /api/images/:id` streams from MinIO or issues a presigned redirect (both acceptable; streaming is simpler for Phase 1).
- Whether to enforce a maximum document size; deferred.
- Whether to expose a "change name" affordance beyond the initial prompt. Recommended yes (low cost, better UX), but the exact placement is a UI decision for the plan.
