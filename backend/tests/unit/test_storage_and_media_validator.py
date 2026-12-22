from __future__ import annotations

import io
import wave
from pathlib import Path

import pytest
from PIL import Image
from pypdf import PdfWriter

from app.core.exceptions import (
    InvalidUploadError,
    PayloadTooLargeError,
    UnsupportedMediaError,
)
from app.db.enums import EvidenceModality
from app.services.media_validator import validate_uploaded_media
from app.services.storage_service import (
    resolve_storage_path,
    sanitize_filename,
    stage_upload_stream,
)


def _make_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _make_image_bytes(fmt: str) -> bytes:
    img = Image.new("RGB", (24, 16), color=(10, 120, 200))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _make_wav_bytes() -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(b"\x00\x00" * 1600)
    return buf.getvalue()


def test_sanitize_filename_and_path_containment(tmp_path: Path) -> None:
    assert sanitize_filename("../../etc/passwd.txt") == "passwd.txt"
    assert sanitize_filename(r"C:\Users\victim\report.pdf") == "report.pdf"

    for bad in ("", ".", "..", "evil\x00.pdf"):
        with pytest.raises(InvalidUploadError):
            sanitize_filename(bad)

    storage_root = tmp_path / "storage"
    storage_root.mkdir()
    safe_path = resolve_storage_path(storage_root, "case-1/item-1.pdf")
    assert safe_path.is_relative_to(storage_root.resolve())

    for bad_key in ("", "../escape.txt", "/abs/path.pdf", r"a\b.pdf", "a/../../x"):
        with pytest.raises(InvalidUploadError):
            resolve_storage_path(storage_root, bad_key)


def test_stage_upload_stream_enforces_size_bounds_and_cleans_tmp(tmp_path: Path) -> None:
    storage_root = tmp_path / "storage"
    with pytest.raises(InvalidUploadError):
        stage_upload_stream(io.BytesIO(b""), storage_root=storage_root, max_bytes=1024)

    with pytest.raises(PayloadTooLargeError):
        stage_upload_stream(
            io.BytesIO(b"A" * 2048),
            storage_root=storage_root,
            max_bytes=1024,
        )

    assert list((storage_root / ".tmp").glob("*")) == []


@pytest.mark.parametrize(
    ("filename", "mime", "content", "expected_modality"),
    [
        ("doc.pdf", "application/pdf", _make_pdf_bytes(), EvidenceModality.DOCUMENT),
        ("photo.png", "image/png", _make_image_bytes("PNG"), EvidenceModality.IMAGE),
        ("photo.jpg", "image/jpeg", _make_image_bytes("JPEG"), EvidenceModality.IMAGE),
        ("photo.webp", "image/webp", _make_image_bytes("WEBP"), EvidenceModality.IMAGE),
        ("note.txt", "text/plain", b"Witness statement line 1\nLine 2", EvidenceModality.TEXT),
        ("data.json", "application/json", b'{"claim": "verified"}', EvidenceModality.TEXT),
        ("audio.wav", "audio/wav", _make_wav_bytes(), EvidenceModality.AUDIO),
        ("audio.mp3", "audio/mpeg", b"ID3\x03\x00\x00\x00\x00\x00\x00", EvidenceModality.AUDIO),
        ("audio.ogg", "audio/ogg", b"OggS\x00\x02", EvidenceModality.AUDIO),
        ("audio.m4a", "audio/mp4", b"\x00\x00\x00\x18ftypM4A ", EvidenceModality.AUDIO),
    ],
)
def test_validate_uploaded_media_accepts_valid_formats(
    tmp_path: Path,
    filename: str,
    mime: str,
    content: bytes,
    expected_modality: EvidenceModality,
) -> None:
    file_path = tmp_path / filename
    file_path.write_bytes(content)

    result = validate_uploaded_media(
        file_path,
        sanitized_filename=filename,
        declared_mime=mime,
    )
    assert result.modality == expected_modality
    assert result.provenance_metadata


@pytest.mark.parametrize(
    ("filename", "mime", "content"),
    [
        ("payload.exe", "application/octet-stream", b"MZ\x90\x00"),
        ("page.html", "text/html", b"<html><script>alert(1)</script></html>"),
        ("vector.svg", "image/svg+xml", b"<svg onload=alert(1)></svg>"),
        ("spoofed.png", "image/png", b"MZ\x90\x00not-a-png"),
        ("spoofed.pdf", "application/pdf", b"<html>not-a-pdf</html>"),
        ("corrupt.pdf", "application/pdf", b"%PDF-1.4\ncorrupted-body"),
        ("bad.json", "application/json", b"{not-valid-json"),
        ("binary.txt", "text/plain", b"hello\x00world"),
        ("mismatch.pdf", "text/html", _make_pdf_bytes()),
    ],
)
def test_validate_uploaded_media_blocks_dangerous_and_spoofed_files(
    tmp_path: Path,
    filename: str,
    mime: str,
    content: bytes,
) -> None:
    file_path = tmp_path / filename
    file_path.write_bytes(content)

    with pytest.raises(UnsupportedMediaError):
        validate_uploaded_media(
            file_path,
            sanitized_filename=filename,
            declared_mime=mime,
        )
