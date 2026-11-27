"""Audio normalization, VAD-based chunking, and segment merging."""

from __future__ import annotations

import json
import os
import subprocess
import tempfile

from classor_processing.providers.stt import Segment


def normalize_audio(input_path: str, output_path: str | None = None) -> str:
    """Normalize audio to 16 kHz mono WAV using ffmpeg. Returns output path."""
    if output_path is None:
        fd, output_path = tempfile.mkstemp(suffix=".wav")
        os.close(fd)
    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        input_path,
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        output_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)  # noqa: S603
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg normalization failed: {result.stderr[:500]}")
    return output_path


def get_audio_duration_ms(audio_path: str) -> int:
    """Get audio duration in milliseconds using ffprobe."""
    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        audio_path,
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)  # noqa: S603
    if result.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {result.stderr[:500]}")
    data = json.loads(result.stdout)
    duration = float(data.get("format", {}).get("duration", 0))
    return int(duration * 1000)


def chunk_audio(
    audio_path: str,
    chunk_duration_ms: int = 30000,
    overlap_ms: int = 2000,
    silence_threshold_db: float = -40.0,
) -> list[tuple[str, int, int]]:
    """Split audio into chunks at silence boundaries.

    Returns list of (chunk_path, start_ms, end_ms).
    Uses ffmpeg silencedetect to find silence gaps, then cuts at the nearest
    silence to the target chunk boundary.
    """
    duration_ms = get_audio_duration_ms(audio_path)
    if duration_ms <= chunk_duration_ms:
        return [(audio_path, 0, duration_ms)]

    # Find silence gaps
    cmd = [
        "ffmpeg",
        "-i",
        audio_path,
        "-af",
        f"silencedetect=noise={silence_threshold_db}dB:d=0.3",
        "-f",
        "null",
        "-",
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)  # noqa: S603
    silences: list[tuple[int, int]] = []
    for line in result.stderr.split("\n"):
        if "silence_start" in line:
            parts = line.split()
            for i, p in enumerate(parts):
                if p == "silence_start:":
                    start = float(parts[i + 1])
                if p == "silence_end:":
                    end = float(parts[i + 1])
                    silences.append((int(start * 1000), int(end * 1000)))

    # Build chunk boundaries
    chunks: list[tuple[int, int]] = []
    pos = 0
    while pos < duration_ms:
        target_end = min(pos + chunk_duration_ms, duration_ms)
        if target_end >= duration_ms:
            chunks.append((pos, duration_ms))
            break

        # Find nearest silence to target_end
        best_cut = target_end
        best_dist = chunk_duration_ms
        for s_start, s_end in silences:
            mid = (s_start + s_end) // 2
            if pos < mid < target_end + overlap_ms:
                dist = abs(mid - target_end)
                if dist < best_dist:
                    best_dist = dist
                    best_cut = mid

        chunks.append((pos, min(best_cut + overlap_ms, duration_ms)))
        pos = best_cut  # overlap handled by next chunk starting at cut

    # Ensure last chunk reaches end
    if chunks and chunks[-1][1] < duration_ms:
        chunks[-1] = (chunks[-1][0], duration_ms)

    # Extract each chunk to a temp file
    result_chunks: list[tuple[str, int, int]] = []
    for start_ms, end_ms in chunks:
        if end_ms - start_ms < 500:
            continue
        fd, chunk_path = tempfile.mkstemp(suffix=".wav")
        os.close(fd)
        cmd = [
            "ffmpeg",
            "-y",
            "-i",
            audio_path,
            "-ss",
            str(start_ms / 1000.0),
            "-to",
            str(end_ms / 1000.0),
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            chunk_path,
        ]
        subprocess.run(cmd, capture_output=True, text=True, check=True)  # noqa: S603
        result_chunks.append((chunk_path, start_ms, end_ms))

    return result_chunks


def merge_segments(
    chunk_results: list[tuple[list[Segment], int, int]],
    overlap_ms: int = 2000,
) -> list[Segment]:
    """Merge chunk transcription results into one timeline.

    Removes duplicated words in overlap regions. Adjusts timestamps to
    absolute positions.
    """
    if not chunk_results:
        return []

    merged: list[Segment] = []
    for segments, chunk_start_ms, _ in chunk_results:
        for seg in segments:
            abs_seg = Segment(
                start_ms=seg.start_ms + chunk_start_ms,
                end_ms=seg.end_ms + chunk_start_ms,
                text=seg.text,
                confidence=seg.confidence,
                language=seg.language,
            )
            merged.append(abs_seg)

    # Deduplicate overlapping segments
    if len(merged) <= 1:
        return merged

    result: list[Segment] = [merged[0]]
    for seg in merged[1:]:
        prev = result[-1]
        # If this segment overlaps with the previous, check for duplicate text
        if seg.start_ms < prev.end_ms:
            # Overlap region
            # Simple dedup: if the new segment's text is a suffix of the previous, skip
            if prev.text.endswith(seg.text[: min(20, len(seg.text))]):
                continue
        result.append(seg)

    return result
