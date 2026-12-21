# Architecture — Classor (کلاسور)

Status: **Phase 3 (note generation, notes UI, eval harness) implemented.** Phases 0–2
(foundations, auth/PWA, audio-to-transcript pipeline) are also implemented. Live AI providers
remain unconfigured/untested; the deterministic fixture providers power all tests and default
runs. This document is the reasoning record; day-to-day rules live in `AGENTS.md`, visual rules
in `DESIGN.md`. See §17 for the Phase 3 architecture as built.

---

## 1. Product name (decided)

**«کلاسور» (Classor)** — decided by the product owner. A کلاسور is the ring binder every Iranian
student keeps their جزوه‌ها in: the product is exactly that binder, rebuilt — lectures go in as
audio, clean structured notes come out. Familiar, concrete, short, and owned by the audience.
Package scope: `@classor/*`; Python package: `classor_processing`. Domain/trademark check still
recommended before public launch.

## 2. What we are building

A Persian-first (RTL) progressive web app for Iranian university students. A student records a full
lecture on their phone, uploads it **after** the lecture (no live streaming), and the system
transcribes it and produces clean, richly structured study notes (headings, LaTeX formulas,
diagrams, explanations, interactive elements). Whiteboard photos are merged into the notes.
Later: flashcards, practice exams, summaries, grounded chat over the student's own material,
homework help, study planner. Subscription-based, commercial.

**Quality of the final notes is the #1 requirement — above cost and above speed.** Every pipeline
decision below is subordinate to that.

## 3. Hard constraints (non-negotiable)

1. Deployable entirely on servers inside Iran; assume no reliable foreign access at runtime.
2. No foreign runtime third parties: no Google Fonts, foreign CDNs, foreign analytics, Firebase,
   Auth0/Clerk, Vercel-only features, Sentry cloud. Self-host or use Iranian providers.
3. Self-host anything that can be self-hosted cheaply.
4. AI models (STT, LLM, OCR) are **not chosen yet**. Every AI capability sits behind an adapter
   interface; no provider is integrated in this phase.
5. Iranian payment gateway later; design stays ready, nothing integrated now.

Note: build-time access to npm/PyPI on developer machines is fine — the constraint is about
**runtime**. All assets (fonts, icons, scripts) are vendored/self-hosted; nothing loads from a
foreign origin in the browser.

## 4. Stack decisions

Your defaults are kept. Two refinements and a few additions are proposed, each with the trade-off
stated honestly.

| Layer         | Decision                                              | Why                                                                                                                                                                                                  | Alternatives considered                                                                                                                                                                |
| ------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend      | **Next.js (App Router) + TypeScript strict**          | Your default. RSC keeps the notes-reading experience fast on weak mobile networks; one framework for UI + light API; PWA-friendly.                                                                   | Remix/React Router (smaller ecosystem in Iran hiring market); SPA+separate API (loses SSR for note reading, more moving parts).                                                        |
| Styling       | **Tailwind CSS v4 + own component layer**             | Your default. v4's CSS-first `@theme` lets `DESIGN.md` tokens exist as real CSS variables (`packages/ui/src/tokens.css`). Custom look, no stock library skin.                                        | CSS Modules (more boilerplate for a token system); Panda/StyleX (smaller communities).                                                                                                 |
| Headless UI   | **Radix UI primitives** (added in Phase 1)            | Your default. Accessibility behavior (focus, ARIA, keyboard) is solved; we own 100% of the visual layer.                                                                                             | React Aria (excellent, heavier API); headless-free (we'd rebuild focus traps — violates "boring solutions").                                                                           |
| Web backend   | **Next.js route handlers + server actions**           | Your default: simple CRUD, auth, upload intents, job status. No separate Node API service — one less deployable for a small team.                                                                    | NestJS/Express separate API (justified only if a public API or many clients appear; revisit then).                                                                                     |
| Processing    | **Python FastAPI service + Celery workers**           | Your default split, justified below (§5). Python owns the AI/ML ecosystem (ffmpeg tooling, model runtimes, evaluation notebooks). FastAPI is the internal control surface; Celery executes.          | All-Node (weak ML ecosystem); all-Python (loses RSC/Next strengths); gRPC between services (overkill now).                                                                             |
| Database      | **PostgreSQL 18**                                     | Your default. Relational integrity for users/courses/subscriptions; JSONB for note documents; `pgvector` later for grounded chat — no extra datastore.                                               | MongoDB (weaker integrity for billing); separate vector DB (extra infra we don't need at our scale).                                                                                   |
| ORM / queries | **Drizzle ORM + drizzle-kit migrations** _(addition)_ | SQL-first, TypeScript-native, no runtime engine binary. Central ownership-scoped query helpers (§9) are trivial to write because queries stay visible.                                               | Prisma (heavier, engine binary, opaque queries make central scoping harder); Kysely (fine, thinner ecosystem); raw `pg` (most control, most rope).                                     |
| Python data   | **SQLAlchemy 2 Core + Alembic** (Phase 1)             | Boring, typed, async. Owns only the `processing` schema (§6).                                                                                                                                        | SQLModel (convenience, less control); raw asyncpg (fine, but migrations still needed).                                                                                                 |
| Queue         | **Redis 8 + Celery** _(refinement — read §5.1)_       | Proper retries, delayed jobs, DLQ, monitoring (Flower, self-hosted). Cross-language boundary solved with an internal enqueue API instead of a shared wire protocol.                                  | BullMQ (Node-only consumers; no maintained Python port); Node writing Celery's wire protocol (fragile, undocumented coupling); raw Redis Streams (we'd rebuild retries/DLQ ourselves). |
| Cache         | **Redis** (same instance, separate logical DBs)       | Your default. Sessions hot cache, rate limiting, Celery broker.                                                                                                                                      | Valkey (drop-in, BSD-licensed — switch is one image name if Redis licensing ever matters; noted, not needed now).                                                                      |
| File storage  | **MinIO (S3-compatible), dev + prod**                 | Your default. Presigned multipart uploads straight from the phone; randomized keys; served from a separate origin (§9).                                                                              | Local disk (breaks horizontal scaling and presigned uploads); Iranian object storage (ArvanCloud) as a later cost option — S3 API keeps it swappable.                                  |
| Auth          | **In-house session auth** (Phase 1)                   | Self-hosted mandate rules out Auth0/Clerk. Sessions table + opaque tokens (hashed at rest), Argon2id via `@node-rs/argon2`, HttpOnly cookies. ~200 lines, fully controlled, Persian OTP flows later. | Auth.js (provider-centric, heavier than our needs); Better Auth (good self-hosted option — revisit if we want library-maintained MFA/passkeys).                                        |
| Validation    | **Zod (TS) / Pydantic v2 (Python)**                   | Your mandate. Env validated at boot in both services; app refuses to start on invalid config (implemented in Phase 0).                                                                               | —                                                                                                                                                                                      |
| Local dev     | **Docker Compose** (Postgres, Redis, MinIO)           | Your default. Apps run on the host for fast iteration; only stateful services are containerized in dev.                                                                                              | Full-container dev (slower feedback on macOS).                                                                                                                                         |
| Package mgmt  | **pnpm workspaces monorepo**                          | Your default, justified in §7.                                                                                                                                                                       | Polyrepo (shared types/tokens drift); Turborepo (adds a tool we don't need with 2 apps — add when the build graph grows).                                                              |
| Python mgmt   | **uv** _(addition)_                                   | Fast, lockfile (`uv.lock`), one tool for venv+deps+run. Already the de-facto standard.                                                                                                               | Poetry (slower, heavier); pip+requirements (no real lock).                                                                                                                             |
| Testing       | **Vitest (TS), pytest (Python), Playwright (E2E)**    | Your default. Unit + integration from day one; E2E plan in §10.                                                                                                                                      | Jest (slower, ESM friction).                                                                                                                                                           |
| Lint/format   | **ESLint (type-aware) + Prettier; Ruff + mypy**       | One formatter, zero style debates; strict type-aware lint.                                                                                                                                           | Biome (fast, but TS type-aware rules and Next plugin still favor ESLint here).                                                                                                         |
| Reverse proxy | **Caddy** _(addition, prod)_                          | Automatic TLS, tiny config, HTTP/2/3, first-class reverse proxy.                                                                                                                                     | Nginx (more familiar to some, more config for the same result).                                                                                                                        |
| Logs/metrics  | **pino + request IDs; Prometheus/Grafana/Loki later** | Structured JSON logs from day one; self-hosted observability when there's something to observe. GlitchTip (self-hosted, Sentry-compatible) if error tracking is wanted — never Sentry cloud.         | —                                                                                                                                                                                      |

**Version note (honest trade-off):** TypeScript is pinned to **5.9**, not 7.x. TS 7 (the native
compiler) is faster, but `typescript-eslint` does not support it yet; type-aware lint is a stated
quality rule, so we take the mature compiler. Revisit when the lint ecosystem catches up.

## 5. Why the two-service split

- `apps/web` (Node): request/response work — auth, CRUD, upload intents, job status, rendering.
  Latency-sensitive, scales with traffic.
- `apps/processing` (Python): minutes-long, CPU/GPU-heavy, retry-prone pipelines — audio probing,
  STT, OCR, LLM note generation, embeddings. Scales with **queue depth**, independently of traffic.
  A 40-minute lecture job must never block a page render, and a deploy of the web app must never
  kill a running transcription.

They communicate in exactly two ways:

1. **Web → Processing:** authenticated HTTP on the private network (`POST /internal/jobs`),
   protected by a shared secret header (`PROCESSING_INTERNAL_TOKEN`, ≥32 chars, validated at boot).
2. **Shared state:** PostgreSQL (separate schemas/roles, §6) and MinIO. No other coupling.

### 5.1 Queue mechanics (the refinement to your default)

"Redis with a proper job queue" needs a cross-language answer. A BullMQ producer in Node cannot be
consumed by Python reliably, and hand-writing Celery's wire protocol from Node is fragile. Instead:

```
web (Node) ──HTTP──▶ processing API (FastAPI) ──enqueue──▶ Celery (Redis broker) ──▶ worker(s)
```

- The processing service is the **single owner** of the queue. One enqueue path, one retry policy,
  one place to inspect (Flower, self-hosted).
- The HTTP hop is cheap (private network, tiny payload: IDs + storage keys, never file bytes).
- Trade-off: one extra internal endpoint to secure and keep available. If the processing API is
  down, the web app marks the lecture "queued pending" and retries enqueue with backoff — the
  upload itself is already durable in MinIO, so nothing is lost.

## 6. Data ownership

One PostgreSQL instance, two schemas, two roles (least privilege):

- `app` schema — owned by the web role: users, sessions, courses, lectures, subscriptions, …
- `processing` schema — owned by the processing role: pipeline jobs, stage checkpoints, transcripts,
  note documents, embeddings.
- The web role gets **SELECT only** on narrow result views in `processing` (e.g. note documents,
  job status). It never writes there; the processing role never touches `app` tables.
- Migrations: drizzle-kit manages `app`, Alembic manages `processing`. Two tools, two schemas, no
  overlap — each service deploys its own migrations.

### Implemented now (Phase 1, web `app` schema)

- `users`: `id` (uuid, PK), `email` (text, unique), `password_hash` (text), `created_at`,
  `updated_at` (auto-updated).
- `sessions`: `id` (uuid, PK), `user_id` (FK → users, cascade), `token_hash` (sha-256, unique),
  `last_seen_at`, `expires_at` (absolute), `created_at`, `updated_at`. Indexes on `user_id` and
  `expires_at`.
- `password_reset_tokens`: `id`, `user_id` (FK, cascade), `token_hash` (unique), `expires_at`,
  `used_at` (nullable), `created_at`, `updated_at`. Index on `user_id`.

Ownership is enforced structurally: all user-owned access goes through `forUser(userId)` in
`src/server/data/scope.ts`, which injects the owner predicate by construction. ESLint bans importing
`src/server/db` outside `src/server/data`. Integration tests prove cross-user reads/deletes fail.

### Future tables (design only — not implemented)

> Phase 3 update: the note-generation tables (`notes`, `note_versions`, `note_generation_runs`,
> `usage_records`, and `users.notes_consent_at`) were implemented in the `app` schema and are
> owned by the web app. The processing service is stateless for note generation (§17); it does
> not read or write user data in the database. The `processing` schema remains reserved for the
> future stateful worker/job tables (job checkpoints, embeddings).

Relationships and the ownership rule for each:

- `courses` — owned by a user (or shared later); `user_id` FK. A user owns their courses.
- `lecture_sessions` — `course_id` FK → courses, `user_id` FK → users. Owned via `user_id`.
- `audio_files` — `lecture_session_id` FK; storage key + size + content type. Owned transitively
  via the lecture's `user_id` (query must join through lecture_sessions).
- `transcripts` — `lecture_session_id` FK, segments as JSONB. Owned transitively.
- `notes` — `lecture_session_id` FK, structured document as JSONB. Owned transitively.
- `note_assets` (whiteboard photos) — `note_id` FK, storage key. Owned transitively.
- `flashcards`, `quizzes` — `note_id` FK, owned transitively.
- `chat_threads`, `chat_messages` — `user_id` + optional `course_id`/`lecture_session_id`; messages
  owned via thread ownership.
- `subscriptions` — `user_id` FK, plan, status, period. Owned via `user_id`.
- `usage_records` — `user_id`, metered event, quantity, timestamp. Owned via `user_id`.

Rule: every new table with user-owned rows is reachable only through `forUser()` (or a documented
transitive-ownership helper that joins through the lecture), and gets an ownership test in the same
commit.

## 7. Monorepo layout

```
.
├── AGENTS.md               # Agent/team operating manual (read first every session)
├── DESIGN.md               # Design system source of truth
├── README.md               # Setup & run
├── docs/architecture.md    # This document
├── compose.yaml            # Dev services: Postgres, Redis, MinIO
├── apps/
│   ├── web/                # Next.js app (UI + CRUD/auth API)
│   └── processing/         # FastAPI + (future) Celery workers, uv-managed
└── packages/
    ├── ui/                 # Design tokens (CSS) now; components in Phase 1
    └── tsconfig/           # Shared strict TS configs
```

Why a monorepo: one product, one team, shared types and design tokens between apps, atomic
cross-cutting changes, one CI. pnpm workspaces is the boring minimum; no Turborepo until the build
graph justifies it. The Python app lives in the same repo (shared docs/CI/versions) but outside the
pnpm workspace — uv owns its dependency graph.

## 8. Future pipeline data flow

No live transcription. Everything below happens **after** the lecture.

1. **Record** — phone records via MediaRecorder (chunked, resumable). Client asks web for an
   _upload intent_; web checks auth, ownership, quota; creates `lectures` row (`status: awaiting_upload`)
   and returns presigned multipart URLs.
2. **Upload** — client uploads audio (+ whiteboard photos) **directly to MinIO** (never through
   Next.js bodies). On completion, web verifies objects (size, content-sniffed type), sets
   `status: uploaded`, and calls `POST /internal/jobs`.
3. **Queue** — processing API validates the payload (Pydantic), creates a `jobs` row
   (`status: queued`), enqueues a Celery pipeline task. Idempotency key = lecture ID.
4. **Pipeline stages** (each checkpointed; retry per stage, not per pipeline):
   a. **Probe/normalize** — ffmpeg: validate, transcode to STT-friendly mono audio, split long
   lectures into overlapping chunks.
   b. **Transcribe** — STT adapter → timestamped segments with language tags (fa/en mixed).
   c. **Clean transcript** — LLM adapter: fix ASR errors, punctuation, technical-term normalization
   (Persian + English terms), paragraphing. Timestamps preserved.
   d. **Whiteboard OCR** — OCR adapter on photos → text/diagram blocks, aligned to the timeline by
   capture time where available.
   e. **Generate notes** — LLM adapter produces a **structured document** (validated against a Zod/
   Pydantic schema): headings, paragraphs, LaTeX formulas, callouts, diagram specs, whiteboard
   inserts, optional elaborations clearly marked as added-by-AI.
   f. **Persist** — note document + transcript to `processing` schema; derived artifacts to MinIO;
   embeddings (embeddings adapter + pgvector) for future grounded chat.
5. **Notify** — job status transitions are written to Postgres; the web app streams them to the
   client via SSE (polling fallback). Web Push (self-hosted VAPID) arrives with the PWA phase.
   Failed jobs land in a DLQ for manual review; the user sees a calm Persian error state, never internals.

**Quality gate:** a golden set of real lectures (mixed fa/en, math-heavy, noisy audio) with
hand-made reference notes. Every adapter/model change is scored against it before shipping.
Quality is the product; the harness is how we keep the promise.

## 9. AI adapter interfaces

All adapters live **only in the processing service** (Python). The web app never calls an AI
provider. Selection is configuration (env), never business logic. Conceptual contracts:

```python
class SpeechToText(Protocol):
    async def transcribe(self, audio: AudioRef, *, languages: list[str]) -> Transcript: ...
    # Transcript: timestamped segments, per-segment language, confidence

class TextGenerator(Protocol):
    async def generate(self, prompt: Prompt, *, schema: type[ModelT]) -> ModelT: ...
    # Structured output validated by Pydantic; free text is the exception, not the rule

class Ocr(Protocol):
    async def extract(self, image: ImageRef) -> OcrResult: ...
    # Text blocks + geometry; math-aware output where the provider supports it

class Embedder(Protocol):
    async def embed(self, texts: list[str]) -> list[Vector]: ...
    # Dimension declared by the adapter; stored with model version for re-embedding
```

Rules:

- Adapters implement retries/timeouts at the provider edge; pipelines own stage-level retry policy.
- Every adapter declares capabilities (languages, math support, max duration, cost class) so the
  pipeline can route (e.g. math-heavy lecture → math-capable STT/LLM).
- Every result carries `provider`, `model_version`, `usage` for quality tracking and billing metering.
- A `FakeAdapter` for **tests only** (clearly named, never wired into runtime) — deterministic
  fixtures, so pipeline logic is testable without models or network.
- Provider research (local GPU vs Iranian API vs foreign API) is a separate task; the interface is
  the deliverable that makes that decision reversible.

## 10. Security architecture (summary — enforcement rules in AGENTS.md)

Implemented in Phase 1:

- Session auth, Argon2id (19 MiB, 2 iterations, 1 lane), HttpOnly/Secure/SameSite=Lax cookies,
  30-day absolute / 7-day idle expiry, rotation on login, single-use 30-minute hashed reset tokens.
- CSRF via strict Origin/Referer check on every mutation (plus SameSite=Lax).
- Redis-backed rate limiting + 10-failure/15-minute lockout on login/signup/reset; generic
  errors to prevent enumeration; timing equalization on signup.
- Strict nonce-based CSP via middleware, plus HSTS, X-Frame-Options, nosniff, referrer policy,
  restrictive permissions policy. Dev-only relaxations (eval, ws:) never ship.
- Structured logging (pino) with request IDs and redaction of cookies, authorization, passwords,
  and tokens. User-facing errors are Persian; internals never leak.
- Centralized error pipeline with stable error codes and one API error shape
  (`{ error: { code, message, requestId, detail? } }`).
- API versioning: `/api/v1/*` is the only surface; breaking changes go to `/api/v2`.
- Env validated at boot (Zod, server + client); app refuses to start on invalid config.

Planned for later phases (unchanged): presigned uploads from a separate origin, content-sniffed
types, randomized keys; central ownership scoping (implemented now for users/sessions).

## 11. Testing strategy

Implemented in Phase 1:

- **Unit (Vitest):** password policy, CSRF origin check, provider production-guards — no network/DB.
- **Integration (Vitest, real Postgres + Redis from compose):** env validation, structural
  ownership scoping, the full auth flow (signup/login/logout/reset) and attack paths — brute force
  lockout, session fixation, CSRF, token reuse and expiry, idle/absolute session expiry,
  anti-enumeration. A dedicated `classor_test` database is created and migrated by global setup;
  data is truncated between tests; files run sequentially.
- **Server foundations:** health endpoint connectivity, nonce CSP + HSTS + frame protections.
- **UI:** type-check + lint; visual review via `/design` (dev only), light and dark, mobile + desktop.
- **E2E (plan):** Playwright, self-hosted, RTL assertions, mobile viewport first — next phase.
- **Quality evals:** the golden-lecture harness (§8) is a first-class test suite for AI output.

## 12. Deployment topology (production, later phase)

Single Iranian VPS to start (vertical scaling is fine for a long time): Caddy (TLS, reverse proxy)
→ web (Next.js standalone) + processing API + Celery worker(s) + Postgres + Redis + MinIO, all
Docker, all on a private network; only Caddy publishes ports. MinIO answers on a separate
upload/asset subdomain. Backups: `pg_dump` + MinIO mirror to a second Iranian location. GPU for
local models is a separate box (or an Iranian GPU provider) reached over the private network —
the adapter interface makes that placement decision reversible.

## 14. Upload strategy (recommended, not implemented)

Lectures are minutes-to-hours long and phones are unreliable. The upload path is:

1. Client requests an **upload intent** from the web app (`POST /api/v1/uploads`): auth, ownership,
   quota check; creates the `lecture_sessions`/`audio_files` rows (`status: awaiting_upload`);
   returns presigned S3 multipart URLs for the MinIO bucket on a separate origin.
2. Client uploads **directly to MinIO** in chunks of 8–16 MiB using S3 multipart, with a local
   checkpoint manifest (part number → ETag) persisted in IndexedDB. On failure, resume from the last
   completed part; on success, send `complete` and the web app verifies objects (size, content-sniffed
   type) before enqueueing the pipeline job.
3. Concurrency of 3 parts, exponential backoff with jitter, and a Web Background Sync fallback for
   when the tab is closed mid-upload (PWA). Server-side, the upload intent expires after 24 h and
   stale parts are cleaned by a periodic job.

Considered: the **tus** protocol (self-hosted tusd). It is a cleaner resumable abstraction, but it
requires an extra stateful service and a custom storage bridge to MinIO; S3 multipart is native to
our storage, needs no extra service, and is what most clients already speak. Revisit if part-level
resume proves painful in practice.

## 13. Open Questions (need your input before Phase 1)

1. **AI compute budget:** is a GPU server in Iran (rent/buy) on the table, or API-only at first?
   Dominates the STT/LLM research task and cost model.
2. **Lecture limits:** max length (60/90/120 min?) and max upload size — drives chunking, quotas,
   and pricing tiers.
3. **Payments:** which gateway (ZarinPal / IDPay / NextPay / bank-direct)? And launch pricing tiers?
4. **Hosting:** which Iranian provider for the VPS + domain? Any existing accounts?
5. **CI hosting:** the workflow file is GitHub Actions format; decide GitHub vs self-hosted
   GitLab CE / Gitea Actions inside Iran. (Repo currently has no remote.)
6. **Offline ambition:** is offline _reading_ of notes a launch requirement, or is installable
   PWA + resumable upload enough for v1?
7. **Team:** how many engineers will touch this repo, and is there a review process? Affects how
   strict we make branch protection and the DoD.

## 15. PWA (implemented, Phase 1)

- Web app manifest at `/manifest.webmanifest` (RTL, Persian, standalone, maskable icon).
- Hand-written service worker (`public/sw.js`) with an explicit policy: cache the app shell and
  static assets; never cache `/api/*` or any response/request carrying credentials or Set-Cookie;
  navigations are network-first with offline fallback to `/offline`.
- Installability: Android `beforeinstallprompt` capture + button; iOS "Add to Home Screen" guide.
- Icons are generated placeholders (binder monogram) — to be replaced by real branding; the
  generator is `apps/web/scripts/generate-icons.mjs`.
- Upload strategy: see §14. No upload implementation yet.

## 16. STT model research (Phase 2)

### BuzzASR/persian (Hugging Face)

- **Model card:** Persian fine-tune of Whisper large-v3, license **MIT**.
- **Reported results:** strong WER on Common Voice (clean read speech).
- **Limitation:** Common Voice is clean read speech, not representative of lectures
  (noisy, spontaneous, with English terms, names, and spoken mathematics).
- **Conversion attempt:** tried converting from PyTorch to MLX format using
  `mlx-examples/whisper/convert.py --torch-name-or-path BuzzASR/persian`.
  The model download started but did not complete within 10 minutes (partial
  download: ~319 MB of ~1.5 GB). The conversion could not be verified.
- **Conclusion:** Fell back to `mlx-community/whisper-large-v3-mlx` (standard Whisper
  large-v3 in MLX format). The MlxProvider supports any model path via the
  `STT_MODEL_PATH` environment variable, so switching to a converted BuzzASR
  model later requires only setting the env var — no code change.

### Measured performance (Apple Silicon M4)

- Provider: mlx (mlx-community/whisper-tiny-mlx, ~40 MB)
- 5.0s sine wave: RTF 0.7 (6.2s processing / 5.0s audio, model cached)
- 2.1s English speech: RTF 4.1 (8.5s processing / 2.1s audio)
- Model download (first run): ~2 minutes for whisper-tiny, ~10+ minutes for large-v3
- Note: RTF includes model loading time on first invocation; subsequent calls are faster.
- For a 60-180 minute lecture, expect 1-4 hours of processing with whisper-tiny;
  whisper-large-v3 would be slower but more accurate. GPU server (CUDA provider)
  is needed for production throughput.

### CUDA provider

- Implemented behind the same interface using faster-whisper.
- **Not tested** — no NVIDIA GPU available in development.
- Tests are skipped with an explicit reason.

## 17. Note generation & reading (Phase 3, implemented)

Turns a stored corrected transcript into a validated, block-based structured note document, with
resumable generation, immutable version history, section-level regeneration, and a premium RTL
reading experience. No live LLM endpoint has been configured or tested; everything below was
exercised with the fixture provider and scripted test fakes (`apps/processing/eval/cases.json`,
`tests/fixtures/notes/*`).

### 17.1 Where the state lives

- **Processing is stateless compute.** `POST /internal/notes/generate` and
  `POST /internal/notes/regenerate-section` accept the transcript segments, title, options,
  glossary and an optional budget limit; they return a validated `NoteDocument` (or validated
  section blocks) plus token/latency metadata and warning codes. The service uses no per-user
  database tables for notes and its only persistence is the optional private LLM-call cache
  directory (`PROCESSING_LLM_CACHE_DIR`).
- **Web owns all user data** in the `app` schema and persists every generation result:
  - `notes` — one note per lecture session (`current_version_id` points at the latest version;
    the FK was dropped in migration 0003 so version deletion/ordering is managed in the data
    layer).
  - `note_versions` — append-only immutable documents. Every user-visible change creates a new
    row; history is never mutated. `metadata` stores `operation` (`generation`, `block_edit`,
    `section_regeneration`, `restore`), `quality` (`warnings`, `coverageRatio`, `addedRatio`),
    and provider/model/token/cost/timing facts.
  - `note_generation_runs` — run audit rows (`queued`/`running`/`succeeded`/`failed`) with
    provider estimates and warnings; exposed via `GET /api/v1/notes/{id}/runs/{runId}`.
  - `usage_records` — per-user LLM usage for token budget enforcement.
  - `users.notes_consent_at` — durable consent timestamp for sending lecture text to the LLM.
- All note access goes through the scoped data-access layer (`src/server/data/scope.ts`),
  enforced by ESLint plus integration tests for cross-user denial.

### 17.2 Note schema (single source of truth, three mirrors)

`schemas/note.schema.json` is canonical; `apps/web/src/lib/note-schema.ts` (Zod) and
`apps/processing/src/classor_processing/schemas/note.py` (Pydantic v2) mirror it. Identical
valid/invalid fixtures under `tests/fixtures/notes/` are run by both test suites, proving the
mirrors agree. Blocks are discriminated by `type`: `heading`, `paragraph`, `list`, `definition`,
`theoremRule`, `example`, `displayFormula`, `callout`, `table`, `diagram`, `codeBlock`,
`collapsibleDetails`, `divider`. Every block carries `origin` (`lecture` or `added`),
`sourceRefs`, `uncertain`, and `editedByUser`. The `image` block is reserved for Phase 4 and is
explicitly rejected today (invalid fixture `03-image-block`).

### 17.3 Pipeline (`apps/processing/src/classor_processing/pipeline/generate.py`)

1. **Preprocess** — filters chit-chat segments and keeps original indices for source mapping.
2. **Outline** — one LLM call on the full transcript; returns 2–6 contiguous topics covering all
   segments. The `notes/v1` prompts wrap transcripts in untrusted-data fences (`docs/prompts.md`).
3. **Sections** — one LLM call per topic, producing blocks with `sourceRefs` resolved back to
   transcript-safe references.
4. **Validation/repair** — LaTeX sanity check and diagram referential integrity; invalid
   formulas/diagrams become uncertain callout blocks with warning codes rather than corrupt
   notes. Blocks are validated against the Pydantic schema.
5. **Coverage & faithfulness** — computes `coverage_ratio` (segments cited), `added_ratio`
   (fraction of `added` blocks), and enforces the added-content toggle/cap in code. Warning
   codes: `coverage_gap`, `added_ratio_capped`, `added_blocks_removed`, `invalid_formula`,
   `invalid_diagram`, `invalid_blocks_dropped`, `chitchat_skipped`.
6. **Assembly** — builds `NoteDocument` with model/gateway, prompt template version, token
   usage, estimated cost and stage timings.

Providers live behind `providers/llm.py`: `FixtureLlmProvider` (dev/CI, refuses production) and
`OpenAiCompatibleLlmProvider` (hosted OpenAI-compatible HTTP, stdlib `urllib`, no vendor SDK,
ordered gateway list with per-gateway circuit breaker, retry/backoff with jitter honoring
`Retry-After`, token capture, price-table cost estimation). **The live provider is untested**
because no endpoint was provided; only the fixture and test fakes were exercised.

### 17.4 Resumability, budgets, consent

- **Resumability:** every structured LLM call is cached by SHA-256 of provider, model, system
  prompt, user prompt, schema and temperature (`pipeline/llm_cache.py`). Dev/tests use an
  in-memory cache; setting `PROCESSING_LLM_CACHE_DIR` enables an atomic JSON-on-disk cache so a
  killed generation resumes without re-paying for completed calls (proven by the kill-and-resume
  test). Cached calls do not consume budget.
- **Budgets:** `PROCESSING_LLM_TOKEN_BUDGET_PER_LECTURE` and `_PER_USER` (0 = unlimited) are
  enforced by `TokenBudget`; the web app sums `usage_records` for the user budget and passes the
  remaining amount to processing; the effective limit is the minimum of request/user/lecture
  caps. Exceeding returns a typed error (HTTP 429 from processing) mapped to calm Persian text.
- **Consent:** the first generation for a user requires `privacyConsent: true` and records
  `users.notes_consent_at`; subsequent requests do not ask again. The UI shows the privacy
  notice and requested detail level/added-content options before generating.
- **Concurrency:** per-note Redis lock plus an active-run check reject concurrent generation or
  section regeneration on the same note.
- **Regeneration semantics:** a "section" is a top-level heading through the next heading of
  the same or higher level. Regenerating a section that contains user-edited blocks requires
  `confirmOverwriteEdits: true`; full regeneration likewise requires confirmation when the
  current document contains edits. Regeneration and edits append a new immutable version.
  Block edits set `editedByUser: true`.

### 17.5 Web API (`/api/v1`)

- `POST /api/v1/lectures/{id}/notes` — generate notes from the corrected transcript (consent,
  budget, concurrency, rate limit).
- `GET /api/v1/notes/{id}` — current note + document + version metadata.
- `DELETE /api/v1/notes/{id}` — delete the note and its versions/runs.
- `GET /api/v1/notes/{id}/versions`, `GET .../versions/{versionId}` — history and a specific
  version; `POST .../versions/{versionId}/restore` — restore by appending a new version.
- `PATCH /api/v1/notes/{id}/blocks/{blockId}` — edit one block, append a version.
- `POST /api/v1/notes/{id}/sections/{sectionId}/regenerate` — regenerate one section, append a
  version (optional overwrite-edits confirmation).
- `GET /api/v1/notes/{id}/runs/{runId}` — run status/metadata.

All boundaries validate with Zod (web) and Pydantic (processing); errors use the central
`{ error: { code, message, requestId } }` shape with Persian messages. Logs contain ids, sizes,
latency, status and token counts only — never prompts, transcripts, note text, or keys.

### 17.6 Reading UI (`apps/web/src/components/notes/`)

- `NotesTab` orchestrates load/generate/edit/regenerate/restore/delete; mounted in the lecture
  page behind tabs with `forceMount` (generation state survives tab switches).
- `NoteReader` renders the document at the `--measure-notes` (680px) reading measure with a
  sticky desktop TOC, mobile TOC sheet, quality summary, version history sheet, print action,
  and section regenerate controls on top-level headings.
- `block-renderer.tsx` renders all 13 block types with `lecture`/`added` origin badges,
  `uncertain` and `editedByUser` badges, source-ref lines, and edit actions. Math renders
  client-side with KaTeX (`throwOnError: true`, `trust: false`) and falls back to raw LaTeX code
  on failure; the CSS is bundled from the self-hosted package (no foreign runtime origin).
- API responses are re-validated client-side with Zod (`components/notes/api.ts`); the UI only
  renders structured blocks — never raw HTML or HTML from model output.
- All user-visible strings come from `apps/web/src/i18n/fa.ts`; RTL, keyboard access, light/dark
  tokens per `DESIGN.md`, and print styles (`.print-hide`, break-inside avoidance, light-palette
  print variables) are implemented. Design tokens include `--measure-notes: 680px`.

### 17.7 Eval harness

`pnpm notes:eval` runs `apps/processing/eval/cases.json` through the real pipeline using the
fixture provider (zero network, zero spend) and prints JSON metrics (schema validity, coverage,
added ratio, forbidden-injection leaks, token usage, latency). Live runs require `--live`,
`NOTES_EVAL_LIVE=1`, a configured hosted provider, a price table and a positive
`--max-cost-usd` cap enforced between calls. See `docs/note-quality-rubric.md` and
`docs/prompts.md` for the rubric and prompt-injection policy.

### 17.8 Explicitly out of scope in Phase 3

No flashcards, quizzes, chat, whiteboard photo processing, PDF export, live provider
integration, or payment integration. Image blocks remain reserved for Phase 4.
