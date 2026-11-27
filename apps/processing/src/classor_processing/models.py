"""SQLAlchemy models for the processing schema."""

from datetime import UTC, datetime

from sqlalchemy import (
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, relationship


class Base(DeclarativeBase):
    pass


def _now() -> datetime:
    return datetime.now(UTC)


class ProcessingJob(Base):
    __tablename__ = "processing_jobs"
    __table_args__ = {"schema": "processing"}

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=func.gen_random_uuid())
    lecture_session_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    status = Column(String(32), nullable=False, default="uploaded")
    stage = Column(String(32))
    progress_percent = Column(Integer, nullable=False, default=0)
    attempt_count = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=3)
    failure_reason = Column(Text)
    failure_detail = Column(Text)
    checkpoint = Column(JSONB)
    started_at = Column(DateTime(timezone=True))
    finished_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)

    transcript = relationship("Transcript", back_populates="job", uselist=False)


class Transcript(Base):
    __tablename__ = "transcripts"
    __table_args__ = {"schema": "processing"}

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=func.gen_random_uuid())
    job_id = Column(
        UUID(as_uuid=True),
        ForeignKey("processing.processing_jobs.id", ondelete="CASCADE"),
        nullable=False,
    )
    lecture_session_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    version = Column(String(16), nullable=False)  # "raw" or "corrected"
    language = Column(String(8), nullable=False, default="fa")
    full_text = Column(Text, nullable=False, default="")
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)

    job = relationship("ProcessingJob", back_populates="transcript")
    segments = relationship(
        "TranscriptSegment",
        back_populates="transcript",
        cascade="all, delete-orphan",
        order_by="TranscriptSegment.segment_index",
    )


class TranscriptSegment(Base):
    __tablename__ = "transcript_segments"
    __table_args__ = {"schema": "processing"}

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=func.gen_random_uuid())
    transcript_id = Column(
        UUID(as_uuid=True),
        ForeignKey("processing.transcripts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    segment_index = Column(Integer, nullable=False)
    start_ms = Column(Integer, nullable=False)
    end_ms = Column(Integer, nullable=False)
    text = Column(Text, nullable=False)
    confidence = Column(Float)
    edited = Column(Integer, nullable=False, default=0)  # 0/1 boolean
    uncertain = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)

    transcript = relationship("Transcript", back_populates="segments")

    __table_args__ = (  # type: ignore[assignment]
        UniqueConstraint("transcript_id", "segment_index", name="uq_transcript_segment_index"),
        {"schema": "processing"},
    )
