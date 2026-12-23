"""Audio normalization, VAD-based chunking, and merge tests."""

from __future__ import annotations

import os
import subprocess
import tempfile
from pathlib import Path

from classor_processing.pipeline.audio import (
    chunk_audio,
    cleanup_chunk_files,
    compute_chunk_ranges,
    get_audio_duration_ms,
    merge_segments,
    normalize_audio,
)
from classor_processing.providers.stt import Segment


def _make_audio(path: str, seconds: float = 3.0, frequency: int = 440) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency={frequency}:duration={seconds}",
            "-ar",
            "44100",
            "-ac",
            "2",
            path,
        ],
        capture_output=True,
        check=True,
    )


def test_normalize_produces_16k_mono_wav() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        source = os.path.join(tmp, "source.m4a")
        _make_audio(source, seconds=1.5)
        output = normalize_audio(source, os.path.join(tmp, "out.wav"))
        probe = subprocess.run(
            [
                "ffprobe",
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_streams",
                output,
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        import json

        stream = json.loads(probe.stdout)["streams"][0]
        assert stream["sample_rate"] == "16000"
        assert stream["channels"] == 1
        assert 1200 <= get_audio_duration_ms(output) <= 1800


def test_compute_chunk_ranges_prefers_silence_and_overlaps() -> None:
    # 60s audio, silence at 31s-33s; cuts near the middle of the silence.
    ranges = compute_chunk_ranges(
        duration_ms=60_000,
        silences=[(31_000, 33_000)],
        chunk_duration_ms=30_000,
        overlap_ms=2_000,
    )
    assert ranges[0][0] == 0
    assert ranges[0][1] == 34_000  # cut at 32s + 2s overlap
    assert ranges[1][0] == 32_000  # next chunk starts at the cut
    assert ranges[-1][1] == 60_000
    assert all(start < end for start, end in ranges)


def test_compute_chunk_ranges_short_audio_single_chunk() -> None:
    assert compute_chunk_ranges(12_000, [], 30_000, 2_000) == [(0, 12_000)]


def test_chunk_audio_creates_overlapping_chunks() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        source = os.path.join(tmp, "normalized.wav")
        _make_audio(source, seconds=12.0)
        chunks = chunk_audio(source, chunk_duration_ms=5_000, overlap_ms=1_000)
        try:
            assert len(chunks) >= 3
            starts = [start for _, start, _ in chunks]
            assert starts == sorted(starts)
            assert starts[0] == 0
            assert chunks[-1][2] == get_audio_duration_ms(source)
            for path, start, end in chunks:
                assert Path(path).exists()
                assert end > start
            # Every chunk after the first overlaps the previous boundary.
            for previous, current in zip(chunks, chunks[1:], strict=False):
                assert current[1] < previous[2]
        finally:
            cleanup_chunk_files(chunks, keep=source)


def test_merge_segments_adjusts_timestamps_and_dedupes_overlap() -> None:
    chunk_one = [
        Segment(start_ms=0, end_ms=2_000, text="سلام دانشجو"),
        Segment(start_ms=2_000, end_ms=4_000, text="امروز دربارهٔ پشته صحبت می‌کنیم"),
    ]
    chunk_two = [
        Segment(start_ms=0, end_ms=1_000, text="دربارهٔ پشته صحبت می‌کنیم"),
        Segment(start_ms=1_000, end_ms=3_000, text="پشته یک ساختمان داده است"),
    ]
    merged = merge_segments(
        [(chunk_one, 0, 5_400), (chunk_two, 4_000, 9_000)],
        overlap_ms=1_000,
    )
    texts = [segment.text for segment in merged]
    assert texts == [
        "سلام دانشجو",
        "امروز دربارهٔ پشته صحبت می‌کنیم",
        "پشته یک ساختمان داده است",
    ]
    assert merged[2].start_ms == 5_000
    assert merged[2].end_ms == 7_000


def test_merge_segments_drops_exact_duplicate_restart() -> None:
    merged = merge_segments(
        [
            ([Segment(start_ms=0, end_ms=3_000, text="جملهٔ تکراری")], 0, 3_500),
            ([Segment(start_ms=0, end_ms=3_000, text="جملهٔ تکراری")], 3_000, 6_500),
        ]
    )
    assert len(merged) == 1
