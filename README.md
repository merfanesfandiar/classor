# Classor

**Clean study notes, straight from the lecture.**

Classor is a Persian-first (RTL) progressive web app for Iranian university students. A student
records a full lecture on their phone, uploads it after class, and receives clean, richly
structured study notes: headings, paragraphs, definitions, formulas, diagrams, examples, and
clearly marked explanations added by the app. The product is designed to run entirely on servers
inside Iran, with no foreign runtime dependencies.

> **Status:** Phases 0–3 are implemented: foundations, authentication/PWA, the audio-to-transcript
> pipeline, and the note-generation/reading pipeline. AI providers are adapter-based; all tests
> and default development runs use deterministic fixture providers. No live AI provider has been
> configured or evaluated yet.

---

## Table of contents

- [What works today](#what-works-today)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Repository layout](#repository-layout)
- [Prerequisites](#prerequisites)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Common commands](#common-commands)
- [How note generation works](#how-note-generation-works)
- [Note document model](#note-document-model)
- [HTTP API](#http-api)
- [Notes reading experience](#notes-reading-experience)
- [Quality evaluation](#quality-evaluation)
- [Testing and quality gates](#testing-and-quality-gates)
- [Security and privacy](#security-and-privacy)
- [Design system](#design-system)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [Documentation](#documentation)
- [License](#license)

---

## What works today

- **Accounts and sessions** — signup, login, logout, logout-all, password reset, opaque
  server-side sessions in HttpOnly cookies, Argon2id password hashing.
- **Courses and lectures** — create courses and lecture sessions, upload lecture audio as a
  resumable multipart upload directly to S3-compatible storage (MinIO in development), track
  processing status.
- **Audio-to-transcript pipeline** — STT adapter interface with fixture, Apple Silicon MLX, and
  NVIDIA CUDA implementations (CUDA is untested); Celery worker with durable Postgres job state,
  per-chunk checkpoints and resume, cancel/retry/delete, deterministic Persian normalization and
  glossary correction plus validated LLM correction with fallback, and per-course glossary editor.
- **Transcript UI** — best-effort in-app recorder with IndexedDB chunk recovery, processing
  stepper, audio playback from short-lived signed URLs, segment seeking/highlighting,
  raw/corrected toggle, corrected-segment editing, uncertain highlights, and an STT evaluation
  harness (`pnpm stt:eval`).
- **Structured note generation** — a resumable LLM pipeline that turns a corrected transcript into
  a validated block document, with outline/section calls, formula and diagram validation,
  transcript coverage tracking, added-content limits, token budgets, and optional disk caching.
- **Immutable version history** — every generation, block edit, section regeneration, and restore
  appends a new version; nothing overwrites history.
- **Editing and regeneration** — edit any block through a type-aware form, or regenerate a whole
  section. User edits require explicit confirmation before they can be overwritten.
- **Premium reading UI** — RTL reading view with a table of contents, quality summary, version
  history, print support, source references, uncertainty badges, and KaTeX math rendering.
- **Quality evaluation** — a zero-spend fixture evaluation harness with an opt-in, hard-capped
  live mode.
- **PWA foundation** — manifest, service worker with an explicit caching policy, install flow,
  offline fallback.

### Explicitly not implemented yet

- Whiteboard photo OCR and image blocks (the `image` block is reserved and rejected).
- Flashcards, quizzes, summaries, grounded chat, homework help, and study planner.
- PDF export and payments.
- A production-selected STT or LLM provider. Fixture providers power tests and defaults; the MLX
  STT provider was exercised locally with Whisper tiny/small (RTF only, not quality-validated),
  while CUDA and a live LLM endpoint remain untested.
- Production deployment manifests.

---

## Architecture

Classor is a two-service system:

```
Browser (Next.js PWA, RTL)
        │
        └── HTTPS /api/v1 ──────────────► Web app (Next.js route handlers)
                                            │  auth, CRUD, audio upload,
                                            │  notes persistence, versioning
                                            │
                                            ├── PostgreSQL 18 (app schema)
                                            ├── Redis (sessions, rate limits, locks)
                                            └── MinIO (audio/photo objects)

Web app ──HTTP + shared secret──► Processing service (FastAPI)
                                    │  STT pipeline, note-generation pipeline,
                                    │  AI adapter interfaces
                                    └── optional private LLM-call cache on disk
```

Key decisions:

- **The web app owns user data.** Notes, versions, generation runs, usage records, consent, and
  all ownership-scoped access live in the `app` schema behind `forUser(userId)`.
- **The processing service is stateless compute for notes.** It accepts transcript segments and
  options, runs the AI pipeline, and returns a validated document. It does not read or write
  user-owned note rows.
- **AI providers are replaceable adapters.** No vendor SDK is used. The hosted LLM adapter speaks
  the OpenAI-compatible HTTP protocol; model, base URL, API key, and ordered gateways come from
  validated environment configuration.
- **Zero spend by default.** Fixture providers power development, tests, and CI. Live provider
  calls require explicit opt-in plus a price table and a hard cost cap.
- **Quality over cost and speed.** The pipeline validates every block, repairs invalid formulas
  and diagrams into flagged callouts, measures transcript coverage, and keeps `lecture` versus
  `added` content visible at all times.

More detail: [`docs/architecture.md`](docs/architecture.md).

---

## Technology stack

| Layer            | Choice                                                         |
| ---------------- | -------------------------------------------------------------- |
| Web              | Next.js App Router, React 19, TypeScript 5.9 (strict)          |
| Styling          | Tailwind CSS v4, custom components on Radix primitives         |
| Web validation   | Zod at every boundary, including boot-time environment config  |
| Web database     | PostgreSQL 18 + Drizzle ORM / drizzle-kit                      |
| Web cache/queue  | Redis 8 (sessions, rate limits, exclusive locks)               |
| Processing       | Python 3.13, FastAPI, Pydantic v2, uv-managed                  |
| Processing data  | SQLAlchemy 2 Core / Alembic (reserved for future worker state) |
| File storage     | MinIO / any S3-compatible object store                         |
| Web tests        | Vitest (unit + integration against real Postgres and Redis)    |
| Processing tests | pytest, Ruff, mypy (strict)                                    |
| Formatting       | Prettier (TS/MD/CSS/JSON), Ruff format (Python)                |
| PWA              | Hand-written service worker and web app manifest               |
| Math rendering   | KaTeX, bundled and self-hosted                                 |

All browser assets are self-hosted. No Google Fonts, foreign CDNs, foreign analytics, Firebase,
Auth0/Clerk, Vercel-only features, or cloud error tracking are used at runtime.

---

## Repository layout

```
.
├── AGENTS.md                    # Operating manual: rules for every engineer/agent
├── DESIGN.md                    # Design system source of truth
├── README.md                    # This file
├── LICENSE                      # Proprietary license placeholder
├── compose.yaml                 # Dev services: Postgres, Redis, MinIO
├── docs/
│   ├── architecture.md          # Architecture reasoning and implementation notes
│   ├── note-quality-rubric.md   # Measurable note-quality gates and metrics
│   └── prompts.md               # Prompt design, injection defense, versioning
├── apps/
│   ├── web/                     # Next.js UI, auth, CRUD, notes API, persistence
│   │   ├── src/app/             # App Router pages and /api/v1 route handlers
│   │   ├── src/components/      # UI, including components/notes/*
│   │   ├── src/server/          # Auth, data access, notes, processing client
│   │   ├── src/i18n/fa.ts       # All user-visible Persian strings
│   │   └── drizzle/             # Database migrations
│   └── processing/              # FastAPI internal service
│       ├── src/classor_processing/
│       │   ├── pipeline/        # STT orchestration, correction, note generation
│       │   ├── providers/       # STT and LLM adapters
│       │   ├── schemas/         # Pydantic mirror of the note schema
│       │   └── main.py          # Internal API
│       ├── eval/                # Note-quality evaluation cases
│       └── tests/               # pytest suite
├── packages/
│   ├── ui/                      # Design tokens and shared UI components
│   └── tsconfig/                # Shared strict TypeScript configs
├── schemas/note.schema.json     # Canonical note document schema
├── scripts/                     # Dev runner and notes-eval wrapper
└── tests/fixtures/notes/        # Valid/invalid fixtures shared by TS and Python tests
```

---

## Prerequisites

- **Node.js ≥ 24**
- **pnpm ≥ 12** (`npm install -g pnpm`)
- **uv** (Python package manager)
- **Docker** with Compose
- **ffmpeg** with `ffprobe` on `PATH` — upload content validation and audio normalization
- Python 3.13 (managed by `uv`)
- Optional: Apple Silicon for the MLX STT provider; an NVIDIA GPU for the untested CUDA provider

---

## Getting started

### 1. Install dependencies

```bash
pnpm install
uv sync --directory apps/processing
```

### 2. Create environment files

```bash
cp .env.example .env                          # Docker registry mirror for Iran
cp apps/web/.env.example apps/web/.env
cp apps/processing/.env.example apps/processing/.env
```

The committed values are throwaway development credentials only. Both apps validate their
environment at boot and refuse to start when it is invalid. Never commit real secrets.

### 3. Start stateful services and apply migrations

```bash
docker compose up -d --wait
pnpm db:migrate
```

Postgres is exposed on host port **5433**, Redis on **6379**, and MinIO on **9000** (console on
**9001**). Integration tests create and migrate a separate `classor_test` database automatically.

### 4. Optional: seed a demo user

Set `SEED_PASSWORD` (at least 8 characters) in `apps/web/.env`, then:

```bash
pnpm db:seed
```

This creates `demo@classor.local` for local development only.

### 5. Run everything

```bash
pnpm dev
```

`pnpm dev` starts Docker services, the web app on **http://localhost:3000**, the processing
service on **http://localhost:8001**, and a Celery worker that claims transcription jobs. It
copies missing `.env` files from the examples first.

Run only the web app with `pnpm dev:web` if the services are already running. To run the worker
manually (with `apps/processing/.env` loaded):

```bash
cd apps/processing
set -a && . ./.env && set +a
PYTHONPATH=src uv run celery -A classor_processing.tasks:celery_app worker --loglevel=info --pool=solo
```

---

## Configuration

Configuration is environment-driven and validated at startup. The example files document every
variable; the most important ones are summarized below.

### Web app (`apps/web/.env`)

| Variable                                                | Purpose                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| `NODE_ENV`                                              | `development` or `production`; production disables dev-only surfaces |
| `APP_URL`                                               | Public origin used for CSRF origin checks and absolute URLs          |
| `DATABASE_URL`                                          | PostgreSQL connection for the `app` schema                           |
| `REDIS_URL`                                             | Redis for rate limiting, lockouts, and exclusive locks               |
| `S3_ENDPOINT` / `S3_BUCKET`                             | S3-compatible storage endpoint and bucket                            |
| `S3_PUBLIC_ENDPOINT`                                    | Browser-visible storage origin for direct uploads/playback           |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY`                       | Storage credentials (dev-only values in the example)                 |
| `PROCESSING_INTERNAL_URL`                               | Private base URL of the processing service                           |
| `PROCESSING_INTERNAL_TOKEN`                             | Shared secret (minimum 32 characters) for web → processing calls     |
| `UPLOAD_MAX_SIZE_BYTES` / `UPLOAD_MAX_DURATION_SECONDS` | Audio upload limits (defaults 2 GB / 3 h)                            |
| `AUDIO_URL_TTL_SECONDS`                                 | Lifetime of signed playback URLs (default 300 s)                     |
| `AUDIO_RETENTION_DAYS`                                  | `0` keeps audio forever; positive values schedule deletion (§10)     |
| `SEED_PASSWORD`                                         | Optional password for the dev demo user                              |
| `LLM_TOKEN_BUDGET_PER_USER`                             | Per-user token cap across all lectures; `0` means unlimited          |

### Processing service (`apps/processing/.env`)

| Variable                                           | Purpose                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| `PROCESSING_DATABASE_URL`                          | PostgreSQL connection (validated; reserved for future worker state) |
| `PROCESSING_REDIS_URL`                             | Redis connection / Celery broker                                    |
| `PROCESSING_WEB_INTERNAL_URL`                      | Web internal origin used by workers for claims and callbacks        |
| `PROCESSING_S3_*`                                  | Storage endpoint, bucket, and credentials                           |
| `PROCESSING_INTERNAL_TOKEN`                        | Shared secret required on every internal request                    |
| `PROCESSING_STT_PROVIDER`                          | `fixture` (default), `mlx`, or `cuda` (untested)                    |
| `PROCESSING_STT_MODEL_PATH`                        | MLX model repository id or local path                               |
| `PROCESSING_STT_LANGUAGE`                          | Spoken-language hint (default `fa`)                                 |
| `PROCESSING_CHUNK_SECONDS` / `..._OVERLAP_SECONDS` | Chunking window and overlap for long audio                          |
| `PROCESSING_LLM_PROVIDER`                          | `fixture` (default) or `openai-compatible` (untested)               |
| `PROCESSING_LLM_MODEL`                             | Model name reported by the hosted provider                          |
| `PROCESSING_LLM_BASE_URL`                          | OpenAI-compatible base URL                                          |
| `PROCESSING_LLM_API_KEY`                           | Provider API key (never logged)                                     |
| `PROCESSING_LLM_GATEWAYS`                          | Comma-separated gateway URLs for ordered failover                   |
| `PROCESSING_ENVIRONMENT`                           | `development` or `production`; fixture providers refuse production  |
| `PROCESSING_LLM_TOKEN_BUDGET_PER_USER`             | Per-user budget enforced with the web app                           |
| `PROCESSING_LLM_TOKEN_BUDGET_PER_LECTURE`          | Per-lecture budget enforced by the pipeline                         |
| `PROCESSING_LLM_CACHE_DIR`                         | Private directory for the resumable LLM-call cache                  |
| `PROCESSING_LLM_PRICE_PER_1K_TOKENS`               | Price table for cost estimation, e.g. `model:input:output`          |

Fixture providers are refused in production. The hosted LLM adapter and the CUDA STT provider
are implemented but have not been tested against a real endpoint or GPU.

---

## Common commands

| Command                                               | What it does                                           |
| ----------------------------------------------------- | ------------------------------------------------------ |
| `pnpm dev`                                            | Docker services + web (`:3000`) + processing (`:8001`) |
| `pnpm dev:web`                                        | Web app only (services must already be running)        |
| `pnpm build`                                          | Production build of the web app                        |
| `pnpm start`                                          | Start the built web app                                |
| `pnpm check`                                          | Web lint + typecheck + Vitest                          |
| `pnpm py:check`                                       | Processing Ruff + mypy + pytest                        |
| `pnpm check:all`                                      | Both quality gates; run before every commit            |
| `pnpm lint` / `pnpm typecheck` / `pnpm test`          | Individual web checks                                  |
| `pnpm py:lint` / `pnpm py:typecheck` / `pnpm py:test` | Individual processing checks                           |
| `pnpm format` / `pnpm py:format`                      | Prettier / Ruff formatting                             |
| `pnpm format:check`                                   | Verify formatting without writing                      |
| `pnpm db:migrate`                                     | Apply web database migrations                          |
| `pnpm db:seed`                                        | Create the dev demo user (requires `SEED_PASSWORD`)    |
| `pnpm --filter @classor/web db:generate`              | Generate a migration after a schema change             |
| `pnpm notes:eval`                                     | Run the fixture-only note-quality evaluation           |
| `pnpm stt:eval`                                       | Run the STT evaluation harness (fixture by default)    |

---

## How note generation works

The note pipeline lives in `apps/processing/src/classor_processing/pipeline/generate.py`.

1. **Preprocess** — filter chit-chat segments while preserving original transcript indices.
2. **Outline** — one LLM call over the full transcript produces 2–6 contiguous topics that cover
   every segment exactly once.
3. **Generate sections** — one LLM call per topic produces structured blocks with source
   references back to the transcript.
4. **Validate and repair** — LaTeX is checked, diagram edges must reference existing nodes, and
   malformed content becomes an explicitly uncertain callout with a warning code instead of
   corrupt notes. Blocks are validated against the Pydantic note schema.
5. **Measure faithfulness** — transcript coverage and added-content ratios are computed. The
   added-content toggle is enforced in code, not trusted to the prompt.
6. **Assemble** — the final document records provider/model, prompt template version, token
   usage, estimated cost, stage timings, and warnings.

Generation is **resumable**: every structured LLM call is cached by a SHA-256 hash of its exact
inputs. A killed run reuses completed calls from the cache instead of paying again. Cached calls
do not consume budget.

**Budgets and consent:** the first generation for a user requires explicit consent and records a
durable timestamp. Token budgets can be set per lecture and per user; the effective limit is the
minimum of the request, user, and lecture caps. Exceeding a budget returns a typed error mapped to
a calm Persian message.

**Concurrency:** a per-note Redis lock plus an active-run check reject simultaneous generation or
section regeneration on the same note.

**Regeneration:** a section is a top-level heading through the next heading of the same or higher
level. Regenerating a section that contains user edits requires explicit confirmation, and every
mutation appends a new immutable version.

Prompt design, prompt injection defense, and versioning are documented in
[`docs/prompts.md`](docs/prompts.md).

---

## Note document model

The canonical schema is [`schemas/note.schema.json`](schemas/note.schema.json). It has two mirrors:

- `apps/web/src/lib/note-schema.ts` — Zod, used by the API and the client.
- `apps/processing/src/classor_processing/schemas/note.py` — Pydantic v2, used by the pipeline.

Identical valid and invalid fixtures under `tests/fixtures/notes/` are run by both test suites to
prove the mirrors agree.

Supported block types:

`heading`, `paragraph`, `list`, `definition`, `theoremRule`, `example`, `displayFormula`,
`callout`, `table`, `diagram`, `codeBlock`, `collapsibleDetails`, `divider`.

Every block carries:

- `origin`: `lecture` (said by the lecturer) or `added` (Classor's explanation)
- `sourceRefs`: transcript segments the block is grounded in
- `uncertain`: the model or validator flagged it as guesswork
- `editedByUser`: a human changed it

The `image` block is reserved for whiteboard photos and is intentionally rejected today.

LLM output is never rendered as raw HTML. It is parsed as JSON, validated against the schema, and
rendered only through structured block components.

---

## HTTP API

All endpoints live under `/api/v1`. Authentication uses an opaque session cookie. Every
state-changing request passes an Origin/Referer CSRF check. Errors use one stable shape:

```json
{
  "error": {
    "code": "STABLE_CODE",
    "message": "Persian message",
    "requestId": "..."
  }
}
```

| Method   | Path                                             | Purpose                                      |
| -------- | ------------------------------------------------ | -------------------------------------------- |
| `GET`    | `/health`                                        | Health and dependency check                  |
| `POST`   | `/auth/signup`                                   | Create an account                            |
| `POST`   | `/auth/login`                                    | Start a session                              |
| `POST`   | `/auth/logout`                                   | End the current session                      |
| `POST`   | `/auth/logout-all`                               | End all sessions                             |
| `GET`    | `/auth/me`                                       | Current user                                 |
| `POST`   | `/auth/password-reset/request`                   | Request a reset token                        |
| `POST`   | `/auth/password-reset/confirm`                   | Consume a reset token                        |
| `GET`    | `/courses`                                       | List courses                                 |
| `POST`   | `/courses`                                       | Create a course                              |
| `GET`    | `/glossary`                                      | List glossary terms for a course             |
| `POST`   | `/glossary`                                      | Add a glossary term                          |
| `PATCH`  | `/glossary/{id}`                                 | Edit a glossary term                         |
| `DELETE` | `/glossary/{id}`                                 | Delete a glossary term                       |
| `GET`    | `/lectures`                                      | List lecture sessions                        |
| `POST`   | `/lectures`                                      | Create a lecture session                     |
| `GET`    | `/lectures/{id}`                                 | Lecture detail                               |
| `DELETE` | `/lectures/{id}`                                 | Delete a lecture and its data                |
| `GET`    | `/lectures/{id}/audio`                           | Audio, pending upload, and job state         |
| `POST`   | `/lectures/{id}/audio`                           | Create a resumable upload intent             |
| `DELETE` | `/lectures/{id}/audio/{audioFileId}`             | Discard a pending upload                     |
| `GET`    | `/lectures/{id}/audio/{audioFileId}/parts`       | List uploaded/missing parts                  |
| `POST`   | `/lectures/{id}/audio/{audioFileId}/parts`       | Presign requested parts                      |
| `POST`   | `/lectures/{id}/audio/{audioFileId}/complete`    | Validate content and enqueue job             |
| `GET`    | `/lectures/{id}/audio/playback`                  | Short-lived signed playback URL              |
| `POST`   | `/lectures/{id}/cancel`                          | Cancel active processing                     |
| `POST`   | `/lectures/{id}/retry`                           | Retry a failed/cancelled job                 |
| `GET`    | `/lectures/{id}/transcript`                      | Read raw or corrected transcript             |
| `PATCH`  | `/lectures/{id}/transcript/segments/{segmentId}` | Edit a corrected segment                     |
| `GET`    | `/lectures/{id}/notes`                           | Read the current note                        |
| `POST`   | `/lectures/{id}/notes`                           | Generate notes from the corrected transcript |
| `GET`    | `/notes/{id}`                                    | Note, current document, and metadata         |
| `DELETE` | `/notes/{id}`                                    | Delete a note and its versions/runs          |
| `PATCH`  | `/notes/{id}/blocks/{blockId}`                   | Edit one block (appends a version)           |
| `POST`   | `/notes/{id}/sections/{sectionId}`               | Regenerate one section (appends a version)   |
| `GET`    | `/notes/{id}/versions`                           | List versions                                |
| `GET`    | `/notes/{id}/versions/{versionId}`               | Read a specific version                      |
| `POST`   | `/notes/{id}/versions/{versionId}`               | Restore a version by appending a new one     |
| `GET`    | `/notes/{id}/runs/{runId}`                       | Generation-run status and metadata           |

The processing service exposes separate internal endpoints under `/internal/*` (`/internal/jobs`
to enqueue transcription, `/internal/notes/*` for notes), protected by a shared-secret header and
intended for the private network only. The worker calls token-protected web endpoints under
`/api/v1/internal/processing/jobs/*` for claims, checkpoints, transcripts, completion and failure.

---

## Audio-to-transcript experience

- **Dashboard** — lectures grouped by course with status, duration, date, and a link to the
  course glossary; create a course/lecture inline.
- **Upload panel** — pick an audio file or resume an unfinished upload by selecting the same file;
  multipart upload directly to storage with progress and retry; discard pending upload with
  confirmation.
- **In-app recorder** — best-effort MediaRecorder capture with 5 s chunks saved in IndexedDB,
  recover-after-reload, and an honest warning that mobile browsers may stop capture when the tab
  is backgrounded or the screen locks. For important lectures, record with the phone's recorder and
  upload the file.
- **Processing stepper** — upload → prepare → transcribe → correct → ready, with progress,
  cancellation while active, retry on failure, and calm Persian error messages.
- **Transcript panel** — corrected/raw toggle, audio playback from short-lived signed URLs,
  play-from-segment seeking and active highlight, corrected-text editing (raw is immutable),
  uncertain and edited badges.
- **Glossary editor** — per-course canonical terms and known mis-transcriptions feeding
  deterministic and LLM correction.

Architecture and verification details: [`docs/architecture.md`](docs/architecture.md) §18.

---

## Notes reading experience

The notes UI lives in `apps/web/src/components/notes/`.

- **Reader** — a 680px reading measure, sticky desktop table of contents, mobile TOC sheet, and a
  quality summary with warnings, coverage, and added-content ratio.
- **Block rendering** — all supported block types, with `lecture`/`added` badges, uncertainty and
  edit badges, and source reference lines.
- **Math** — KaTeX with strict error handling and a raw-LaTeX fallback; fonts and CSS are
  self-hosted from the bundled package.
- **Editing** — type-aware edit dialog with local validation; the server validates again and
  appends a new version with `editedByUser` set.
- **Version history** — browse versions, see the operation that produced each one, and restore an
  older version without mutating history.
- **Generation panel** — detail level, added-content toggle, privacy consent when required, and
  overwrite confirmation when the current document contains edits.
- **Printing** — print styles hide application chrome, avoid breaking blocks across pages, and
  force a light palette regardless of the active theme.

All user-visible text comes from `apps/web/src/i18n/fa.ts`. The interface is RTL, keyboard
accessible, and supports light and dark themes.

---

## Quality evaluation

```bash
pnpm notes:eval
pnpm notes:eval --min-coverage 0.9
```

The harness runs `apps/processing/eval/cases.json` through the real note-generation pipeline and
prints JSON metrics:

- schema validity
- transcript coverage
- added-content ratio
- uncertainty counts
- warning codes
- forbidden prompt-injection leaks
- token usage, latency, and estimated cost

By default it uses the deterministic fixture provider only: no network access and no spend.

Live evaluation is opt-in and guarded three ways:

```bash
NOTES_EVAL_LIVE=1 pnpm notes:eval --live --max-cost-usd 0.5
```

It additionally requires a configured hosted provider and a price table. The cost cap is enforced
between provider calls. No live evaluation has been run yet because no endpoint has been
configured.

See [`docs/note-quality-rubric.md`](docs/note-quality-rubric.md) for the rubric and
[`docs/prompts.md`](docs/prompts.md) for prompt design and injection policy.

### STT evaluation

```bash
pnpm stt:eval
pnpm stt:eval --audio lecture.wav --reference-dir refs --provider mlx --model /path/to/model
```

The STT harness reports word error rate, character error rate, technical-term accuracy,
real-time factor (RTF), and a side-by-side word diff against optional references. The default
`fixture` provider needs no network or model weights and writes a deterministic report; real
providers are opt-in (`--provider mlx|cuda`, `--model`). A committed fixture report lives at
[`docs/stt-eval-fixture-report.md`](docs/stt-eval-fixture-report.md) (it exercises scoring, not
real-model accuracy). Local Apple Silicon RTF measurements and the unverified items are recorded
in [`docs/architecture.md`](docs/architecture.md) §16.

---

## Testing and quality gates

```bash
pnpm check:all
```

This runs:

- **Web:** type-aware ESLint, strict TypeScript, and Vitest.
  - Unit tests for pure logic, schemas, formatters, edit drafts, and API parsers.
  - Integration tests against real PostgreSQL, Redis, and MinIO from Docker Compose:
    authentication, ownership scoping, notes API, versions, edits, section regeneration,
    concurrency, resumable uploads and content validation, job state machine, cancel/retry,
    raw-transcript immutability, internal-token checks, and failure paths.
- **Processing:** Ruff, mypy (strict), and pytest.
  - Note schema agreement, note pipeline stages and failure modes, provider retries/failover,
    budgets, caching/resume, internal API validation, note eval harness, audio
    normalization/chunking/merging, correction golden fixtures and over-edit rejection, worker
    checkpoint/resume/cancel/retry pipelines, and STT eval harness. Real-provider contract tests
    are skipped with explicit reasons when hardware/weights are unavailable.

Integration tests create and migrate a dedicated `classor_test` database automatically; start
Docker services first. Pre-commit hooks run type checks and linting through Husky and lint-staged.

---

## Security and privacy

- Argon2id password hashing; opaque session tokens hashed at rest; HttpOnly, Secure,
  SameSite cookies.
- CSRF protection through strict Origin/Referer checks on every mutation.
- Redis-backed rate limiting and lockout for auth; per-user rate limits on note generation.
- Strict nonce-based Content Security Policy, HSTS, frame protection, `nosniff`, referrer policy,
  and a restrictive permissions policy.
- Centralized error handling with stable codes, request IDs, and Persian user-facing messages
  that never leak internals.
- All external input validated at the boundary with Zod or Pydantic, including environment
  variables at boot.
- Centralized ownership scoping: user-owned data is reachable only through the `forUser(userId)`
  data layer; ESLint blocks direct database imports elsewhere, and integration tests prove
  cross-user access fails.
- Uploaded content is treated as untrusted. Lecture transcripts are fenced in prompts as data,
  model output is schema-validated, and raw HTML is never rendered.
- Logs contain IDs, sizes, latency, status, and token counts only — never transcripts, prompts,
  note text, passwords, tokens, or API keys.
- Note generation requires durable user consent before lecture text is sent to an LLM.

---

## Design system

[`DESIGN.md`](DESIGN.md) is the source of truth. Design tokens live in
`packages/ui/src/tokens.css`; shared primitives live in `packages/ui/src`. The UI avoids magic
numbers, uses the tokenized palette, respects `prefers-reduced-motion`, and is reviewed in both
light and dark themes. A development-only `/design` page showcases components, including the note
block renderer.

---

## Deployment

The intended production topology is a single Iranian VPS (vertically scaled at first):

- Caddy for TLS and reverse proxying.
- Next.js standalone web app.
- FastAPI processing service, reachable only on the private network.
- PostgreSQL, Redis, and MinIO on the same private network.
- Only Caddy publishes public ports; storage is served from a separate upload/asset subdomain.
- Backups via `pg_dump` and MinIO mirroring to a second Iranian location.

Production Docker manifests and the Caddy configuration are not part of this repository yet.
AI model placement (local GPU versus an Iranian inference provider) remains an open decision and
is isolated behind the adapter interfaces.

---

## Known limitations

- **No live LLM provider has been tested.** The fixture LLM provider is a deterministic test
  double; the OpenAI-compatible LLM adapter is implemented but unverified against a real endpoint.
- **CUDA STT is untested.** It requires an NVIDIA GPU and `faster-whisper`, neither available on
  this machine.
- **Real Persian-lecture STT quality is unmeasured.** The MLX provider produced RTF measurements on
  Apple Silicon with tiny/small Whisper models (§16), but on a non-lecture sample without a
  reference transcript; no golden Persian technical lecture exists yet, and large-v3/turbo models
  were not downloaded in this environment.
- **Real phone recording is unverified.** The in-app recorder was checked in desktop Chromium
  only; mobile browser background/lock-screen capture is not reliable and the UI says so. Audio
  upload resume requires reselecting the same file name and size after a reload.
- **No SSE/Web Push yet.** Processing progress uses 2 s polling while a job is active. Upload
  intents have no expiry scheduler, and audio-retention cleanup is an internal endpoint that must
  be scheduled externally.
- **No live cost figure is available.** Fixture token counts are synthetic, so estimated cost in
  fixture runs is zero by design. Real per-lecture cost requires a configured price table and a
  live evaluation run.
- **Live prompt-injection resistance is unmeasured.** The pipeline's structural defenses are
  tested; a specific hosted model's behavior is not.
- **Whiteboard photos, flashcards, quizzes, chat, PDF export, and payments are not implemented.**
- **The license is a proprietary placeholder** and must be finalized before external
  distribution.

---

## Documentation

| Document                                                     | Contents                                              |
| ------------------------------------------------------------ | ----------------------------------------------------- |
| [`AGENTS.md`](AGENTS.md)                                     | Operating manual and non-negotiable engineering rules |
| [`docs/architecture.md`](docs/architecture.md)               | Architecture reasoning and implementation record      |
| [`docs/prompts.md`](docs/prompts.md)                         | Prompt design, versioning, and injection defense      |
| [`docs/note-quality-rubric.md`](docs/note-quality-rubric.md) | Quality gates and evaluation metrics                  |
| [`DESIGN.md`](DESIGN.md)                                     | Design system and visual rules                        |

---

## License

Proprietary — all rights reserved. See [`LICENSE`](LICENSE).
