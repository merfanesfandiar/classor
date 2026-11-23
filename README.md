# کلاسور (Classor)

**جزوه‌های تمیز، از دلِ کلاس.**

Classor is a Persian-first (RTL) progressive web app for Iranian university students: record a full
lecture on your phone, upload it after class, and get clean, richly structured study notes —
headings, formulas, diagrams, and merged whiteboard photos. Built to run entirely on servers
inside Iran, with no foreign runtime dependencies.

> **Status: Phase 0 — foundations only.** This repository contains the architecture, engineering
> standards, design system, and a running skeleton. No product features exist yet.

## Read first

| File                   | What it is                                            |
| ---------------------- | ----------------------------------------------------- |
| `AGENTS.md`            | Operating manual — rules every engineer/agent follows |
| `docs/architecture.md` | Stack decisions, pipeline design, open questions      |
| `DESIGN.md`            | Design system (tokens live in `packages/ui`)          |

## Repository layout

pnpm monorepo: `apps/web` (Next.js), `apps/processing` (FastAPI, uv-managed), `packages/ui`
(design tokens), `packages/tsconfig` (shared strict TS config). Details in `AGENTS.md` §3.

## Local setup

Prerequisites: **Node ≥ 24**, **pnpm ≥ 12** (`npm i -g pnpm`), **uv**, **Docker**.

```bash
pnpm install                            # JS dependencies
uv sync --directory apps/processing     # Python dependencies
cp apps/web/.env.example apps/web/.env
cp apps/processing/.env.example apps/processing/.env
docker compose up -d                    # Postgres + Redis + MinIO (dev only)
```

## Run

```bash
pnpm dev        # one command: docker services + web (:3000) + processing (:8001)
```

`pnpm dev` copies `.env.example` → `.env` automatically if missing. Both apps validate their
environment at boot and refuse to start if it is invalid. Web-only: `pnpm dev:web`.

## Test & quality gates

```bash
pnpm check        # web: ESLint (type-aware) + tsc + Vitest
pnpm py:check     # processing: Ruff + mypy (strict) + pytest
pnpm check:all    # everything — run before every commit
pnpm build        # production build of the web app
```

Formatting: `pnpm format` (Prettier) and `pnpm py:format` (Ruff).

## License

Proprietary — all rights reserved. See `LICENSE`.
