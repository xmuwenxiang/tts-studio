"""Audio conversion, encoding, streaming header, and inspection utilities."""

from __future__ import annotations

import io
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path
from typing import Tuple

import numpy as np
import soundfile as sf


MIME_TYPES = {
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "flac": "audio/flac",
    "pcm": "audio/pcm",
}


def get_mime_type(fmt: str) -> str:
    return MIME_TYPES.get(fmt.lower(), "application/octet-stream")


def float32_to_pcm16_bytes(wav: np.ndarray) -> bytes:
    """Convert a 1D float32 numpy waveform in [-1, 1] to little-endian 16-bit PCM bytes."""
    arr = np.asarray(wav, dtype=np.float32).reshape(-1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=1.0, neginf=-1.0)
    arr = np.clip(arr, -1.0, 1.0)
    pcm16 = (arr * 32767.0).astype("<i2")
    return pcm16.tobytes()


def make_streaming_wav_header(
    sample_rate: int = 48000,
    channels: int = 1,
    bits_per_sample: int = 16,
) -> bytes:
    """Construct a standard RIFF/WAV header for chunked streaming playback."""
    byte_rate = sample_rate * channels * (bits_per_sample // 8)
    block_align = channels * (bits_per_sample // 8)
    # 0xFFFFFFFF indicates indeterminate stream length in streaming WAV
    data_size = 0xFFFFFFFF
    riff_size = 0xFFFFFFFF
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        riff_size,
        b"WAVE",
        b"fmt ",
        16,  # PCM chunk size
        1,  # PCM format
        channels,
        sample_rate,
        byte_rate,
        block_align,
        bits_per_sample,
        b"data",
        data_size,
    )


def _build_atempo_filter(speed: float) -> str:
    """Chain ffmpeg atempo filters (each supports 0.5..2.0) to match arbitrary speed in [0.25, 4.0]."""
    speed = max(0.25, min(4.0, float(speed)))
    filters = []
    remaining = speed
    while remaining > 2.0:
        filters.append("atempo=2.0")
        remaining /= 2.0
    while remaining < 0.5:
        filters.append("atempo=0.5")
        remaining /= 0.5
    filters.append(f"atempo={remaining:.4f}")
    return ",".join(filters)


def encode_audio_bytes(
    wav: np.ndarray,
    sample_rate: int,
    fmt: str = "wav",
    speed: float = 1.0,
) -> bytes:
    """Encode 1D float32 waveform into wav, flac, mp3, or pcm bytes, with optional speed adjustment."""
    fmt = fmt.lower().strip()
    if fmt not in MIME_TYPES:
        raise ValueError(f"Unsupported audio format '{fmt}'. Supported: wav, mp3, flac, pcm")

    arr = np.asarray(wav, dtype=np.float32).reshape(-1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=1.0, neginf=-1.0)
    arr = np.clip(arr, -1.0, 1.0)

    needs_speed = abs(float(speed) - 1.0) > 1e-3

    # Fast path without ffmpeg for wav/flac/pcm when speed == 1.0
    if not needs_speed:
        if fmt == "pcm":
            return float32_to_pcm16_bytes(arr)
        if fmt == "wav":
            buf = io.BytesIO()
            sf.write(buf, arr, sample_rate, format="WAV", subtype="PCM_16")
            return buf.getvalue()
        if fmt == "flac":
            buf = io.BytesIO()
            sf.write(buf, arr, sample_rate, format="FLAC")
            return buf.getvalue()

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError(f"ffmpeg is required to encode format='{fmt}' or apply speed={speed}")

    # Write intermediate WAV to buffer and pipe through ffmpeg
    wav_buf = io.BytesIO()
    sf.write(wav_buf, arr, sample_rate, format="WAV", subtype="PCM_16")
    wav_bytes = wav_buf.getvalue()

    cmd = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-f", "wav", "-i", "pipe:0"]
    if needs_speed:
        cmd.extend(["-filter:a", _build_atempo_filter(speed)])

    if fmt == "mp3":
        cmd.extend(["-c:a", "libmp3lame", "-q:a", "2", "-f", "mp3", "pipe:1"])
    elif fmt == "wav":
        cmd.extend(["-c:a", "pcm_s16le", "-f", "wav", "pipe:1"])
    elif fmt == "flac":
        cmd.extend(["-c:a", "flac", "-f", "flac", "pipe:1"])
    elif fmt == "pcm":
        cmd.extend(["-c:a", "pcm_s16le", "-f", "s16le", "pipe:1"])

    proc = subprocess.run(cmd, input=wav_bytes, capture_output=True, check=False)
    if proc.returncode != 0:
        err_msg = proc.stderr.decode("utf-8", errors="ignore").strip()
        raise RuntimeError(f"ffmpeg audio encoding failed ({fmt}): {err_msg}")
    return proc.stdout


def convert_to_clean_wav(src_path: Path, dst_path: Path, target_sr: int = 48000) -> Tuple[float, int]:
    """Convert any uploaded/recorded audio file (webm/ogg/mp3/m4a/wav/flac) to mono PCM16 WAV.

    Returns (duration_seconds, sample_rate).
    """
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin:
        cmd = [
            ffmpeg_bin,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(src_path),
            "-ac",
            "1",
            "-ar",
            str(target_sr),
            "-c:a",
            "pcm_s16le",
            str(dst_path),
        ]
        proc = subprocess.run(cmd, capture_output=True, check=False)
        if proc.returncode != 0:
            err_msg = proc.stderr.decode("utf-8", errors="ignore").strip()
            raise RuntimeError(f"Failed to decode uploaded audio via ffmpeg: {err_msg}")
    else:
        # Fallback to soundfile if ffmpeg is absent
        data, sr = sf.read(str(src_path), dtype="float32", always_2d=False)
        if data.ndim > 1:
            data = data.mean(axis=1)
        sf.write(str(dst_path), data, sr, format="WAV", subtype="PCM_16")

    info = sf.info(str(dst_path))
    return float(info.duration), int(info.samplerate)


def save_upload_as_clean_wav(raw_bytes: bytes, original_filename: str, dst_path: Path) -> Tuple[float, int]:
    """Persist raw uploaded bytes to a temporary file and convert to clean mono WAV."""
    suffix = Path(original_filename or "audio.wav").suffix or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)
    try:
        return convert_to_clean_wav(tmp_path, dst_path)
    finally:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
