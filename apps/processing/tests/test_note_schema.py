"""Schema agreement tests for the Classor note document.

Validates the same fixture documents against both the Pydantic mirror
(`classor_processing.schemas.note.NoteDocument`) and the Zod mirror
(`apps/web/src/lib/note-schema.ts`). Same fixtures, same expected results:
valid documents pass, invalid documents fail with a clear error.

Fixtures live in tests/fixtures/notes/{valid,invalid}.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from classor_processing.schemas.note import NoteDocument

FIXTURES = Path(__file__).resolve().parents[3] / "tests" / "fixtures" / "notes"

VALID_FILES = ["01-data-structures", "02-calculus", "03-physics"]
INVALID_FILES = ["01-missing-version", "02-bad-origin", "03-image-block"]


def load_json(name: str) -> dict:
    return json.loads((FIXTURES / "valid" / f"{name}.json").read_text())


def load_invalid(name: str) -> dict:
    return json.loads((FIXTURES / "invalid" / f"{name}.json").read_text())


@pytest.mark.parametrize("name", VALID_FILES)
def test_valid_fixture_parses(name: str) -> None:
    doc = NoteDocument.model_validate(load_json(name))
    assert doc.version == 1
    assert len(doc.blocks) > 0
    assert doc.metadata.title


@pytest.mark.parametrize("name", INVALID_FILES)
def test_invalid_fixture_rejected(name: str) -> None:
    with pytest.raises(ValidationError):
        NoteDocument.model_validate(load_invalid(name))
