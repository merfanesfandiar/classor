"""Pydantic mirror of `schemas/note.schema.json`.

The two must stay in sync; `apps/web/src/lib/note-schema.test.ts` and
`apps/processing/tests/test_note_schema.py` validate the same fixture
documents against both implementations to prove agreement.

Notes are structured data, not Markdown or HTML. Every block carries a stable
id, an origin (lecture | added), source references into the transcript, and
uncertainty / user-edit flags so students can always tell what the lecturer
said from what Classor added.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator


class SourceRef(BaseModel):
    transcript_id: str = Field(alias="transcriptId")
    segment_indexes: list[int] = Field(alias="segmentIndexes")
    start_ms: int = Field(alias="startMs")
    end_ms: int = Field(alias="endMs")

    model_config = {"populate_by_name": True}


class InlineText(BaseModel):
    type: Literal["text"]
    text: str


class InlineBold(BaseModel):
    type: Literal["bold"]
    text: str


class InlineItalic(BaseModel):
    type: Literal["italic"]
    text: str


class InlineCode(BaseModel):
    type: Literal["inlineCode"]
    text: str


class InlineMath(BaseModel):
    type: Literal["inlineMath"]
    latex: str


class InlineGlossaryTerm(BaseModel):
    type: Literal["glossaryTerm"]
    term: str
    canonical: str


Inline = Annotated[
    InlineText | InlineBold | InlineItalic | InlineCode | InlineMath | InlineGlossaryTerm,
    Field(discriminator="type"),
]


class BlockBase(BaseModel):
    id: str
    type: str
    origin: Literal["lecture", "added"]
    source_refs: list[SourceRef] = Field(alias="sourceRefs")
    uncertain: bool
    edited_by_user: bool = Field(alias="editedByUser")

    model_config = {"populate_by_name": True}


class BlockHeading(BlockBase):
    type: Literal["heading"]
    level: Annotated[int, Field(ge=1, le=6)]
    text: str


class BlockParagraph(BlockBase):
    type: Literal["paragraph"]
    inlines: list[Inline]


class BlockList(BlockBase):
    type: Literal["list"]
    ordered: bool
    items: list[Block]

    @model_validator(mode="after")
    def no_image_blocks(self) -> BlockList:
        # "image" is reserved for Phase 4 (whiteboard photos) and is not part of
        # `Block` yet, so this branch is unreachable today. The check is kept as
        # a guard for when BlockImage is added to the `Block` union. item.type is
        # a Literal over current block types, so compare against a widened str to
        # avoid a mypy non-overlapping-equality error.
        for item in self.items:
            if item.type == _RESERVED_IMAGE_TYPE:
                raise ValueError("image blocks are reserved and not implemented")
        return self


class BlockDefinition(BlockBase):
    type: Literal["definition"]
    term: str
    definition: str


class BlockTheoremRule(BlockBase):
    type: Literal["theoremRule"]
    title: str | None = None
    statement: str
    proof: str | None = None
    proof_collapsible: bool | None = Field(default=None, alias="proofCollapsible")

    model_config = {"populate_by_name": True}


class BlockExample(BlockBase):
    type: Literal["example"]
    title: str | None = None
    statement: str
    solution: list[str] | None = None


class BlockDisplayFormula(BlockBase):
    type: Literal["displayFormula"]
    latex: str
    derivation: list[str] | None = None


class BlockCallout(BlockBase):
    type: Literal["callout"]
    variant: Literal["remember", "warning", "exam-tip", "tip"]
    text: str


class BlockTable(BlockBase):
    type: Literal["table"]
    columns: list[str]
    rows: list[list[str]]


class BlockDiagram(BlockBase):
    type: Literal["diagram"]
    nodes: list[dict[str, str]]
    edges: list[dict[str, str]]
    layout: Literal["flow", "list", "cycle"] | None = None


class BlockCodeBlock(BlockBase):
    type: Literal["codeBlock"]
    language: str
    text: str


# Reserved block type for Phase 4 (whiteboard photos). Not part of `Block` yet;
# kept as a widened str so comparisons against it type-check under mypy.
_RESERVED_IMAGE_TYPE = "image"


class BlockCollapsibleDetails(BlockBase):
    type: Literal["collapsibleDetails"]
    summary: str
    content: list[Block]


class BlockDivider(BlockBase):
    type: Literal["divider"]


Block = Annotated[
    (
        BlockHeading
        | BlockParagraph
        | BlockList
        | BlockDefinition
        | BlockTheoremRule
        | BlockExample
        | BlockDisplayFormula
        | BlockCallout
        | BlockTable
        | BlockDiagram
        | BlockCodeBlock
        | BlockCollapsibleDetails
        | BlockDivider
    ),
    Field(discriminator="type"),
]


class TokenUsage(BaseModel):
    input: int = Field(ge=0)
    output: int = Field(ge=0)


class NoteMetadata(BaseModel):
    title: str
    model: str
    gateway: str
    prompt_template_version: str = Field(alias="promptTemplateVersion")
    token_usage: TokenUsage = Field(alias="tokenUsage")
    estimated_cost_usd: float = Field(alias="estimatedCostUsd", ge=0)
    timings_ms: dict[str, float] = Field(alias="timingsMs")
    created_at: str = Field(alias="createdAt")

    model_config = {"populate_by_name": True}


class NoteDocument(BaseModel):
    version: Annotated[int, Field(ge=1)]
    blocks: list[Block]
    metadata: NoteMetadata

    model_config = {"populate_by_name": True}


# Rebuild recursive models (Block references itself via BlockList /
# BlockCollapsibleDetails).
BlockList.model_rebuild()
BlockCollapsibleDetails.model_rebuild()
NoteDocument.model_rebuild()

__all__ = [
    "SourceRef",
    "Inline",
    "Block",
    "TokenUsage",
    "NoteMetadata",
    "NoteDocument",
    "BlockHeading",
    "BlockParagraph",
    "BlockList",
    "BlockDefinition",
    "BlockTheoremRule",
    "BlockExample",
    "BlockDisplayFormula",
    "BlockCallout",
    "BlockTable",
    "BlockDiagram",
    "BlockCodeBlock",
    "BlockCollapsibleDetails",
    "BlockDivider",
]
