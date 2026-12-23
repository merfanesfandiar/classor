#!/usr/bin/env python3
"""Backwards-compatible entry point for the STT evaluation harness.

Prefer the root wrapper: ``scripts/stt-eval`` (or ``pnpm stt:eval``).
"""

from __future__ import annotations

from classor_processing.stt_eval import main

if __name__ == "__main__":
    raise SystemExit(main())
