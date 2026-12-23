"""Audio normalization, VAD-based chunking, and segment merging."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile

from classor_processing.providers.stt import Segment

_SILENCE_START_RE = re.compile(r"silence_start:\s*(-?[0-9.]+)")
_SILENCE_END_RE = re.compile(r"silence_end:\s*(-?[0-9.]+)")


def normalize_audio(input_path: str, output_path: str | None = None) -> str:
    """Normalize audio to 16 kHz mono WAV using ffmpeg. Returns output path."""
    if output_path is None:
        fd, output_path = tempfile.mkstemp(suffix=".wav")
        os.close(fd)
    cmd = [
        "ffmpeg",
        "-nostdin",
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
        # Never echo stderr blindly: it can contain local paths.
        raise RuntimeError("ffmpeg normalization failed")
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
        raise RuntimeError("ffprobe failed")
    data = json.loads(result.stdout)
    duration = float(data.get("format", {}).get("duration", 0))
    return int(duration * 1000)


def detect_silences(
    audio_path: str,
    silence_threshold_db: float = -40.0,
) -> list[tuple[int, int]]:
    """Return silence ranges in milliseconds via ffmpeg silencedetect."""
    cmd = [
        "ffmpeg",
        "-nostdin",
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
    pending_start: float | None = None
    for line in result.stderr.splitlines():
        start_match = _SILENCE_START_RE.search(line)
        if start_match:
            pending_start = max(0.0, float(start_match.group(1)))
            continue
        end_match = _SILENCE_END_RE.search(line)
        if end_match and pending_start is not None:
            end = max(pending_start, float(end_match.group(1)))
            silences.append((int(pending_start * 1000), int(end * 1000)))
            pending_start = None
    if pending_start is not None:
        silences.append((int(pending_start * 1000), 1_000_000_000))
    return silences


def compute_chunk_ranges(
    duration_ms: int,
    silences: list[tuple[int, int]],
    chunk_duration_ms: int = 30_000,
    overlap_ms: int = 2_000,
) -> list[tuple[int, int]]:
    """Compute overlapping chunk ranges, preferring silence boundaries."""
    if duration_ms <= 0:
        return []
    if duration_ms <= chunk_duration_ms:
        return [(0, duration_ms)]

    chunks: list[tuple[int, int]] = []
    pos = 0
    while pos < duration_ms:
        target = min(pos + chunk_duration_ms, duration_ms)
        if target >= duration_ms:
            chunks.append((pos, duration_ms))
            break

        best_cut = target
        best_dist = chunk_duration_ms
        search_floor = pos + max(1_000, chunk_duration_ms // 4)
        for s_start, s_end in silences:
            mid = (s_start + s_end) // 2
            if search_floor < mid <= target + overlap_ms:
                dist = abs(mid - target)
                if dist < best_dist:
                    best_dist = dist
                    best_cut = mid

        cut = min(max(best_cut, pos + 1_000), duration_ms)
        end = min(cut + overlap_ms, duration_ms)
        chunks.append((pos, end))
        pos = cut
        if len(chunks) > 100_000:  # defensive: never loop forever on bad input
            break

    if chunks and chunks[-1][1] < duration_ms:
        start = chunks[-1][0]
        chunks[-1] = (start, duration_ms)
    return [(start, end) for start, end in chunks if end - start >= 500]


def chunk_audio(
    audio_path: str,
    chunk_duration_ms: int = 30_000,
    overlap_ms: int = 2_000,
    silence_threshold_db: float = -40.0,
) -> list[tuple[str, int, int]]:
    """Split audio into overlapping chunks, preferring silence boundaries.

    Returns list of (chunk_path, start_ms, end_ms) in timeline order. Callers
    own the temporary chunk files and must delete them.
    """
    duration_ms = get_audio_duration_ms(audio_path)
    if duration_ms <= chunk_duration_ms:
        return [(audio_path, 0, duration_ms)]

    silences = detect_silences(audio_path, silence_threshold_db)
    ranges = compute_chunk_ranges(duration_ms, silences, chunk_duration_ms, overlap_ms)

    result_chunks: list[tuple[str, int, int]] = []
    for start_ms, end_ms in ranges:
        fd, chunk_path = tempfile.mkstemp(suffix=".wav")
        os.close(fd)
        cmd = [
            "ffmpeg",
            "-nostdin",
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


def _words(text: str) -> list[str]:
    """Whitespace tokens normalized for overlap comparison.

    Counting must match _strip_leading_words, which splits on whitespace, so
    ZWNJ compounds stay one token on both sides.
    """
    tokens: list[str] = []
    for raw in text.casefold().split():
        token = raw.strip(".,،؛؟!?:;()[]{}\"'«»")
        if token:
            tokens.append(token)
    return tokens


def _strip_leading_words(text: str, count: int) -> str:
    if count <= 0:
        return text
    parts = text.split()
    return " ".join(parts[count:])


def _overlap_word_count(previous: str, current: str, max_words: int = 12) -> int:
    prev_words = _words(previous)
    curr_words = _words(current)
    limit = min(len(prev_words), len(curr_words), max_words)
    for size in range(limit, 0, -1):
        if prev_words[-size:] == curr_words[:size]:
            return size
    return 0


def merge_segments(
    chunk_results: list[tuple[list[Segment], int, int]],
    overlap_ms: int = 2000,
) -> list[Segment]:
    """Merge chunk transcription results into one absolute timeline.

    Adjusts timestamps to the full audio and removes duplicated words in
    overlapping chunk regions.
    """
    del overlap_ms  # timestamps alone identify the overlap; kept for API compatibility
    if not chunk_results:
        return []

    merged: list[Segment] = []
    for segments, chunk_start_ms, _ in chunk_results:
        for seg in segments:
            text = seg.text.strip()
            if not text:
                continue
            start_ms = max(0, seg.start_ms + chunk_start_ms)
            end_ms = max(start_ms, seg.end_ms + chunk_start_ms)
            merged.append(
                Segment(
                    start_ms=start_ms,
                    end_ms=end_ms,
                    text=text,
                    confidence=seg.confidence,
                    language=seg.language,
                    original_index=seg.original_index,
                    uncertain=seg.uncertain,
                )
            )

    if len(merged) <= 1:
        return merged

    result: list[Segment] = [merged[0]]
    for seg in merged[1:]:
        prev = result[-1]
        # The same sentence restarted at a chunk boundary arrives exactly at
        # (or just after) the previous segment's end, so check duplicates
        # before the disjoint-timeline fast path.
        if _words(seg.text) == _words(prev.text) and seg.start_ms <= prev.end_ms + 1_000:
            if seg.end_ms > prev.end_ms:
                result[-1] = Segment(
                    start_ms=prev.start_ms,
                    end_ms=seg.end_ms,
                    text=prev.text,
                    confidence=prev.confidence,
                    language=prev.language,
                    original_index=prev.original_index,
                    uncertain=prev.uncertain,
                )
            continue
        overlap_words = _overlap_word_count(prev.text, seg.text)
        if seg.start_ms >= prev.end_ms and overlap_words == 0:
            result.append(seg)
            continue

        if overlap_words > 0:
            remainder = _strip_leading_words(seg.text, overlap_words)
            if not remainder:
                continue
            start_ms = max(seg.start_ms, prev.end_ms)
            if start_ms >= seg.end_ms:
                start_ms = seg.end_ms
            result.append(
                Segment(
                    start_ms=start_ms,
                    end_ms=seg.end_ms,
                    text=remainder,
                    confidence=seg.confidence,
                    language=seg.language,
                    original_index=seg.original_index,
                    uncertain=seg.uncertain,
                )
            )
            continue

        # Contained duplicate caused by a transcript prefix overlapping.
        if seg.end_ms <= prev.end_ms and prev.text.casefold().endswith(seg.text.casefold()):
            continue

        result.append(seg)

    result.sort(key=lambda item: (item.start_ms, item.end_ms))
    return result


def cleanup_chunk_files(chunks: list[tuple[str, int, int]], keep: str | None = None) -> None:
    for chunk_path, _, _ in chunks:
        if chunk_path != keep and os.path.exists(chunk_path):
            try:
                os.unlink(chunk_path)
            except OSError:
                pass
