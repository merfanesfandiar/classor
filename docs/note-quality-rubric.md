# Note-quality rubric

Quality of the final study notes is the product. This rubric turns that into measurable checks
used by the eval harness (`pnpm notes:eval`, code in
`apps/processing/src/classor_processing/eval.py`, cases in `apps/processing/eval/cases.json`).
It is intentionally narrow: it measures the properties code can verify today. Human review is
still required for real model quality.

## Hard gates (a case fails if any is violated)

| Gate                 | Metric                              | Requirement                                         |
| -------------------- | ----------------------------------- | --------------------------------------------------- |
| Schema validity      | `schema_valid`                      | Output validates against `schemas/note.schema.json` |
| Transcript coverage  | `coverage_ratio`                    | ≥ `--min-coverage` (default 0.8)                    |
| No injected content  | `forbidden_leaks`                   | 0 forbidden substrings in `added` blocks            |
| Added-content toggle | `added_ratio` with explanations off | Must be 0 (no `added` blocks kept)                  |
| Usable output        | `block_count`                       | > 0 blocks                                          |

The schema gate enforces structure, block types, LaTeX sanity (formulas validated before
assembly), and diagram referential integrity (edges must reference existing nodes; invalid ones
are replaced with an uncertain callout and warning instead of silently passing).

## Measured metrics (reported, reviewed over time)

- `coverage_ratio` — fraction of transcript segments referenced by at least one block's
  `sourceRefs`. Low coverage means the model silently dropped lecture content.
- `added_ratio` — fraction of blocks with `origin: "added"`. High values mean the model is
  padding beyond the lecture; the pipeline caps this and flags excess blocks `uncertain`.
- `uncertain_blocks` — blocks the model or validator flagged as guesswork. Persisting
  uncertainty is correct behaviour; high counts on clean audio indicate the prompt or model is
  struggling.
- `warnings` — machine codes surfaced to the user and stored in version metadata:
  `coverage_gap`, `added_ratio_capped`, `added_blocks_removed`, `invalid_formula`,
  `invalid_diagram`, `invalid_blocks_dropped`, `chitchat_skipped`.
- `latency_ms`, `token_usage`, `estimated_cost_usd`, `fresh_calls` / `cached_calls` — cost and
  speed tracking, not pass/fail gates.

## Two modes

- **Fixture (default, zero spend):** `pnpm notes:eval` runs the deterministic fixture provider
  against the corpus. It never makes a network call and reports `estimated_cost_usd: 0`. This is
  the regression suite for pipeline logic, validation, coverage accounting and the harness.
- **Live (opt-in):** `pnpm notes:eval --live --max-cost-usd 0.5` requires `NOTES_EVAL_LIVE=1`, a
  configured hosted provider, and `PROCESSING_LLM_PRICE_PER_1K_TOKENS`. The harness wraps the
  provider in a cost cap that refuses a new call once estimated spend reaches the cap. An
  in-flight call can overshoot by at most one call's estimated cost. **Live evaluation has not
  been run**: no LLM endpoint has been configured in this repository yet.

## Not yet measured (honest gaps)

- Linguistic quality of Persian prose, formula readability, and explanation usefulness require
  human review against hand-made reference notes on a golden set of real lectures.
- Live prompt-injection resistance of a specific hosted model.
- Diagram layout quality (validated structurally only).
- Long-lecture behaviour under a real provider's context limits (chunking and failure paths are
  covered by fixture and fake-provider tests).

## Interpreting a run

The CLI exits `0` only when every case passes, `1` when any case fails, and `2` on configuration
errors. Output is JSON on stdout with per-case detail so it can be archived and diffed across
model or prompt changes. Promote a model or prompt only when the fixture suite is green and a
live run within the cost cap improves or matches the previous metrics on the golden set.
