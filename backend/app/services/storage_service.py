from __future__ import annotations

import hashlib
import os
import re
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO

from app.core.exceptions import InvalidUploadError, PayloadTooLargeError

CHUNK_SIZE = 65_536
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")


@dataclass(frozen=True)
class StagedUpload:
    """Temporary upload artifact staged inside storage_root/.tmp before commit."""

    temp_path: Path
    sha256_hash: str
    file_size_bytes: int


def sanitize_filename(raw_filename: str | None) -> str:
    """Strip directory traversal segments and unsafe control characters."""
    if not raw_filename:
        raise InvalidUploadError("Uploaded file must have a valid filename.")

    if "\x00" in raw_filename:
        raise InvalidUploadError("Filename contains illegal null bytes.")

    normalized = raw_filename.replace("\\", "/")
    basename = normalized.split("/")[-1].strip()
    cleaned = _CONTROL_CHARS_RE.sub("", basename)

    if not cleaned or cleaned in {".", ".."}:
        raise InvalidUploadError("Uploaded file must have a valid filename.")

    if len(cleaned) > 255:
        stem, dot, ext = cleaned.rpartition(".")
        if dot and len(ext) <= 16:
            cleaned = f"{stem[: 255 - len(ext) - 1]}.{ext}"
        else:
            cleaned = cleaned[:255]

    return cleaned


def resolve_storage_path(storage_root: Path, storage_key: str) -> Path:
    """Resolve storage_key strictly inside storage_root to prevent path traversal."""
    if (
        not storage_key
        or "\x00" in storage_key
        or "\\" in storage_key
        or storage_key.startswith("/")
    ):
        raise InvalidUploadError("Invalid evidence storage key.")

    parts = [part for part in storage_key.split("/") if part]
    if not parts or any(part in {".", ".."} for part in parts):
        raise InvalidUploadError("Invalid evidence storage key.")

    root_resolved = storage_root.resolve()
    candidate = (root_resolved / Path(*parts)).resolve()
    if candidate == root_resolved or not candidate.is_relative_to(root_resolved):
        raise InvalidUploadError("Storage path escapes evidence storage root.")
    return candidate


def cleanup_file(path: Path | None) -> None:
    """Remove a staged or orphaned file if it exists."""
    if path is not None and path.exists():
        path.unlink(missing_ok=True)


def stage_upload_stream(
    stream: BinaryIO,
    *,
    storage_root: Path,
    max_bytes: int,
) -> StagedUpload:
    """Stream upload chunks to a temporary file while hashing and enforcing max_bytes."""
    tmp_dir = storage_root.resolve() / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    temp_path = tmp_dir / f"{uuid.uuid4()}.part"

    digest = hashlib.sha256()
    total_bytes = 0
    try:
        with temp_path.open("wb") as out_file:
            while True:
                chunk = stream.read(CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > max_bytes:
                    raise PayloadTooLargeError(
                        f"Upload exceeds maximum allowed size of {max_bytes} bytes."
                    )
                digest.update(chunk)
                out_file.write(chunk)
    except Exception:
        cleanup_file(temp_path)
        raise

    if total_bytes == 0:
        cleanup_file(temp_path)
        raise InvalidUploadError("Uploaded file cannot be empty.")

    return StagedUpload(
        temp_path=temp_path,
        sha256_hash=digest.hexdigest(),
        file_size_bytes=total_bytes,
    )


def commit_staged_file(
    staged_path: Path,
    *,
    storage_root: Path,
    storage_key: str,
) -> Path:
    """Move a validated temporary file into its final UUID-based storage location."""
    dest_path = resolve_storage_path(storage_root, storage_key)
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    os.replace(staged_path, dest_path)
    return dest_path


def compute_file_sha256(file_path: Path) -> str:
    """Compute hex SHA-256 of a stored file using streaming chunks."""
    digest = hashlib.sha256()
    with file_path.open("rb") as handle:
        while True:
            chunk = handle.read(CHUNK_SIZE)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()
