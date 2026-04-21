# Phase 2a — Local Authentication + Document Ownership Design

**Date**: 2026-04-21
**Status**: Phase 2a of phased evolution. Phase 1 (anonymous MVP) is complete on `master`.
**Owner**: jheehg
**Branch**: `feat/phase2-auth`

## ⚠️ Important Context to Remember (Read First)

- **Phase 2a keeps collaboration OPEN to any authenticated user.** Permission scoping (per-document collaborators, share links) is intentionally deferred to Phase 3. Do NOT introduce owner-only access to the editor or the Y.js WebSocket handler in Phase 2a — that would break the app's core value (multi-user collaborative editing).
- Ownership in Phase 2a is used for three things only: the "my documents" list, rename, and delete. Everything else — viewing, editing, awareness, image upload — is gated on being authenticated, not on being the owner.
- Phase 2a deliberately omits email delivery (verification, password reset, enumeration-safe "we sent a link" responses). Those belong to Phase 2c. Phase 2a accepts the resulting user-enumeration risk at the `/api/auth/register` endpoint.

## 1. Purpose and Scope

Introduce local authentication (email + password) and document ownership to the collaborative editor. Replace Phase 1's anonymous localStorage identity with a server-backed user model while preserving the real-time collaboration experience.

This is the first part of a three-way decomposition of the originally-planned Phase 2:

- **Phase 2a (this spec)**: Email/password auth, cookie sessions, "my documents" list, title/rename/delete, profile settings.
- **Phase 2b**: OAuth providers (Google and/or GitHub), account linking.
- **Phase 2c**: Email-delivered flows — verification on signup, password reset, and enumeration-safe registration responses.

Out of scope for Phase 2a: OAuth, email delivery, 2FA, rate limiting, account linking, rename/delete confirmations beyond a simple modal, session audit log.

## 2. Requirements

Derived from brainstorming:

1. Login is mandatory to use the editor. Unauthenticated visitors are redirected to `/login`.
2. Any authenticated user can open any document by URL and collaborate in real time. This preserves Phase 1's collaboration model.
3. Only the document's owner can rename or delete it.
4. The "home" route after login is the user's own document list (documents they created).
5. Documents gain a human-readable title. The title is auto-populated from the document's first line. A user may override it with an explicit rename, after which auto-extraction stops.
6. Profile editing (display name, color, password) is available but optional. Sensible defaults are applied at signup so the user can jump straight to editing.
7. Passwords are stored with argon2id. Server never logs plaintext.
8. Sessions are stored in Postgres, identified by an opaque `sid` cookie.

## 3. Decisions Locked During Brainstorming

| Decision | Choice | Rationale |
|---|---|---|
| Scope of Phase 2 | Decompose into 2a / 2b / 2c; build 2a first | Keeps each spec focused; each phase independently shippable |
| Session strategy | Opaque `sid` in HttpOnly cookie + Postgres `sessions` table | WebSocket auth works automatically via cookies; forced logout; XSS-safe |
| Session lifetime | 14 days, fixed (no "remember me") | Simplicity; adequate for the use case |
| Password hashing | argon2id via `@node-rs/argon2` | OWASP 2024 recommendation; memory-hard resists GPU attacks |
| Signup fields | email + password + displayName (all required) | Smooth first collaboration UX (real name on cursor); still minimal |
| Profile page | Optional. Lets user edit displayName, color, password | Low friction, user-driven customization |
| Phase 1 data | Truncated in the migration | Anonymous test data has no long-term value |
| Access control model | Login required; editor/WS open to any authenticated user; rename/delete owner-only | Preserves Phase 1 collaboration value through Phase 2a |
| Title strategy | `title` + `title_pinned` columns; auto-extract first line until user explicitly renames | Notion-style; no forced "name your document" step |
| Login error message | Generic "email or password incorrect" for both wrong-email and wrong-password | Basic user-enumeration defense |
| Timing attack defense | Always call `verifyPassword`, using a dummy hash when the user doesn't exist | ~50ms regardless of branch |
| Rate limiting | Out of scope for Phase 2a | Added in a later phase |
| Frontend auth state | React Context (`AuthContext` + `useAuth`) | Scope-appropriate; no external state library needed |

## 4. Architecture

### 4.1 Overall Topology

The Fastify server gains an authentication layer in front of most routes. A single `preHandler` hook reads the `sid` cookie, validates the session in Postgres, and populates `req.user`. The same hook guards both HTTP routes (`/api/*`) and the WebSocket route (`/yjs/:docId`), because a WebSocket upgrade is initiated by an HTTP `GET` and any cookie associated with the origin is sent automatically by the browser.

```
Browser (React + Vite + TipTap)
 │
 │   AuthProvider (Context) calls GET /api/auth/me on mount
 │   ProtectedRoute redirects to /login when user is null
 │   Cookies carried automatically on HTTP + WebSocket
 │
 ▼
Fastify server (single process, one port)
 │
 ├─ public HTTP:   /healthz,  /api/auth/*
 ├─ protected HTTP (preHandler: requireAuth):
 │     /api/auth/me, /api/auth/logout
 │     /api/users/me
 │     /api/documents, /api/documents/:id,   /api/images
 │     GET /api/images/:id
 └─ WebSocket (preHandler: requireAuth):
       /yjs/:docId
 │
 ▼
PostgreSQL — users, sessions, documents, images
```

### 4.2 Design Principles

1. **Single authentication hook.** Every protected route uses the same `requireAuth` `preHandler`. HTTP and WebSocket share it because both arrive as HTTP requests. No per-route authentication logic.
2. **Cookie + server session.** The authentication material is an opaque `sid` (nanoid(32)) stored in a Postgres `sessions` row. The cookie is HttpOnly, SameSite=Lax, and Secure in production. Logout deletes the row; the cookie then verifies to nothing.
3. **Ownership as metadata, not gate.** `documents.owner_id` exists for listing/renaming/deleting. Access to the editor and the WebSocket does not check ownership in Phase 2a.
4. **Minimum surface for secrets.** Plaintext passwords exist only in request-handler memory for the tens of milliseconds argon2 takes; they never enter the DB, logs, or response bodies. `redact` covers the likely leak paths at the logger boundary.
5. **Explicit title vs auto-extracted title.** A `title_pinned` boolean controls whether autosave refreshes the title from the document's first line. Once the user renames, autosave stops rewriting the title.

### 4.3 Technology Additions

| Layer | Package | Role |
|---|---|---|
| Server | `@fastify/cookie` | Parse `sid` from incoming requests; emit `Set-Cookie`. |
| Server | `@node-rs/argon2` | Hash and verify passwords via a Rust binding; no C toolchain needed. |
| Server | `nanoid` (already present) | Generate session IDs. |

No new frontend dependencies: React, React Router, and the existing `@tiptap/*` and `y-*` packages cover everything.

## 5. Component Structure

### 5.1 Backend (`apps/server`)

New files:

```
apps/server/src/
├── auth/
│   ├── password.ts          # argon2id hash/verify wrapper
│   ├── sessions.ts          # sessions table CRUD, sid generation
│   └── middleware.ts        # requireAuth preHandler; FastifyRequest augmentation
├── services/
│   ├── authService.ts       # register(), login(), logout()
│   └── userService.ts       # findById, findByEmail, updateProfile
├── routes/
│   ├── auth.ts              # /api/auth/* (register, login, logout, me)
│   └── users.ts             # /api/users/me (PATCH)
└── db/migrations/
    └── 000X_auth.sql        # users + sessions + documents schema changes
```

Modified files:

- `src/app.ts` — register `@fastify/cookie`; mount public `/api/auth`; wrap protected routes in an encapsulated register block with `requireAuth` as `preHandler`; add `redact` configuration to logger.
- `src/db/schema.ts` — add `users`, `sessions`; add `owner_id`, `title`, `title_pinned` to `documents`.
- `src/services/documentService.ts` — `createDocument(ownerId)`, `listByOwner(ownerId)`, `renameDocument(id, ownerId, title)`, `deleteDocument(id, ownerId)`; first-line extraction on flush, guarded by `title_pinned`.
- `src/routes/documents.ts` — wrap in authenticated register block; add `GET /api/documents`, `PATCH /api/documents/:id`, `DELETE /api/documents/:id`.
- `src/ws/yjsHandler.ts` — session-cookie authentication via the same `requireAuth` hook; no ownership check (Phase 2a policy).

Module responsibilities:

| Module | Responsibility | Dependencies |
|---|---|---|
| `auth/password.ts` | `hashPassword(plain)`, `verifyPassword(hash, plain)`; exposes a `DUMMY_HASH` constant for timing-safe negative paths. | `@node-rs/argon2` |
| `auth/sessions.ts` | `createSession(userId)`, `findBySid(sid)`, `revokeSession(sid)`, `revokeAllForUser(userId)`. | `db` |
| `auth/middleware.ts` | `requireAuth` reads `req.cookies.sid`, looks up the session, rejects with 401 or populates `req.user`. | `sessions`, `userService` |
| `services/authService.ts` | Orchestrates: validation → hash/verify → session create/revoke → cookie side effects. | `password`, `sessions`, `userService` |
| `services/userService.ts` | CRUD for the `users` table, plus profile updates. | `db`, `password` |
| `routes/auth.ts` | HTTP validation, cookie setters/clearers, JSON error envelope. | `authService` |
| `routes/users.ts` | Guarded `/api/users/me` PATCH; verifies `currentPassword` when `newPassword` is present. | `userService`, `password` |

### 5.2 Frontend (`apps/web`)

New files:

```
apps/web/src/
├── auth/
│   ├── AuthContext.tsx      # Provides user, login, register, logout, updateProfile
│   ├── useAuth.ts           # Hook
│   └── ProtectedRoute.tsx   # Redirects to /login when user is null
├── pages/
│   ├── LoginPage.tsx
│   ├── RegisterPage.tsx
│   ├── ProfilePage.tsx
│   └── DocumentListPage.tsx # Replaces HomePage; lists user's documents
```

Modified files:

- `src/App.tsx` — wrap tree in `AuthProvider`; routes split into public (`/login`, `/register`) and protected (`/`, `/profile`, `/doc/:docId`).
- `src/pages/DocumentPage.tsx` — drop `NamePrompt`; source `user` from `useAuth()`.
- `src/collab/useAwareness.ts` — unchanged shape; accepts the `user` object from `AuthContext`.
- `src/lib/api.ts` — add typed auth/user endpoints; pass `credentials: 'include'` on every request.

Removed files:

- `src/pages/HomePage.tsx` — replaced by `DocumentListPage`.
- `src/user/NamePrompt.tsx` — replaced by `RegisterPage`.
- `src/user/useUser.ts` — replaced by `useAuth`.

Preserved:

- `src/user/color.ts` + its test — reused by the server to auto-generate an initial `users.color` from the display name.

### 5.3 Shared Types (`packages/shared/src/types.ts`)

```typescript
export interface User {
  id: string
  email: string
  displayName: string
  color: string
  createdAt: string
}

export interface LoginRequest  { email: string; password: string }
export interface RegisterRequest { email: string; password: string; displayName: string }
export interface AuthResponse  { user: User }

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

export interface DocumentListResponse  { documents: DocumentListItem[] }
export interface UpdateDocumentRequest { title: string }
```

### 5.4 Database Schema

```sql
CREATE TABLE users (
  id              TEXT PRIMARY KEY,
  email           TEXT UNIQUE NOT NULL,
  password_hash   TEXT NOT NULL,
  display_name    TEXT NOT NULL,
  color           TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  sid             TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sessions_user_id     ON sessions(user_id);
CREATE INDEX idx_sessions_expires_at  ON sessions(expires_at);

-- Phase 1 data is removed; the new columns are mandatory going forward.
DELETE FROM images;
DELETE FROM documents;

ALTER TABLE documents
  ADD COLUMN owner_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN title         TEXT    NOT NULL DEFAULT 'Untitled',
  ADD COLUMN title_pinned  BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX idx_documents_owner_id    ON documents(owner_id);
CREATE INDEX idx_documents_updated_at  ON documents(updated_at DESC);
```

## 6. Data Flows

### 6.1 Registration

1. `RegisterPage` posts `{ email, password, displayName }` to `POST /api/auth/register` with `credentials: 'include'`.
2. Route validates email format, password length (≥8), and name length (1–30).
3. `authService.register` calls `userService.findByEmail`. If found, returns 409 `EMAIL_TAKEN`.
4. `password.hashPassword` produces an argon2id hash. `color` defaults to `colorForName(displayName)`.
5. A new `users` row is inserted; `sessions.createSession(userId)` returns `{ sid, expiresAt }`.
6. Response sets `sid` cookie and returns `201 { user }`.
7. `AuthProvider` stores the user and navigates to `/`.

### 6.2 Login

1. `LoginPage` posts `{ email, password }`.
2. `authService.login` fetches the user; if missing, uses `DUMMY_HASH` for `verifyPassword`. Either way, the call takes ~50ms, defeating timing-based enumeration.
3. On success, `sessions.createSession` and the response mirrors register (without the insert-user path).
4. On failure, returns 401 `INVALID_CREDENTIALS` with a generic message.

### 6.3 Session Restoration on App Mount

1. `AuthProvider` sets `isLoading = true` and calls `GET /api/auth/me`.
2. `requireAuth` reads the cookie. On success, returns `{ user }`. On miss/expiry, 401.
3. `AuthProvider` sets `user` (or null) and `isLoading = false`.
4. UI renders only after `isLoading` flips false to avoid a login-page flicker on refresh.

### 6.4 Logout

1. `POST /api/auth/logout` deletes the session row and clears the cookie.
2. `AuthProvider` sets `user = null` and navigates to `/login`.

### 6.5 Document List and Creation

1. `DocumentListPage` calls `GET /api/documents`.
2. Handler filters `WHERE owner_id = req.user.id`, orders by `updated_at DESC`, limits 100, returns `{ documents }`.
3. Clicking "New document" posts `/api/documents`; service creates an empty Y.Doc, inserts a row with `owner_id = req.user.id`, `title = 'Untitled'`, `title_pinned = false`, and responds with `{ id }`.
4. The UI navigates to `/doc/:id`.

### 6.6 Editing and Real-Time Collaboration

1. `/doc/:id` mounts `DocumentPage`, which reads `user` from `useAuth()` and opens a WebSocket to `/yjs/:docId`.
2. The browser sends the `sid` cookie with the upgrade request; `requireAuth` populates `req.user`. No ownership check.
3. If the document does not exist, the server closes with code 1008 `"document not found"`, which the frontend surfaces as "문서를 찾을 수 없습니다".
4. Awareness state is populated from the authenticated `user` (id, display name, color) instead of Phase 1's localStorage values.
5. Y.js sync + awareness proceed exactly as in Phase 1. Auto-save still debounces at 2 seconds.
6. During each autosave, if `title_pinned` is false, the service extracts the document's first line (capped at 200 characters, falling back to 'Untitled' if empty) and updates `title`.

### 6.7 Rename and Delete

1. Rename sends `PATCH /api/documents/:id { title }`. The handler requires the requester be the owner; on success, it sets `title` and flips `title_pinned` to true. Title is rejected if it exceeds 200 characters.
2. Delete sends `DELETE /api/documents/:id`. The SQL statement is `DELETE FROM documents WHERE id = ? AND owner_id = ?`, which combines ownership check and delete atomically. Related `images.document_id` cascades to NULL (existing FK policy); orphan object cleanup is deferred to Phase 4.

### 6.8 Profile Update

1. `ProfilePage` sends `PATCH /api/users/me` with any subset of `{ displayName, color, newPassword }`.
2. `userService.updateProfile`:
   - When `newPassword` is present, `currentPassword` is required and validated via `verifyPassword`; on mismatch, 403 `WRONG_PASSWORD`.
   - Color is validated against the six-hex-digit pattern.
   - Display name changes update the `color` only if it was previously the auto-generated value (not user-picked). Phase 2a keeps this simple: always preserve whatever color the user has set explicitly.

## 7. Error Handling

### 7.1 Authentication and Session Errors

| Scenario | HTTP | Code | UI |
|---|---|---|---|
| Login fails (missing user or wrong password) | 401 | `INVALID_CREDENTIALS` | Inline error on `LoginPage` |
| Signup with taken email | 409 | `EMAIL_TAKEN` | Inline error + link to `/login` |
| Invalid email format / weak password / bad name length | 400 | `INVALID_EMAIL` / `WEAK_PASSWORD` / `INVALID_NAME` | Inline per field |
| Missing or expired session on protected route | 401 | `UNAUTHORIZED` | `AuthProvider` clears `user`; `ProtectedRoute` redirects to `/login` |
| Wrong `currentPassword` during profile change | 403 | `WRONG_PASSWORD` | Inline error on `ProfilePage` |

### 7.2 Document Errors

| Scenario | HTTP | Code | UI |
|---|---|---|---|
| Document id unknown on HTTP | 404 | `NOT_FOUND` | Page-level error |
| Document id unknown on WebSocket | close 1008 | — | `connection-close` redirects to a "not found" view |
| Non-owner attempts rename or delete | 403 | `FORBIDDEN` | Toast |
| Title exceeds 200 characters | 400 | `TITLE_TOO_LONG` | Inline error in rename modal |

### 7.3 Infrastructure and Realtime

- WebSocket reconnect on transient disconnect is handled by `y-websocket` (inherited from Phase 1).
- Image upload failures follow Phase 1 rules (400 on MIME/size, 503 on MinIO down).
- Database-level failures surface as 503 `DB_UNAVAILABLE` via the global error handler.

### 7.4 Logging Policy

Fastify's logger is configured with `redact` to strip sensitive fields before serialization:

```typescript
redact: [
  'req.body.password',
  'req.body.newPassword',
  'req.body.currentPassword',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.headers.authorization',
]
```

Error messages surfaced to clients never contain raw secrets, email addresses, or internal identifiers beyond the document/user id already in the URL. Server logs record error codes and request ids, not bodies.

## 8. Testing Strategy

Phase 2a's failure modes are security-relevant, so the test suite emphasises integration and security regression more than Phase 1 did.

### 8.1 Existing Coverage Must Continue to Pass

All Phase 1 tests (health, db, storage, documents, images, documentManager, yjs-roundtrip) continue to pass. Each test that previously ran anonymously is updated to log in via a new `loginAsTestUser` helper and attach the resulting cookie to its requests.

### 8.2 New Integration Tests (~20 cases)

- **Registration**: happy path, duplicate email, email format violations, weak password, bad name length, verifying the stored hash is argon2id (not plaintext), verifying a `sessions` row exists, verifying the generated color matches `colorForName(displayName)`.
- **Login**: happy path, unknown email, wrong password, cookie is set, response body shape.
- **Timing defense**: `verifyPassword` is called even when the user does not exist. Implementation-level assertion (spy on `verifyPassword`) is preferred over wall-clock timing, which is flaky.
- **Session**: `/api/auth/me` returns user when cookie present, 401 when absent, 401 when the session is manually expired, 401 after logout. Concurrent sessions for the same user remain independent.
- **Authorization**: unauthenticated requests to `/api/documents` return 401; WebSocket upgrade without a cookie closes with 1008; a different authenticated user can open `/yjs/:docId` and collaborate (Phase 2a policy), but rename and delete return 403.
- **Title flow**: default `'Untitled'`, auto-extraction after edit + debounce, empty doc stays `'Untitled'`, `PATCH` pins the title, pinned titles survive subsequent autosaves.
- **Log redaction**: a known-unique password string sent to `/api/auth/login` does not appear anywhere in captured logs. Same for `newPassword` in profile updates and `Cookie` header values.

### 8.3 Unit Tests

- `password.ts`: same plaintext yields different hashes (salting), `verify` returns true for correct password and false for incorrect, `DUMMY_HASH` takes comparable time to a real verify (smoke, not asserting a tight bound).
- `sessions.ts`: `createSession` returns a valid `sid`, `findBySid` returns null after `revokeSession`, expired sessions are rejected.

### 8.4 End-to-End Tests

- **Auth flow**: register → redirect to `/` → create document → edit → logout → redirect to `/login` → revisit `/doc/:id` → redirected to `/login`.
- **Multi-user collaboration**: extend the existing Playwright spec. Two browser contexts each register, both open the same document URL, and the edits of one appear in the other — confirming Phase 2a's decision to keep the editor open to any authenticated user.

### 8.5 Test Infrastructure

- `apps/server/tests/helpers.ts` gains `createTestUser`, `loginAsTestUser`, and an extended `truncateAll` that clears `sessions` and `users` in addition to `images` and `documents`. FK cascades keep the truncation order trivial.
- No new containers are required. The existing `postgres` + `minio` containers suffice. MailHog will arrive in Phase 2c.

## 9. Non-Goals for Phase 2a

Explicitly excluded; each has a later phase:

- Email delivery, verification, password reset — Phase 2c.
- OAuth (Google/GitHub) — Phase 2b.
- Account linking between local accounts and OAuth identities — Phase 2b.
- Rate limiting, login attempt throttling, account lockout — a later phase.
- Document sharing, collaborator invitations, per-document roles — Phase 3.
- Share links accessible to unauthenticated users — Phase 3.
- Version history, snapshots, time-travel — Phase 4.
- Comments, full-text search, notifications — Phase 5.
- Production deployment concerns: TLS certificates, image building, CI/CD, monitoring.
- Avatar uploads, profile pictures.
- "Remember me" checkboxes and multi-device session management UI.
- Orphan image cleanup after document delete.
- Cron job to purge expired sessions (still safe because expiry is checked on read).

## 10. Open Questions for Implementation Phase

These do not block the spec, but will need decisions when writing the plan:

- Exact first-line extraction behaviour: is "first non-empty paragraph" the right unit, or should headings count? Plan will pick one and state it.
- Whether the autosave path should update `updated_at` only when `ydoc_binary` changes or also on `title` refresh. Either is workable; plan will pick one.
- Whether `PATCH /api/users/me` accepts partial requests (current spec) or requires every field every time. Plan will state clearly.
- Frontend toast infrastructure: reuse a small local component vs. introduce a library. MVP sized; local component is preferred unless the plan finds a reason.
