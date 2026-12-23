# AGENTS.md — Operating manual for every agent and engineer

**Read this file at the start of every session.** It is the single source of truth for how work
happens here. Architecture reasoning: `docs/architecture.md`. Visual rules: `DESIGN.md`.
If this file and another document disagree, this file wins for _how we work_; raise the conflict.

---

## 1. Product summary

**Classor (کلاسور)** — a Persian-first (RTL) progressive web app for Iranian university students.
A student records a full lecture on their phone, uploads it **after** the lecture (no live
streaming), and the system transcribes it into clean, richly structured study notes (headings,
formulas, diagrams, explanations, interactive elements). Whiteboard photos merge into the notes.
Later: flashcards, practice exams, summaries, grounded chat over the student's material, homework
help, study planner. Commercial, subscription-based.

**Quality of the final notes is the #1 requirement — above cost and above speed.**

### Hard infrastructure constraints

1. Everything deployable on servers **inside Iran**. Assume no reliable foreign access at runtime.
2. **No foreign runtime third parties**: no Google Fonts, foreign CDNs, foreign analytics, Firebase,
   Auth0/Clerk, Vercel-only features, Sentry cloud. Self-host or use Iranian providers.
3. Self-host anything that can be self-hosted cheaply.
4. AI models are **not chosen yet**. Every AI capability sits behind an adapter interface
   (`docs/architecture.md` §9). Do not integrate any AI provider without an explicit task.
5. Iranian payment gateway later. Keep the design ready; integrate nothing now.

Build-time npm/PyPI access on dev machines is fine; the constraint is **runtime**. All browser
assets (fonts, icons, scripts) are self-hosted — nothing loads from a foreign origin.

## 2. Stack (and why)

| Piece       | Choice                                              | Reason (short)                                                             |
| ----------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| Web         | Next.js App Router, TypeScript **strict**           | SSR/RSC for fast note reading on weak networks; one deployable for UI+CRUD |
| Styling     | Tailwind v4 + own components on Radix               | Custom premium look; tokens in `packages/ui/src/tokens.css`                |
| Processing  | Python FastAPI + Celery (uv-managed)                | AI/ML ecosystem; long jobs isolated from web traffic                       |
| DB          | PostgreSQL 18 (+pgvector later)                     | Integrity for billing; JSONB notes; embeddings without new infra           |
| ORM         | Drizzle (TS) / SQLAlchemy 2 Core (Py)               | SQL stays visible → central ownership scoping is enforceable               |
| Queue/cache | Redis 8 + Celery                                    | Proper retries/DLQ; processing service is the single queue owner           |
| Files       | MinIO (S3-compatible)                               | Presigned direct uploads; self-hosted dev+prod                             |
| Validation  | Zod (TS) / Pydantic v2 (Py)                         | Every boundary, including env at boot                                      |
| Tests       | Vitest / pytest / Playwright (E2E later)            | Unit+integration from day one                                              |
| Lint/format | ESLint (type-aware) + Prettier / Ruff + mypy strict | One formatter, zero style debates                                          |
| TS version  | Pinned 5.9                                          | typescript-eslint doesn't support TS 7 yet; type-aware lint is mandatory   |

Full reasoning and alternatives: `docs/architecture.md`.

## 3. Folder structure

```
.
├── AGENTS.md                  # This file — read first
├── DESIGN.md                  # Design system source of truth
├── README.md                  # Setup & run instructions
├── LICENSE                    # Proprietary placeholder
├── compose.yaml               # Dev services: Postgres, Redis, MinIO (dev-only creds)
├── docs/                      # Architecture & decision records
│   └── architecture.md        # Stack reasoning, pipeline flow, AI adapters, open questions
├── apps/
│   ├── web/                   # Next.js app: UI + CRUD/auth API
│   │   ├── src/app/           # App Router routes, layouts, styles
│   │   ├── src/env.ts         # Boot-time env validation (Zod)
│   │   └── src/instrumentation.ts # Runs env validation at server boot
│   └── processing/            # FastAPI internal service; future Celery workers & AI adapters
│       ├── src/classor_processing/   # Service code (config, main; adapters/ pipelines later)
│       └── tests/             # pytest suite
└── packages/
    ├── ui/                    # Design tokens now (tokens.css); component layer in Phase 1
    └── tsconfig/              # Shared strict TypeScript configs
```

Rules: new directories need a real purpose in the same commit. No empty placeholder folders.
Business logic lives in plain modules (testable without network/DB); routes/handlers are thin.

## 4. Commands (verified)

Prereqs: Node ≥24, pnpm ≥12 (`npm i -g pnpm`), uv, Docker.

```bash
# One-time setup
pnpm install                          # JS deps (workspace)
uv sync --directory apps/processing   # Python deps
cp apps/web/.env.example apps/web/.env
cp apps/processing/.env.example apps/processing/.env
docker compose up -d                  # Postgres, Redis, MinIO

# Run — one command brings up services + web + processing + Celery worker
pnpm dev                              # web :3000, processing :8001 (auto-copies .env if missing)
pnpm dev:web                          # web only (services must already be up)

# Quality gates (run before every commit)
pnpm check                            # web: lint + typecheck + tests
pnpm py:check                         # python: ruff + mypy + pytest
pnpm check:all                        # both
pnpm format                           # Prettier (JS/TS/MD/CSS/JSON)
pnpm py:format                        # Ruff format + autofix

# Individual
pnpm lint / pnpm typecheck / pnpm test / pnpm build
pnpm py:lint / pnpm py:typecheck / pnpm py:test

# Note-quality eval (fixture provider, zero network/spend by default;
# --live is opt-in via NOTES_EVAL_LIVE=1 + price table + --max-cost-usd)
pnpm notes:eval

# STT eval (fixture provider by default, zero network/spend;
# real models opt-in via --provider mlx|cuda and --model)
pnpm stt:eval

# Database (web app schema)
pnpm db:migrate                       # apply migrations (needs compose services up)
pnpm db:seed                          # dev demo user (requires SEED_PASSWORD in apps/web/.env)
pnpm --filter @classor/web db:generate  # generate a new migration after schema changes
```

The app **refuses to boot** with invalid env — that is intended. Fix the env, never loosen the schema.

## 5. Code quality rules

- Write code as a disciplined professional team would. Small single-purpose functions,
  intention-revealing names, no duplicated logic, no dead code, no commented-out code.
  No `TODO` without an issue reference (`TODO(#123): …`).
- Comments explain **why**, never what. If a comment restates the code, delete it.
- TypeScript strict mode (plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
  No `any` unless justified in a comment. Explicit return types on exported functions.
  Python: mypy strict, full annotations.
- **All external input** (API bodies, query params, env vars, file uploads, queue payloads) is
  validated with Zod (TS) / Pydantic (Py) **at the boundary**. Inside the boundary, trust types.
- One centralized error-handling approach per app. User-facing errors are clear, natural Persian
  and never leak internals (stack traces, SQL, provider names). Log the detail server-side with
  the request ID; show the user a calm message and a next step.
- Structured logging with request IDs (pino in web; stdlib/structlog in processing). **Never log
  secrets, tokens, passwords, or personal content** (lecture audio, transcripts, note text).
- Every new capability ships with tests. Business logic must be testable without network or DB
  where possible (pure functions, injected adapters, deterministic fakes clearly named `Fake*`
  and never wired into runtime).
- No dependency for something achievable in a few lines. Every dependency needs a stated reason
  and alternatives considered (in the PR/commit description).
- Prefer boring, well-understood solutions over clever ones.
- Performance: no N+1 queries, paginate every list, stream large files (never buffer whole
  lectures in memory), presigned direct-to-storage uploads.

## 6. Security rules

- Follow OWASP Top 10 and ASVS principles. When unsure, choose the stricter option.
- **No secrets in the repository, ever.** Config comes from env vars validated at boot; the app
  refuses to start if invalid. `.env*` is gitignored (except `.env.example`).
- Passwords: **Argon2id**. Sessions: opaque tokens, hashed at rest, in **HttpOnly, Secure,
  SameSite** cookies. CSRF protection on every state-changing request.
- Rate limiting on auth and expensive endpoints (Redis-backed). **Generic error messages on auth
  failures** — never reveal whether an account exists.
- Uploads: validate type **by content** (magic bytes), not extension; enforce size limits;
  randomized storage keys; never serve user uploads from the app origin without safe headers
  (separate asset origin + `nosniff` + `Content-Disposition`).
- Parameterized queries only (Drizzle/SQLAlchemy give this by default — never build SQL by string
  concatenation). Least privilege for every service and DB role (`app` vs `processing` schemas).
- **Ownership checks are central, not remembered:** all user-owned data access goes through one
  scoped data-access layer (`scopedQueries(userId)` pattern) that injects the ownership predicate
  by construction. Raw table queries outside that layer are rejected in review. Every new table
  with user-owned rows must be reachable only through it.
- Security headers on every response, including a strict nonce-based `Content-Security-Policy`
  (ships with the auth phase; baseline headers already set in `next.config.ts`).
- Internal service endpoints: private network only + shared-secret header; never exposed publicly.

## 7. Git & commit conventions

- **Conventional Commits**: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`, `perf:`,
  `build:`, `ci:`. Scope when useful: `feat(web): …`, `fix(processing): …`.
- Small, focused commits — one logical change each. A commit that needs "and" in its subject is
  probably two commits.
- Never commit: secrets, `.env`, generated build output, lockfile conflicts unresolved.
- Commit lockfiles (`pnpm-lock.yaml`, `uv.lock`) with every dependency change.
- Branches: `feat/…`, `fix/…`, `chore/…` off `main`. Rebase or squash before merge; history stays readable.

## 8. Definition of Done (every task)

- [ ] Behavior matches the task — nothing invented beyond it, nothing silently skipped.
- [ ] `pnpm check:all` passes (lint, type-check, tests — both apps).
- [ ] New capability has tests; edge cases and failure paths covered.
- [ ] External input validated at the boundary; errors handled centrally, messages in Persian.
- [ ] No secrets, no dead code, no commented-out code, no unexplained `any`/`type: ignore`.
- [ ] User-owned data goes through the scoped access layer; ownership tests exist.
- [ ] UI work follows `DESIGN.md` tokens (no magic numbers), RTL-correct, keyboard-accessible,
      light **and** dark verified, `prefers-reduced-motion` respected.
- [ ] Docs updated if behavior/structure/commands changed (`AGENTS.md` commands must stay exact).
- [ ] Conventional commit(s), small and focused.

## 9. Never Do

- **Never commit secrets** — not even "temporary" ones, not even in tests or examples.
- **Never disable type checks or lint rules to make something pass** (`any`, `@ts-ignore`,
  `type: ignore`, `eslint-disable`, `# noqa`, loosened tsconfig/mypy). Fix the cause. If a rule is
  genuinely wrong for a case, change the rule deliberately in its config with a written reason —
  never per-line silence.
- **Never use any foreign runtime service** (fonts, CDNs, analytics, auth, error tracking, push).
- **Never write placeholder or fake implementations that pretend to work.** Test fakes are fine
  and must be named `Fake*`; runtime stubs that return canned success are forbidden.
- **Never skip tests to finish faster.**
- **Never invent requirements.** Ambiguity → ask, or record it in Open Questions
  (`docs/architecture.md` §13). Do not guess product behavior.
- Never integrate an AI provider or payment gateway without an explicit task.
- Never serve user uploads inline from the app origin.
- Never log personal content (audio, transcripts, notes) or credentials.
- Never add a dependency without a stated reason and alternatives considered.
