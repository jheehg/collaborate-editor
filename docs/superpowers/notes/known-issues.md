# Known Issues and Future Improvements

Living document: add entries as they surface, remove when resolved.

**Each entry format**:
- **Discovered**: which phase noticed it
- **Target**: which phase is planned to address
- **Current behavior**: what the code does today
- **Why it matters**: impact or risk
- **Planned fix** (or candidate approaches)

Read this file at the start of each new phase's brainstorming so nothing carries forward by accident.

---

## Image URL durability

- **Discovered**: Phase 2a
- **Target**: Phase 3 or later
- **Current behavior**: `storage.publicUrl(id)` in `apps/server/src/storage/MinioStorage.ts` returns an absolute URL like `http://localhost:3000/api/images/<id>`. This absolute URL is embedded directly in the Y.Doc whenever an image is inserted.
- **Why it matters**: Because the host (`localhost:3000`) is baked into every saved document, any host/port/scheme change (deploying to a new domain, switching dev ports, moving between `dev`/`staging`/`prod`) will turn every existing image reference into a broken link.
- **Planned fix**: store only the image `id` in the Y.Doc and generate a URL at render time from the current origin. Requires a custom TipTap Image extension (or a render-time post-processor) that accepts `data-image-id` and sets `src` dynamically.
- **Cheaper interim fix** (one line): change `publicUrl` to return `/api/images/<id>` (relative path). New documents then survive origin changes because browsers resolve relatives against the current host. Old documents still contain the absolute URLs.

## Orphan images after document or node delete

- **Discovered**: Phase 1
- **Target**: Phase 4
- **Current behavior**: `images` rows have `document_id` with `ON DELETE SET NULL`. When a document is deleted, the image rows persist with `document_id = NULL`, and the MinIO objects stay. When a user removes an `<img>` from a document, neither the row nor the object is touched.
- **Why it matters**: disk and object-store usage grows unboundedly. Even after "deletion", user-uploaded images are still fetchable by id.
- **Planned fix**: periodic cleanup job. Identify orphan rows by scanning all Y.Doc bodies for referenced image ids and deleting rows/objects not referenced. Alternatively, track reference counts live via TipTap hooks.

## SVG upload XSS

- **Discovered**: Phase 2a
- **Target**: Phase 3 or later
- **Current behavior**: `POST /api/images` in `apps/server/src/routes/images.ts` accepts any MIME starting with `image/`, which includes `image/svg+xml`. A crafted SVG can contain `<script>` or event handlers. When rendered via the editor's `<img>` tag the SVG is inert (most browsers block script in `<img>`), but if it ever ends up in an `<object>`, `<iframe>`, or inline rendering context, the script runs in our origin and can steal the session cookie.
- **Why it matters**: potential account takeover through a benign-looking upload.
- **Planned fix**: reject `image/svg+xml` outright at the upload route. If SVGs become a product requirement later, sanitize server-side (e.g., `@fastify/helmet` + DOMPurify server variant) and serve with `Content-Security-Policy: default-src 'none'; script-src 'none'` on the image response.

## User email enumeration on registration

- **Discovered**: Phase 2a (documented in spec §3 and §7.1)
- **Target**: Phase 2c (email delivery)
- **Current behavior**: `POST /api/auth/register` returns `409 EMAIL_TAKEN` when the email is already in use, which reveals account existence to unauthenticated clients.
- **Why it matters**: enables username enumeration → credential stuffing / phishing targeting known users.
- **Planned fix**: once email infrastructure exists (Phase 2c), switch to the "if that email is registered we sent a confirmation link" pattern and return 200 OK regardless.

## No rate limiting on auth endpoints

- **Discovered**: Phase 2a
- **Target**: Phase 3+ or whenever production hardening is done
- **Current behavior**: `POST /api/auth/login`, `/register`, and `PATCH /api/users/me` (password change) have no throttle. A single IP can submit unlimited attempts.
- **Why it matters**: with argon2id, offline brute-force on the DB is hard, but online brute-force of live accounts with weak passwords is still feasible at scale.
- **Planned fix**: per-IP rate limit via `@fastify/rate-limit`, e.g., 10 attempts per 5 minutes for login. Combined with account lockout after N failures if that becomes desirable.

## Vitest "CONNECTION_ENDED" unhandled rejection at teardown

- **Discovered**: Phase 1 (carried through Phase 2a)
- **Target**: Phase 3+ (low priority)
- **Current behavior**: vitest emits an unhandled promise rejection with `code: 'CONNECTION_ENDED'` during `afterAll` in `authRegister.test.ts` (origin varies). All assertions pass; only the process exit code is 1 because vitest considers unhandled rejections a failure.
- **Why it matters**: CI exit codes become unreliable. If a real failure ever appears, it's harder to distinguish from the known noise.
- **Planned fix**: investigate whether `postgres-js` can be drained deterministically in test hooks, or use a shared Fastify instance across tests with a single teardown, or wrap teardown in `process.on('unhandledRejection', ...)` handling specific to `CONNECTION_ENDED`.

## Image MIME trust (header only, no magic-byte sniff)

- **Discovered**: Phase 1 (noted during Task 7 review, carried through Phase 2a)
- **Target**: Phase 3+ (optional hardening)
- **Current behavior**: `POST /api/images` trusts the client-declared `Content-Type` on the multipart part. A client can upload arbitrary bytes labelled as `image/png`.
- **Why it matters**: stored object may not actually be a valid image. Combined with the SVG issue above, this widens the attack surface. It also means the file-too-large check runs on claimed type, not actual content.
- **Planned fix**: check magic bytes (first few bytes of the file) against the claimed MIME. Alternatively run through `sharp` or similar and reject if decode fails.

## Stored image responses lack `X-Content-Type-Options: nosniff`

- **Discovered**: Phase 2a
- **Target**: Phase 3+ (simple hardening)
- **Current behavior**: `GET /api/images/:id` sets `content-type` from storage metadata but not `X-Content-Type-Options: nosniff`.
- **Why it matters**: some browsers may content-sniff and interpret an image as HTML/script if it matches heuristics, opening XSS.
- **Planned fix**: add `reply.header('x-content-type-options', 'nosniff')` in the image GET handler. Effectively free.

## Absolute `http://localhost:3000` baked into `.env.example`

- **Discovered**: Phase 2a (related to image URL durability above)
- **Target**: Phase 3+ (environment handling)
- **Current behavior**: `S3_PUBLIC_BASE` defaults to `http://localhost:3000/api/images`. Documents created with this config embed localhost into their Y.Doc.
- **Why it matters**: moving the project between machines, ports, or environments silently corrupts historical image references.
- **Planned fix**: tied to "image URL durability" above. Resolving that issue likely removes the need for this env var entirely.
