"""Pipeline state machine: explicit, validated transitions."""

from enum import StrEnum


class JobStatus(StrEnum):
    UPLOADED = "uploaded"
    PREPARING = "preparing"
    TRANSCRIBING = "transcribing"
    CORRECTING = "correcting"
    READY = "ready"
    FAILED = "failed"
    CANCELLED = "cancelled"


# Valid transitions: from -> set of allowed next states
_TRANSITIONS: dict[JobStatus, set[JobStatus]] = {
    JobStatus.UPLOADED: {JobStatus.PREPARING, JobStatus.CANCELLED},
    JobStatus.PREPARING: {JobStatus.TRANSCRIBING, JobStatus.FAILED, JobStatus.CANCELLED},
    JobStatus.TRANSCRIBING: {JobStatus.CORRECTING, JobStatus.FAILED, JobStatus.CANCELLED},
    JobStatus.CORRECTING: {JobStatus.READY, JobStatus.FAILED, JobStatus.CANCELLED},
    JobStatus.READY: {JobStatus.CANCELLED},
    JobStatus.FAILED: {JobStatus.PREPARING, JobStatus.CANCELLED},  # retry
    JobStatus.CANCELLED: set(),
}


def can_transition(current: JobStatus, target: JobStatus) -> bool:
    return target in _TRANSITIONS.get(current, set())


def validate_transition(current: JobStatus, target: JobStatus) -> None:
    if not can_transition(current, target):
        raise ValueError(f"Invalid transition: {current.value} -> {target.value}")
