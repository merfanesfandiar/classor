# Architecture — Classor (کلاسور)

Status: **Phases 0–3 implemented** (foundations, auth/PWA, audio-to-transcript pipeline, note
generation/notes UI/eval harness). Fixture providers are the default in development, tests and CI.
The local MLX STT provider has been exercised on Apple Silicon with Whisper tiny and small models
(§16, §18); the CUDA provider and the live OpenAI-compatible LLM endpoint remain unconfigured and
untested. This document is the reasoning record; day-to-day rules live in `AGENTS.md`, visual rules
in `DESIGN.md`. See §18 for the audio-to-transcript phase and §17 for the Phase 3 note architecture
as built.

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
  unreachable when an upload completes, the web app marks the job `failed` with
  `failureCode: PROCESSING_UNAVAILABLE` (dead-lettered) and marks the lecture `failed`; the upload
  itself is durable in MinIO, so the user can press retry once the service is back, which resets
  the job and re-enqueues the same job id (§18).
- **Durable state lives in web PostgreSQL, not Redis.** The Celery message carries only the job
  id; claim, attempt count, stage, checkpoint (completed STT chunks), cancellation state, raw and
  corrected transcripts are rows in the `app` schema. Losing a queue message never loses completed
  work, and the web retry/cancel controls act immediately on the database.

## 6. Data ownership

One PostgreSQL instance, two schemas, two roles (least privilege):

- `app` schema — owned by the web role. **All user-owned data lives here, including the
  transcription pipeline's durable state** (jobs, checkpoints, transcripts).
- `processing` schema — owned by the processing role, reserved for future worker-side tables
  (embeddings, analytics). No tables or Alembic migrations are implemented there yet; the
  processing service currently stores no user data.
- The web role never reads the `processing` schema, and the processing role never touches `app`
  tables directly. The worker reads job inputs and writes progress/results exclusively through
  token-authenticated internal HTTP callbacks on the web app (§18).
- Migrations: drizzle-kit manages `app`. If a future worker-side table is added, Alembic manages
  `processing` — two tools, two schemas, no overlap.

### Implemented now (web `app` schema)

- `users` (incl. `notes_consent_at`), `sessions`, `password_reset_tokens` — auth and consent.
- `courses`, `lecture_sessions`, `audio_files`, `processing_jobs`, `transcripts`,
  `transcript_segments`, `glossary_terms` — courses, lectures, multipart upload state, durable
  job state/checkpoints, raw + corrected transcripts and per-course glossary correction terms.
- `notes`, `note_versions` (immutable history), `note_generation_runs`, `usage_records` — Phase 3
  note generation and metering; owned by the web app (§17).

Ownership is enforced structurally: all user-owned access goes through `forUser(userId)` in
`src/server/data/scope.ts`, which injects the owner predicate by construction. ESLint bans importing
`src/server/db` outside `src/server/data`. Integration tests prove cross-user reads, edits, cancels,
retries, playback URL requests and deletes fail.

The processing service does not read or write user data in the database for transcription or note
generation: it is stateless compute. For a claimed job the worker downloads the audio through a
short-lived signed URL returned by the internal claim endpoint, and writes results to the job id it
was given; it never sends or chooses a `userId`. Ownership of the job is resolved from the job row on
the web side.

### Remaining planned tables (design only — not implemented)

Relationships and the ownership rule for each:

- `note_assets` (whiteboard photos) — `note_id` FK, storage key. Owned transitively.
- `flashcards`, `quizzes` — `note_id` FK, owned transitively.
- `chat_threads`, `chat_messages` — `user_id` + optional `course_id`/`lecture_session_id`; messages
  owned via thread ownership.
- `subscriptions` — `user_id` FK, plan, status, period. Owned via `user_id`.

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

## 8. Pipeline data flow

Everything happens **after** the lecture; there is no live streaming. The audio-to-transcript half
is implemented (detailed in §18); note generation is implemented as an on-demand endpoint (§17).
Whiteboard OCR, embeddings/pgvector and push notifications remain future work.

1. **Record or choose file** — the client creates a lecture in a course, records audio in-app as a
   best-effort convenience (MediaRecorder, 5 s chunks persisted to IndexedDB `classor-recordings`
   so a reload can recover them) or picks an existing audio file. Background recording while the
   phone is locked is not reliable on mobile browsers and the UI says so honestly.
2. **Upload intent + direct-to-MinIO multipart upload** — `POST /api/v1/lectures/{id}/audio`
   validates ownership, extension allowlist, configured size limits, rate limit and concurrent
   pending-upload cap; it creates a pending `audio_files` row and a MinIO multipart upload with a
   randomized key, and returns part geometry. The browser uploads parts (default 16 MiB, 2
   concurrent, progress per part, 3 attempts per part) directly to MinIO using short-lived
   presigned URLs. The server is the source of truth for uploaded parts (`GET .../parts` lists
   MinIO parts); resuming after a reload means selecting the same file name + size, and only
   missing parts are uploaded.
3. **Complete + content validation** — `POST /api/v1/lectures/{id}/audio/{audioFileId}/complete`
   checks part count and total size, completes the multipart upload, downloads the object and
   validates it **by content** with `ffprobe` (audio stream present, valid positive duration,
   duration limit). Container-header duration is preferred; when a container has no header
   duration (browser `MediaRecorder` WebM), duration is derived from packet timestamps with
   early stop past the configured limit. Invalid/corrupt uploads are deleted and the pending row
   removed. On success the
   audio row becomes `uploaded`, the lecture gets its duration, a `processing_jobs` row is created
   (or reset), and the web app calls processing `POST /internal/jobs` with only ids + storage key.
4. **Queue** — processing validates the payload (Pydantic) and enqueues Celery task
   `classor.process_lecture_job(job_id)` on Redis. Redis is only a delivery mechanism; job state,
   attempts and checkpoint live in web PostgreSQL (§5.1).
5. **Transcription stages** (worker claims the job through the web internal API, checkpointed):
   a. **Prepare** — download the audio through a short-lived signed URL, normalize to 16 kHz mono
   PCM WAV with ffmpeg, probe duration (reject over the configured maximum), split into
   overlapping chunks (default 30 s with 2 s overlap) preferring detected speech pauses.
   b. **Transcribe** — per chunk, call the configured STT adapter (`fixture`, `mlx`, or untested
   `cuda`) with language hint and glossary as initial prompt. After each chunk the clamped
   segments are stored in the job checkpoint via the web internal API, so a killed worker
   resumes without re-transcribing completed chunks.
   c. **Merge + raw transcript** — merge chunks removing overlap word repetition, then store the
   immutable `raw` transcript version.
   d. **Correct transcript** — deterministic Layer 1 (Persian normalization + glossary
   replacements) followed by LLM Layer 2 in windows with strict validation (same segment
   count, identical timestamps, per-segment similarity and total length limits). Any LLM error
   or over-editing rejects the whole LLM pass and keeps the deterministic result. Store the
   `corrected` transcript version, then mark the job `ready`.
6. **Status & control** — the lecture workspace polls the lecture/audio/job state every 2 s while a
   job is active (no SSE or Web Push yet) and renders a stage stepper. Cancel records `cancelled`
   - `cancelRequestedAt` immediately in the web DB; the worker sees `409 CANCELLED` on its next
     callback and stops without a failure callback. Retry resets a failed/cancelled job to `uploaded`
     (attempt count 0, checkpoint preserved) and re-enqueues it. Transient worker errors retry with
     Celery exponential backoff up to `maxAttempts` (default 3); terminal errors
     (`AUDIO_TOO_LONG`, `CORRECTION_FAILED`) or exhausted attempts are dead-lettered. Users see calm
     Persian messages, never internals.
7. **Reading** — the transcript panel plays the lecture through short-lived signed URLs fetched
   from `/api/v1/lectures/{id}/audio/playback` (refreshed before expiry), seeks the audio from
   segment timestamps, highlights the active segment, toggles raw vs corrected, and edits text of
   corrected segments only (raw is immutable). Uncertain segments are highlighted. A per-course
   glossary editor manages canonical terms + known mis-transcriptions that feed correction.
8. **Note generation (Phase 3)** — on demand from the corrected transcript via `POST
/api/v1/lectures/{id}/notes`; see §17. The audio pipeline never triggers note generation
   automatically.

Future: whiteboard OCR, embeddings for grounded chat, SSE/Web Push progress, automatic scheduling
of the audio-retention cleanup endpoint, Background Sync for uploads.

**Quality gate:** a golden set of real lectures (mixed fa/en, math-heavy, noisy audio) with
hand-made reference notes/transcripts. Every adapter/model change is scored against it before
shipping; the STT eval harness (§16) and note eval harness (§17.7) exist for this purpose. Quality
is the product; the harness is how we keep the promise.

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

Implemented adapters (selected only by env/config, never by business logic):

- **STT** (`providers/stt.py`, contract `SpeechToTextProvider.transcribe(audio_path, language,
glossary, word_timestamps)`): `FixtureProvider` (deterministic fixture JSON in
  `fixtures/stt/`, synthetic timestamped lines when no fixture matches, simulates
  timeout/empty/corrupt failures by filename, refused in production), `MlxProvider`
  (`mlx-whisper` on Apple Silicon; local path or Hugging Face repo id; returns segment
  confidence `exp(avg_logprob)`; tested locally with tiny/small models, §16) and `CudaProvider`
  (`faster-whisper` on NVIDIA, **untested**, optional dependency not installed).
- **LLM** (`providers/llm.py`, `LlmProvider.generate_structured`): `FixtureLlmProvider`
  (dev/CI, refused in production) and `OpenAiCompatibleLlmProvider` (stdlib HTTP, ordered gateway
  failover, retries, token capture, price table; **untested live**). It powers both transcript
  correction (windowed, validated, with deterministic fallback) and Phase 3 note generation.
- Environment selection: `PROCESSING_STT_PROVIDER=fixture|mlx|cuda`,
  `PROCESSING_STT_MODEL_PATH`, `PROCESSING_STT_LANGUAGE`, `PROCESSING_LLM_PROVIDER=fixture|openai-compatible`,
  validated at boot; fixture providers are rejected when `PROCESSING_ENVIRONMENT=production`.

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

Implemented in Phase 2 (audio upload + transcript pipeline):

- Upload intents are rate-limited per user/hour, capped for concurrent pending uploads, and enforce
  size/duration limits from validated env. The extension allowlist is only a cheap early check;
  the completed object is validated **by content** with ffprobe (audio stream, duration) before it
  is accepted.
- Audio is uploaded direct-to-MinIO using presigned multipart URLs against the configured
  `S3_PUBLIC_ENDPOINT`; it is never proxied through Next.js bodies. Storage keys are randomized.
  Content validation accepts header durations, and falls back to streaming packet timestamps for
  headerless containers such as `MediaRecorder` WebM (the scan stops early once the configured
  duration limit is exceeded). The CSP `connect-src`/`media-src` allows exactly that one configured storage origin (no wildcard,
  no third-party origins), and `X-Frame-Options`, `nosniff`, referrer policy and permissions policy
  stay on every response.
- Playback uses short-lived signed URLs (`AUDIO_URL_TTL_SECONDS`, default 300 s) issued only after
  an owner-scoped lookup and `Cache-Control: no-store`; the transcript UI refreshes before expiry.
  There is no public bucket and no app-origin inline serving of uploads.
- Uploaded audio retention follows `AUDIO_RETENTION_DAYS` (`0` = keep forever): on completion the
  lecture gets `audioDeleteAfter`; `POST /api/v1/internal/retention/cleanup` (internal token)
  deletes expired objects and stamps `audioDeletedAt`, after which playback returns not found. The
  cleanup endpoint must be scheduled by the operator (no scheduler ships yet).
- Internal processing endpoints on the web (`/api/v1/internal/processing/jobs/*`) authenticate with
  `X-Internal-Token` compared via `timingSafeEqual`, accept no `userId` from the caller, resolve
  ownership from the job row, and return `Cache-Control: no-store`. The processing service accepts
  `X-Internal-Token` on `/internal/*` the same way and is meant for the private network only.
- Transcript edits: raw transcript version is immutable; only corrected segments are editable, and
  transcript version transitions are restricted to the forward processing states. Incoming segment
  timelines are validated (non-negative bounded durations, non-decreasing starts, non-empty text)
  before storage; raw/corrected replacement is idempotent per `(lecture, version)` for retries.
- Workers and internal handlers log ids, stages, sizes, counts, latency and error codes — never
  transcript/note text, audio bytes, signed URLs, tokens or passwords. User-facing failure reasons
  are calm Persian messages stored on the job; internals stay in server logs with a request id.
- Cancel takes effect immediately in the web DB and workers check it on every callback; retry and
  delete are owner-scoped. Permanent delete of a lecture cascades its audio object and rows through
  the scoped layer.

Planned for later phases (unchanged): whiteboard uploads/OCR, payment integration, and production
reverse-proxy hardening.

## 11. Testing strategy

Implemented in Phase 1:

- **Unit (Vitest):** password policy, CSRF origin check, provider production-guards — no network/DB.
- **Integration (Vitest, real Postgres + Redis from compose):** env validation, structural
  ownership scoping, the full auth flow (signup/login/logout/reset) and attack paths — brute force
  lockout, session fixation, CSRF, token reuse and expiry, idle/absolute session expiry,
  anti-enumeration. A dedicated `classor_test` database is created and migrated by global setup;
  data is truncated between tests; files run sequentially.
- **Server foundations:** health endpoint connectivity, nonce CSP + HSTS + frame protections.
- **Audio pipeline (Phase 2):** Python unit tests for audio normalization/chunking/merging, fixture
  and provider contracts (MLX contract test is skipped unless `CLASSOR_RUN_MLX_TEST=1` with cached
  weights; CUDA skipped with an explicit no-GPU reason), correction normalization/glossary/LLM
  validation with golden fixtures including over-edit rejection, worker pipeline tests for full
  checkpointed runs, kill-and-restart resume without re-transcribing completed chunks, retry/
  dead-letter, cancel, permanent audio-too-long, and STT eval CLI tests. Web integration tests
  (real Postgres + Redis + MinIO) cover upload intents/limits, multipart complete content
  validation, upload attack paths, job state machine, cancel/retry/delete, internal-token rejection,
  raw transcript immutability and cross-user ownership denial; unit tests cover upload helpers,
  Persian format helpers, glossary text parsing and the eval/formatters, plus the audio content
  probe against real ffmpeg/ffprobe output (header duration, headerless streamed WebM via packet
  timestamps, and corrupt content rejection).
- **STT evaluation:** `pnpm stt:eval` measures WER, CER, technical-term accuracy, RTF and a
  side-by-side diff against optional reference transcripts; fixture runs are zero-network and
  deterministic (§16).
- **UI:** type-check + lint + unit tests; visual review via `/design` (dev only), light and dark,
  mobile + desktop; browser verification confirmed same-origin-only runtime requests (plus the
  configured storage origin when uploading/playing audio) and light/dark screenshots for the
  dashboard, lecture workspace, transcript and glossary.
- **E2E (plan):** Playwright, self-hosted, RTL assertions, mobile viewport first — next phase.
- **Quality evals:** the golden-lecture harness (§8) is a first-class test suite for AI output.

## 12. Deployment topology (production, later phase)

Single Iranian VPS to start (vertical scaling is fine for a long time): Caddy (TLS, reverse proxy)
→ web (Next.js standalone) + processing API + Celery worker(s) + Postgres + Redis + MinIO, all
Docker, all on a private network; only Caddy publishes ports. MinIO answers on a separate
upload/asset subdomain. Backups: `pg_dump` + MinIO mirror to a second Iranian location. GPU for
local models is a separate box (or an Iranian GPU provider) reached over the private network —
the adapter interface makes that placement decision reversible.

## 14. Upload strategy (implemented)

Lectures are minutes-to-hours long and phones are unreliable. The implemented path:

1. Client requests an **upload intent** from the web app (`POST /api/v1/lectures/{id}/audio`):
   auth, ownership, extension allowlist, configured size/duration limits, rate limit and
   concurrent-pending-upload cap; creates a pending `audio_files` row + MinIO multipart upload and
   returns presigned part geometry. `GET .../audio` exposes an unfinished pending upload so the UI
   can offer "resume" after a reload.
2. Client uploads **directly to MinIO** in parts (default 16 MiB, S3 multipart; 2 concurrent parts,
   per-part progress, 3 attempts per part) using short-lived presigned URLs from
   `POST .../audio/{audioFileId}/parts`. The server stays the source of truth for uploaded parts
   (`GET .../parts` lists MinIO parts and returns the missing part numbers), so after a network
   loss or tab reload selecting the same file name + size uploads only missing parts. On
   completion, `POST .../complete` verifies parts and total size, downloads the object and validates
   content with ffprobe (audio stream, duration) before enqueuing the pipeline job.
3. Limits are configuration (`UPLOAD_MAX_SIZE_BYTES`, `UPLOAD_MAX_DURATION_SECONDS`,
   `UPLOAD_PART_SIZE_BYTES`, `UPLOAD_MAX_CONCURRENT`, `UPLOAD_RATE_LIMIT_PER_HOUR`). The upload
   intent does not currently expire automatically and orphaned multipart uploads / pending rows
   are not cleaned by a scheduled job yet; only audio retention (after successful processing) has a
   cleanup endpoint (§10).

Considered and deferred: **tus** (cleaner resumable abstraction, but extra stateful service and a
custom storage bridge; S3 multipart is native to our storage), Web Background Sync for
closed-tab uploads, and client-side IndexedDB upload manifests (the server-side MinIO part list
currently provides resume). In-app recording stores 5 s MediaRecorder chunks in IndexedDB
(`classor-recordings/recordings`) so a reload can recover a recording that has not yet been
uploaded; this is best-effort and not reliable while a mobile browser is backgrounded or the phone
is locked.

Revisit if part-level resume proves painful in practice.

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
- Upload path: see §14 and §18 (implemented: resumable multipart upload, in-app recorder with
  IndexedDB chunk recovery, processing stepper, transcript reader/editor).

## 16. STT model research, providers and evaluation (Phase 2)

### BuzzASR/persian (Hugging Face)

- **Model card:** Persian fine-tune of Whisper large-v3, license **MIT**.
- **Reported results:** strong WER on Common Voice (clean read speech).
- **Limitation:** Common Voice is clean read speech, not representative of lectures
  (noisy, spontaneous, with English terms, names, and spoken mathematics).
- **Conversion attempt:** tried converting from PyTorch to MLX format using
  `mlx-examples/whisper/convert.py --torch-name-or-path BuzzASR/persian`.
  The model download started but did not complete within 10 minutes (partial
  download: ~319 MB of ~1.5 GB). The conversion could not be verified.
- **Conclusion:** Fell back to standard MLX-format Whisper models. `MlxProvider`
  accepts any model path/repo id via `PROCESSING_STT_MODEL_PATH` (or `--model` in
  the eval CLI), so switching to a converted BuzzASR model later requires only
  setting the env var — no code change.

### Implemented providers (`apps/processing/src/classor_processing/providers/stt.py`)

- `FixtureProvider` — default for development/tests/CI; deterministic segment
  fixtures from `fixtures/stt/` or synthetic timestamped lines, simulates
  timeout/empty/corrupt failures by filename; refused in production.
- `MlxProvider` — runs `mlx-whisper` on Apple Silicon. Accepts a local directory
  or Hugging Face repo id. Passes the language hint and the course glossary as
  `initial_prompt`; confidence is `exp(avg_logprob)`. Weights are downloaded by
  `apps/processing/scripts/fetch-stt-model [repo_id] [dest_dir]` (default
  `~/.cache/classor/models/<name>`); weights are never committed (`models/` is
  gitignored).
- `CudaProvider` — `faster-whisper` on NVIDIA. Implemented behind the same
  interface. **Not tested** — no NVIDIA GPU available in development, and the
  optional `faster-whisper` dependency is not installed. Contract test is skipped
  with an explicit reason.

### Measured performance (Apple Silicon M4, MacBook Air 16 GB)

All numbers below were measured on this development machine with `mlx-whisper
0.4.3` through `pnpm stt:eval` (`processing_s` is wall time around
`provider.transcribe` for the whole file, including cold model load; RTF =
processing time / audio duration). Earlier baseline smoke numbers on 5 s / 2.1 s
clips (RTF 0.7–4.1) were dominated by one-off model loading and are superseded
by these longer runs.

| Model (local path)                        | Audio                                        | Duration | Processing | RTF    | Segments |
| ----------------------------------------- | -------------------------------------------- | -------- | ---------- | ------ | -------- |
| `mlx-community/whisper-tiny-mlx`          | 28 s generated sine (smoke test, not speech) | 28.00 s  | 2.66 s     | 0.095  | 1        |
| `mlx-community/whisper-tiny-mlx` (~71 MB) | 315.17 s Persian speech, no reference        | 315.17 s | 37.41 s    | 0.1187 | 37       |
| `whisper-small-mlx` / local dir (481 MB)  | 315.17 s Persian speech, no reference        | 315.17 s | 33.16 s    | 0.1052 | 98       |

- The 315 s sample is a public-domain Persian recitation from Wikimedia Commons
  (`Hekayat+intro.mp3`, 157.6 s) looped twice and converted to 16 kHz mono WAV.
  It is speech, but classical poetry — not a university lecture and not
  technical Persian. No reference transcript exists for it, so WER/CER/term
  accuracy are `null` (unscored); the report contains only the RTF/timing and
  hypothesis.
- **Quality is not established by these runs.** The tiny model output is
  unusable and the small model hypothesis still shows many Persian errors on
  this audio; tiny/small are latency measurements only, not a model
  recommendation. A larger / Persian-tuned model plus a golden lecture set with
  hand transcripts is required before choosing STT.
- Download throughput from Hugging Face observed here was ~1.6 MB/s. Model
  sizes: tiny ~71 MB (cached), base `weights.npz` 143 MB, small `weights.npz`
  481 MB (completed in ~5 min), medium `weights.npz` 1.52 GB, large-v3
  `weights.npz` 3.08 GB, large-v3-turbo `weights.safetensors` 1.61 GB. The
  large-v3 / turbo downloads did not complete in this environment, so **no
  large-model RTF or quality is claimed**. For a 60–180 minute lecture at these
  RTFs, small models would take roughly 6–20 minutes on this machine; the worker
  further reduces peak cost via VAD chunking and resumable checkpoints.

### STT evaluation harness

- `pnpm stt:eval` → `scripts/stt-eval` (sets harmless env defaults so no
  services are needed, then runs `python -m classor_processing.stt_eval` with
  `uv`). Default provider is `fixture` (zero network/spend); real providers are
  opt-in via `--provider mlx|cuda --model <path-or-repo>` and not used by
  default. Inputs: `--audio file ...` and/or `--audio-dir dir`; optional
  `--reference-dir dir` with `<stem>.txt` reference texts; `--glossary
fixtures/glossary.json` for expected technical terms; `--language fa`.
- Metrics per file and mean: **WER** (word edit distance after Persian
  normalization), **CER** (character edit distance), **technical-term
  accuracy** (glossary terms present in the reference that appear in the
  hypothesis), **RTF** (`processing_s / duration_s`), plus a word-level
  side-by-side diff in the Markdown report. Markdown contains reference /
  hypothesis / diff; JSON contains only metrics and ids (no transcript text).
- Fixture run on a 28 s synthetic calculus sample with the fixture reference
  (`docs/stt-eval-fixture-report.md` / `.json`): WER 0.000, CER 0.000,
  technical-term accuracy 1.000, RTF ~0.00001. This proves the scoring/report
  plumbing only — it is not evidence of any real model's accuracy.
- Unverified / gaps: no real-lecture golden set or reference transcript yet; no
  CUDA run; no comparison against Persian fine-tuned models (e.g. converted
  BuzzASR); no noise/mixed-language/math benchmark; the scorer's normalization
  is basic (Persian character unification + punctuation stripping), so
  homophone/spacing errors are not weighted specially.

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

## 18. Audio-to-transcript pipeline (Phase 2, implemented)

End-to-end flow: upload audio (existing file or best-effort in-app recording) → resumable
multipart upload direct to MinIO → content validation → durable job row + Celery enqueue →
worker claims job, normalizes/chunks audio, transcribes with checkpoints, merges, stores raw
transcript, corrects (deterministic + validated LLM with fallback), stores corrected transcript →
lecture workspace shows stepper and transcript with audio playback/editing; per-course glossary
editor feeds correction. No note generation happens automatically.

### 18.1 Web data model (migration `0005_known_the_enforcers`)

- `audio_files` additions: `status` (`pending` → `uploaded`; pending rows are deleted on abort or
  validation failure), `upload_id`, `part_size_bytes`, `parts_count`, `uploaded_at`; unique
  storage key, upload-id index. Pending rows hold multipart state until complete; only uploaded
  rows are usable for playback/processing.
- `lecture_sessions` additions: `audio_delete_after`, `audio_deleted_at` for retention.
- `processing_jobs` additions: `failure_code`, `cancel_requested_at`, `dead_lettered_at`,
  `locked_at`, `worker_id`; unique per lecture (one job row per lecture). Statuses: `uploaded` →
  `preparing` → `transcribing` → `correcting` → `ready`, plus `failed` and `cancelled`. Checkpoint
  JSON stores `{ version, chunks: { "<startMs>-<endMs>": [segments…] } }`.
- Uniqueness for correctness: `(lecture_session_id, version)` on `transcripts`,
  `(transcript_id, segment_index)` on `transcript_segments`, `(course_id, canonical)` on
  `glossary_terms`; transcript replacement is idempotent for retries.
- All access goes through `forUser(userId)` scoped data modules (`audio.ts`, `processing-jobs.ts`,
  `processing.ts`, `transcripts.ts`, `glossary.ts`); processing-side internal callbacks resolve the
  job without a user id and the worker never touches Postgres.

### 18.2 State machine and resumability

- **Claim** (`POST /internal/processing/jobs/{jobId}` on web; worker uses web client): atomically
  moves `uploaded`/`failed` (not dead-lettered) into `preparing`, increments `attempt_count`, sets
  `locked_at`/`worker_id`, returns job + lecture + audio metadata + a short-lived signed audio URL +
  course glossary. Not claimable returns `409 NOT_CLAIMABLE` (worker stops quietly); cancelled jobs
  return `409 CANCELLED`.
- **Progress** (`PATCH .../jobs/{jobId}`): only forward stage transitions allowed (`preparing` →
  `transcribing` → `correcting`); once `cancel_requested_at` is set every callback returns
  `409 CANCELLED`, so cancellation is immediate without waiting for STT to finish.
- **Checkpointing**: worker normalizes to 16 kHz mono WAV, probes duration (reject > 3 h default),
  splits into overlapping 30 s chunks preferring ffmpeg-detected silences, and after each chunk
  persists clamped segments to the job checkpoint before starting the next. A kill/restart
  resumes from the checkpoint and skips completed chunks (tested in `test_worker_pipeline.py`).
- **Persistence order**: completed chunks → merged raw transcript (PUT) → correction → corrected
  transcript (PUT) → complete. Raw and corrected are separate immutable-at-API versions; retries
  replace idempotently. Raw transcripts are never editable by users.
- **Correction**: Layer 1 normalizes Persian characters (Arabic yeh/kaf/heh/digits, ZWNJ prefixes,
  spacing around punctuation) and applies course glossary replacements longest-first with word
  boundaries. Layer 2 calls the LLM provider per 10-segment window asking for JSON `{lines: [...]}`;
  the whole pass is rejected and falls back to Layer 1 if any window errors, changes line count or
  timestamps, empties a line, drops segment similarity below 65% (max 35% edit), or changes total
  length outside 0.75–1.35×. `[?]` markers flag uncertain segments. Correction failure is permanent
  (`CORRECTION_FAILED`) and dead-letters the job rather than producing a silently wrong transcript.
- **Completion**: `POST .../complete` marks `ready` and, when `AUDIO_RETENTION_DAYS > 0`, sets
  `audio_delete_after`. `POST .../fail` stores `failure_code`, calm Persian reason and
  `dead_lettered`. Worker maps failures: callback/auth failure → transient `TRANSCRIPTION_FAILED`
  retry; permanent errors (`AUDIO_TOO_LONG`, `CORRECTION_FAILED`) → dead-letter immediately;
  other exceptions retry until `attempt_count >= max_attempts` (3) then dead-letter. Celery
  `process_lecture_job` retries with exponential backoff (`PROCESSING_RETRY_BACKOFF_SECONDS`,
  capped exponent 5, `max_retries=10`). The web retry endpoint resets failed/cancelled jobs to
  `uploaded` (attempts 0, checkpoint preserved) and re-enqueues; if processing is unreachable it
  leaves the job dead-lettered with `PROCESSING_UNAVAILABLE`.
- **Worker transport**: `HttpWebClient` uses Python stdlib `urllib` (no extra runtime dependency)
  against `PROCESSING_WEB_INTERNAL_URL` with `X-Internal-Token`; audio download uses the signed URL.
  `RecordingWebClient` is a test fake for deterministic worker tests. Celery is started with
  `celery -A classor_processing.tasks:celery_app worker`; `scripts/dev.sh` starts a solo worker for
  local development.

### 18.3 Web API (all `/api/v1`, session + CSRF + scoped ownership)

- `GET /lectures/{id}/audio` — uploaded audio summary, pending upload (with server-listed uploaded
  part numbers), current job summary. `POST /lectures/{id}/audio` — create upload intent (validates
  extension/size; rate limit; pending concurrency cap; creates MinIO multipart + pending row).
  `DELETE /lectures/{id}/audio/{audioFileId}` — abort/discard a pending upload.
- `GET /lectures/{id}/audio/{audioFileId}/parts` — uploaded/missing part numbers from MinIO.
  `POST .../parts` — presign requested missing parts.
- `POST /lectures/{id}/audio/{audioFileId}/complete` — verify parts/size by content via ffprobe,
  mark uploaded, create job, enqueue. `AUDIO_ALREADY_UPLOADED`, `UPLOAD_NOT_FOUND`,
  `UPLOAD_MISMATCH`, `UPLOAD_LIMIT_REACHED`, `INVALID_AUDIO`, `AUDIO_TOO_LARGE`,
  `RATE_LIMITED`, `VALIDATION_FAILED` are mapped to Persian messages.
- `GET /lectures/{id}/audio/playback` — owner-scoped short-lived signed playback URL.
- `POST /lectures/{id}/cancel` — immediate cancellation request. `POST /lectures/{id}/retry` —
  reset + re-enqueue failed/cancelled job (503 if processing unreachable).
- `GET /lectures/{id}/transcript?version=raw|corrected` — transcript + ordered segments;
  `PATCH /lectures/{id}/transcript/segments/{segmentId}` — edit one corrected segment's text
  (raw rejected; timeline/version validated).
- `GET/POST /glossary`, `PATCH/DELETE /glossary/{id}` — per-course canonical terms and
  mis-transcriptions, owner-scoped, validated (Zod + shared parser for canonical/mis lists).
- Internal web endpoints (token only, no-store): `GET/POST/PATCH
/internal/processing/jobs/{jobId}`, `POST .../complete`, `POST .../fail`,
  `POST /internal/retention/cleanup`. Processing internal: `POST /internal/jobs` enqueues;
  existing `/internal/notes/*` unchanged.

### 18.4 Lecture workspace UI (`apps/web/src/components/lectures/`)

- `/dashboard` groups lectures by course with status badges, duration/date, glossary link and
  create-lecture flow (create course inline, no navigation loops).
- `/lectures/{id}` (`LectureWorkspace`): header with course/title/status, permanent delete dialog
  explaining audio/transcripts/notes removal; upload panel (file picker + resume card for pending
  upload; discard with confirmation); in-app recorder (MediaRecorder with 5 s chunks stored in
  IndexedDB, recover-after-reload card, delete stored chunks after successful upload/complete,
  honest Persian warning about mobile background/lock; HTTPS required; supported MIME negotiation);
  processing stepper (upload → prepare → transcribe → correct → ready, progress, cancel while
  active, retry on failure/cancelled, calm Persian failure text); tabs for transcript and Phase 3
  notes.
- `TranscriptPanel`: corrected/raw toggle, audio player using short-lived signed URL (refreshed
  before expiry, retry on reload failure), per-segment play-from-timestamp + active-segment
  highlight, edit only corrected segments (textarea save/cancel, PATCH, optimistic states, error
  text), edited and uncertain badges. Audio is not re-downloaded through the app origin.
- `/glossary` + `GlossaryEditor`: course selector, add canonical + comma/،/؛/، separated
  mis-transcriptions, edit, delete with confirmation dialog, toasts, loading/empty/error states.
- All visible strings come from `apps/web/src/i18n/fa.ts`; numerals formatted with
  `Intl.NumberFormat("fa-IR")` via `format.ts`; Tailwind tokens from `packages/ui/src/tokens.css`
  per `DESIGN.md`; light/dark token-based; Radix Dialog/Tabs/Select/Toast primitives; keyboard
  accessible; polling paused when no active job/pending upload.
- Verified in the in-app browser (dev server): dashboard, lecture workspace, upload with a 6 s
  M4A sample, job completion through a locally started Celery worker (fixture STT + LLM
  correction), transcript raw/corrected switching, corrected-segment edit, raw tab showing no edit
  control (raw-edit rejection is covered by API integration tests), glossary add/edit/delete
  confirm, permanent delete confirmation, `/design`, light and dark screenshots. Network origins
  observed on dashboard/glossary pages were only `http://localhost:3000` (plus `data:` SVG from
  Next dev tooling); configured runtime origins are app + configured storage
  (`S3_PUBLIC_ENDPOINT`, localhost MinIO in dev) only — no foreign origins. A production-build
  network audit and real-device mobile browser checks were not performed.

### 18.5 Known limitations and unverified items (Phase 2)

- **Real phone recording is unverified.** MediaRecorder/IndexedDB code paths were exercised in
  desktop Chromium headless-style browser checks, not on physical iOS/Android devices; background
  and lock-screen behavior is explicitly disclaimed in the UI. HTTPS is required for microphone
  access (`localhost` excepted in dev).
- **CUDA provider is untested** (no NVIDIA GPU; optional `faster-whisper` not installed; test
  skipped with reason).
- **Live LLM correction is untested** (no endpoint/key configured; fixture provider used in tests
  and the browser run). The deterministic layer is fully tested.
- **STT quality for Persian technical lectures is not measured.** Only fixture scoring and MLX
  tiny/small RTF on non-lecture Persian audio were run; no golden reference transcript exists yet
  (§16). Tiny/small models are not recommended for production quality.
- **Large-model MLX download was not completed** in this environment (3.08 GB / 1.61 GB at
  ~1.6 MB/s); no large-v3/turbo RTF or quality claim.
- **Upload resume UX** requires reselecting the same file name + size after reload; there is no
  Background Sync, no upload-intent expiry cleanup, and no scheduler for the retention cleanup
  endpoint.
- **Progress uses polling** (2 s) — no SSE/Web Push yet.
- **Upload CORS config** in `compose.yaml` allows `http://localhost:3000` for dev; production must
  configure the separate asset origin and CORS/CSP accordingly.
- **Quota/billing tiers** are not implemented; upload limits are configuration.
- **Note generation** remains explicit user-triggered Phase 3 behavior and was not changed in this
  phase.
