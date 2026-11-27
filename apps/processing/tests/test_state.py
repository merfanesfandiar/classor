from classor_processing.pipeline.state import JobStatus, can_transition, validate_transition


def test_valid_transitions() -> None:
    assert can_transition(JobStatus.UPLOADED, JobStatus.PREPARING)
    assert can_transition(JobStatus.PREPARING, JobStatus.TRANSCRIBING)
    assert can_transition(JobStatus.TRANSCRIBING, JobStatus.CORRECTING)
    assert can_transition(JobStatus.CORRECTING, JobStatus.READY)
    assert can_transition(JobStatus.FAILED, JobStatus.PREPARING)  # retry


def test_invalid_transitions() -> None:
    assert not can_transition(JobStatus.READY, JobStatus.TRANSCRIBING)
    assert not can_transition(JobStatus.CANCELLED, JobStatus.PREPARING)
    assert not can_transition(JobStatus.UPLOADED, JobStatus.READY)


def test_validate_raises() -> None:
    import pytest

    with pytest.raises(ValueError):
        validate_transition(JobStatus.READY, JobStatus.TRANSCRIBING)
