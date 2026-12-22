from __future__ import annotations

import json
import warnings
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.core.exceptions import UnsupportedMediaError
from app.db.enums import EvidenceModality

MAX_IMAGE_PIXELS = 40_000_000

BLOCKED_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".exe",
        ".dll",
        ".bat",
        ".cmd",
        ".ps1",
        ".sh",
        ".html",
        ".htm",
        ".svg",
        ".js",
        ".mjs",
        ".php",
        ".py",
        ".vbs",
        ".msi",
    }
)

BLOCKED_MIMES: frozenset[str] = frozenset(
    {
        "text/html",
        "application/xhtml+xml",
        "image/svg+xml",
        "application/x-msdownload",
        "application/x-dosexec",
        "application/javascript",
        "text/javascript",
    }
)


@dataclass(frozen=True)
class ExtensionPolicy:
    """Allowed upload specification per file extension."""

    modality: EvidenceModality
    canonical_mime: str
    accepted_mimes: frozenset[str]


ALLOWED_EXTENSIONS: dict[str, ExtensionPolicy] = {
    ".pdf": ExtensionPolicy(
        modality=EvidenceModality.DOCUMENT,
        canonical_mime="application/pdf",
        accepted_mimes=frozenset({"application/pdf", "application/octet-stream"}),
    ),
    ".png": ExtensionPolicy(
        modality=EvidenceModality.IMAGE,
        canonical_mime="image/png",
        accepted_mimes=frozenset({"image/png", "application/octet-stream"}),
    ),
    ".jpg": ExtensionPolicy(
        modality=EvidenceModality.IMAGE,
        canonical_mime="image/jpeg",
        accepted_mimes=frozenset({"image/jpeg", "application/octet-stream"}),
    ),
    ".jpeg": ExtensionPolicy(
        modality=EvidenceModality.IMAGE,
        canonical_mime="image/jpeg",
        accepted_mimes=frozenset({"image/jpeg", "application/octet-stream"}),
    ),
    ".webp": ExtensionPolicy(
        modality=EvidenceModality.IMAGE,
        canonical_mime="image/webp",
        accepted_mimes=frozenset({"image/webp", "application/octet-stream"}),
    ),
    ".txt": ExtensionPolicy(
        modality=EvidenceModality.TEXT,
        canonical_mime="text/plain",
        accepted_mimes=frozenset({"text/plain", "application/octet-stream"}),
    ),
    ".md": ExtensionPolicy(
        modality=EvidenceModality.TEXT,
        canonical_mime="text/markdown",
        accepted_mimes=frozenset({"text/markdown", "text/plain", "application/octet-stream"}),
    ),
    ".csv": ExtensionPolicy(
        modality=EvidenceModality.TEXT,
        canonical_mime="text/csv",
        accepted_mimes=frozenset({"text/csv", "text/plain", "application/octet-stream"}),
    ),
    ".json": ExtensionPolicy(
        modality=EvidenceModality.TEXT,
        canonical_mime="application/json",
        accepted_mimes=frozenset({"application/json", "text/plain", "application/octet-stream"}),
    ),
    ".wav": ExtensionPolicy(
        modality=EvidenceModality.AUDIO,
        canonical_mime="audio/wav",
        accepted_mimes=frozenset(
            {"audio/wav", "audio/x-wav", "audio/wave", "application/octet-stream"}
        ),
    ),
    ".mp3": ExtensionPolicy(
        modality=EvidenceModality.AUDIO,
        canonical_mime="audio/mpeg",
        accepted_mimes=frozenset({"audio/mpeg", "audio/mp3", "application/octet-stream"}),
    ),
    ".ogg": ExtensionPolicy(
        modality=EvidenceModality.AUDIO,
        canonical_mime="audio/ogg",
        accepted_mimes=frozenset({"audio/ogg", "application/ogg", "application/octet-stream"}),
    ),
    ".m4a": ExtensionPolicy(
        modality=EvidenceModality.AUDIO,
        canonical_mime="audio/mp4",
        accepted_mimes=frozenset({"audio/mp4", "audio/x-m4a", "application/octet-stream"}),
    ),
}


@dataclass(frozen=True)
class ValidatedMedia:
    """Validated file classification and extracted intake provenance metadata."""

    extension: str
    modality: EvidenceModality
    canonical_mime: str
    provenance_metadata: dict[str, Any]


def _read_header(file_path: Path, size: int = 1024) -> bytes:
    with file_path.open("rb") as handle:
        return handle.read(size)


def _validate_pdf(file_path: Path, header: bytes) -> dict[str, Any]:
    if not header.lstrip().startswith(b"%PDF-"):
        raise UnsupportedMediaError("File content does not match PDF signature.")
    try:
        with file_path.open("rb") as handle:
            reader = PdfReader(handle, strict=False)
            is_encrypted = bool(reader.is_encrypted)
            page_count = 0 if is_encrypted else len(reader.pages)
    except (PdfReadError, ValueError, OSError) as exc:
        raise UnsupportedMediaError("Invalid or corrupted PDF document.") from exc

    return {
        "format": "pdf",
        "page_count": page_count,
        "is_encrypted": is_encrypted,
    }


def _validate_image(file_path: Path, ext: str, header: bytes) -> dict[str, Any]:
    expected_formats = {
        ".png": ("PNG", header.startswith(b"\x89PNG\r\n\x1a\n")),
        ".jpg": ("JPEG", header.startswith(b"\xff\xd8\xff")),
        ".jpeg": ("JPEG", header.startswith(b"\xff\xd8\xff")),
        ".webp": (
            "WEBP",
            len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP",
        ),
    }
    expected_fmt, magic_ok = expected_formats[ext]
    if not magic_ok:
        raise UnsupportedMediaError(f"File content does not match {expected_fmt} signature.")

    previous_limit = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(file_path) as img_verify:
                img_verify.verify()
            with Image.open(file_path) as img:
                fmt = (img.format or "").upper()
                if fmt != expected_fmt:
                    raise UnsupportedMediaError("Image format mismatch.")
                width, height = img.size
                if width <= 0 or height <= 0 or (width * height) > MAX_IMAGE_PIXELS:
                    raise UnsupportedMediaError("Image dimensions exceed safety limits.")
    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        ValueError,
        OSError,
    ) as exc:
        if isinstance(exc, UnsupportedMediaError):
            raise
        raise UnsupportedMediaError("Invalid or unsafe image file.") from exc
    finally:
        Image.MAX_IMAGE_PIXELS = previous_limit

    return {
        "format": expected_fmt.lower(),
        "width": width,
        "height": height,
    }


def _validate_text(file_path: Path, ext: str) -> dict[str, Any]:
    raw_bytes = file_path.read_bytes()
    if b"\x00" in raw_bytes:
        raise UnsupportedMediaError("Binary NUL bytes are not allowed in text files.")

    try:
        decoded = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise UnsupportedMediaError("Text evidence must be valid UTF-8.") from exc

    if ext == ".json":
        try:
            json.loads(decoded)
        except json.JSONDecodeError as exc:
            raise UnsupportedMediaError("Invalid JSON content.") from exc

    return {
        "format": ext.lstrip("."),
        "encoding": "utf-8",
        "char_count": len(decoded),
        "line_count": len(decoded.splitlines()),
    }


def _validate_audio(file_path: Path, ext: str, header: bytes) -> dict[str, Any]:
    if ext == ".wav":
        if not (len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WAVE"):
            raise UnsupportedMediaError("File content does not match WAV signature.")
        try:
            with wave.open(str(file_path), "rb") as wav_file:
                channels = wav_file.getnchannels()
                sample_rate = wav_file.getframerate()
                frames = wav_file.getnframes()
                duration_ms = (
                    int((frames / sample_rate) * 1000) if sample_rate > 0 else 0
                )
        except (wave.Error, EOFError, OSError) as exc:
            raise UnsupportedMediaError("Invalid WAV audio header.") from exc
        return {
            "format": "wav",
            "channels": channels,
            "sample_rate_hz": sample_rate,
            "duration_ms": duration_ms,
        }

    if ext == ".mp3":
        is_mp3 = header.startswith(b"ID3") or (
            len(header) >= 2 and header[0] == 0xFF and (header[1] & 0xE0) == 0xE0
        )
        if not is_mp3:
            raise UnsupportedMediaError("File content does not match MP3 signature.")
        return {"format": "mp3"}

    if ext == ".ogg":
        if not header.startswith(b"OggS"):
            raise UnsupportedMediaError("File content does not match OGG signature.")
        return {"format": "ogg"}

    if ext == ".m4a":
        if not (len(header) >= 12 and header[4:8] == b"ftyp"):
            raise UnsupportedMediaError("File content does not match M4A/MP4 signature.")
        return {"format": "m4a"}

    raise UnsupportedMediaError("Unsupported audio format.")


def validate_uploaded_media(
    file_path: Path,
    *,
    sanitized_filename: str,
    declared_mime: str | None,
) -> ValidatedMedia:
    """Validate extension, MIME type, magic bytes, and structural metadata."""
    ext = Path(sanitized_filename).suffix.lower()
    mime = (declared_mime or "application/octet-stream").split(";")[0].strip().lower()

    if ext in BLOCKED_EXTENSIONS or mime in BLOCKED_MIMES:
        raise UnsupportedMediaError("Executable, HTML, or scriptable media types are blocked.")

    policy = ALLOWED_EXTENSIONS.get(ext)
    if policy is None:
        raise UnsupportedMediaError(f"Unsupported evidence file extension '{ext or 'none'}'.")

    if mime and mime not in policy.accepted_mimes:
        raise UnsupportedMediaError(
            f"Declared MIME type '{mime}' is not allowed for '{ext}'."
        )

    header = _read_header(file_path)
    if policy.modality == EvidenceModality.DOCUMENT:
        metadata = _validate_pdf(file_path, header)
    elif policy.modality == EvidenceModality.IMAGE:
        metadata = _validate_image(file_path, ext, header)
    elif policy.modality == EvidenceModality.TEXT:
        metadata = _validate_text(file_path, ext)
    elif policy.modality == EvidenceModality.AUDIO:
        metadata = _validate_audio(file_path, ext, header)
    else:
        raise UnsupportedMediaError("Unsupported evidence modality.")

    return ValidatedMedia(
        extension=ext,
        modality=policy.modality,
        canonical_mime=policy.canonical_mime,
        provenance_metadata=metadata,
    )
