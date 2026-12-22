"""Idempotent local demo data seeder for PROOFPATH (100% synthetic data).

Run from `backend/`:
    .\\.venv\\Scripts\\python.exe scripts\\seed_demo_data.py
"""
from __future__ import annotations

import hashlib
import io
import json
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import Settings, get_settings
from app.core.exceptions import ConfigurationError
from app.core.security import hash_password
from app.db.enums import (
    EvidenceModality,
    RequirementPriority,
    UploadStatus,
    UserRole,
)
from app.db.models.case import Case
from app.db.models.evidence_item import EvidenceItem
from app.db.models.requirement import Requirement
from app.db.models.user import User
from app.db.session import build_engine
from app.schemas.case import CaseCreateRequest
from app.schemas.requirement import RequirementCreateRequest
from app.services.case_service import create_case, create_requirement
from app.services.evidence_service import ingest_evidence
from app.services.extraction import extract_evidence_claims
from app.services.review_service import analyze_case

# Local-demo-only credentials (synthetic data only; never use in external environments).
DEMO_LOCAL_PASSWORD = "DemoOnly!ProofPath2026"
DEMO_CASE_CODE = "CASE-2026-IND-001"
DEFAULT_DATASET_DIR = REPO_ROOT / "demo_data" / DEMO_CASE_CODE

_DEMO_USERS: tuple[tuple[str, str, UserRole], ...] = (
    ("admin@proofpath.local", "Demo Admin", UserRole.ADMIN),
    ("investigator@proofpath.local", "Demo Investigator", UserRole.INVESTIGATOR),
    ("reviewer@proofpath.local", "Demo Reviewer", UserRole.REVIEWER),
    ("viewer@proofpath.local", "Demo Viewer", UserRole.VIEWER),
)


@dataclass(frozen=True)
class SeedSummary:
    case_id: str
    case_code: str
    users_created: int
    case_created: bool
    requirements_created: int
    evidence_created: int
    evidence_extracted: int
    newly_detected_contradictions: int
    total_contradictions: int
    open_contradictions: int
    recommendation_count: int


def _assert_safe_mock_settings(settings: Settings) -> None:
    if (
        settings.ai_mode != "mock"
        or settings.ocr_mode != "mock"
        or settings.asr_mode != "mock"
        or settings.allow_external_ai_upload
    ):
        raise ConfigurationError(
            "Demo seeding requires zero-cost offline mode "
            "(AI_MODE=mock, OCR_MODE=mock, ASR_MODE=mock, ALLOW_EXTERNAL_AI_UPLOAD=false)."
        )


def seed_demo_dataset(
    db: Session,
    settings: Settings,
    *,
    dataset_dir: Path = DEFAULT_DATASET_DIR,
) -> SeedSummary:
    """Idempotently populate synthetic hackathon demo users, case, evidence, and EDG."""
    _assert_safe_mock_settings(settings)

    if not dataset_dir.is_dir():
        raise FileNotFoundError(f"Synthetic demo dataset directory not found: {dataset_dir}")

    users_created = 0
    users_by_role: dict[UserRole, User] = {}
    for email, full_name, role in _DEMO_USERS:
        existing_user = db.scalar(select(User).where(User.email == email))
        if existing_user is None:
            existing_user = User(
                email=email,
                full_name=full_name,
                role=role,
                hashed_password=hash_password(DEMO_LOCAL_PASSWORD),
                is_active=True,
            )
            db.add(existing_user)
            users_created += 1
        users_by_role[role] = existing_user
    db.commit()

    investigator = users_by_role[UserRole.INVESTIGATOR]

    case = db.scalar(select(Case).where(Case.case_code == DEMO_CASE_CODE))
    case_created = False
    if case is None:
        case = create_case(
            db,
            CaseCreateRequest(
                case_code=DEMO_CASE_CODE,
                title="Substation Transformer B-04 Thermal & Oil Leak Safety Inspection",
                description=(
                    "Synthetic industrial inspection case demonstrating cross-source "
                    "contradiction detection, NetworkX EDG provenance, and NBEE triage."
                ),
            ),
            actor=investigator,
            ip_address="127.0.0.1",
        )
        case_created = True

    requirement_specs: tuple[
        tuple[str, str, str, EvidenceModality, RequirementPriority], ...
    ] = (
        (
            "REQ-TEMP-LOG",
            "Shift A Field Telemetry Log",
            "Primary field operator temperature and valve reading.",
            EvidenceModality.TEXT,
            RequirementPriority.HIGH,
        ),
        (
            "REQ-SUP-AUDIT",
            "Supervisor JSON Inspection Report",
            "Independent structured audit telemetry export.",
            EvidenceModality.TEXT,
            RequirementPriority.HIGH,
        ),
        (
            "REQ-THERMAL-IMG",
            "Substation Thermal Camera Snapshot",
            "Infrared camera capture of Transformer B-04 bushings.",
            EvidenceModality.IMAGE,
            RequirementPriority.MEDIUM,
        ),
        (
            "REQ-CALIB-CERT",
            "Independent Calibrated Gauge Corroboration",
            "Primary calibrated confirmation resolving conflicting temperature/valve readings.",
            EvidenceModality.DOCUMENT,
            RequirementPriority.CRITICAL,
        ),
    )

    requirements_created = 0
    reqs_by_code: dict[str, Requirement] = {}
    for code, title, desc, modality, priority in requirement_specs:
        req = db.scalar(
            select(Requirement).where(
                Requirement.case_id == case.id,
                Requirement.requirement_code == code,
            )
        )
        if req is None:
            req = create_requirement(
                db,
                case.id,
                RequirementCreateRequest(
                    requirement_code=code,
                    title=title,
                    description=desc,
                    expected_modality=modality,
                    priority=priority,
                ),
                actor=investigator,
                ip_address="127.0.0.1",
            )
            requirements_created += 1
        reqs_by_code[code] = req

    storage_root = settings.get_evidence_storage_path()
    max_upload_bytes = settings.max_upload_mb * 1024 * 1024

    evidence_specs: tuple[tuple[str, str, str, str], ...] = (
        (
            "field_sensor_log_shift_a.txt",
            "text/plain",
            "synthetic-demo://substation-b04/shift-a-telemetry",
            "REQ-TEMP-LOG",
        ),
        (
            "supervisor_inspection_report.json",
            "application/json",
            "synthetic-demo://substation-b04/supervisor-audit",
            "REQ-SUP-AUDIT",
        ),
        (
            "thermal_camera_snapshot.png",
            "image/png",
            "synthetic-demo://substation-b04/thermal-cam-02",
            "REQ-THERMAL-IMG",
        ),
    )

    evidence_created = 0
    evidence_extracted = 0
    for filename, mime_type, source_uri, req_code in evidence_specs:
        file_bytes = (dataset_dir / filename).read_bytes()
        sha256_hex = hashlib.sha256(file_bytes).hexdigest()

        ev = db.scalar(
            select(EvidenceItem).where(
                EvidenceItem.case_id == case.id,
                EvidenceItem.sha256_hash == sha256_hex,
            )
        )
        if ev is None:
            ev = ingest_evidence(
                db,
                case_id=case.id,
                actor=investigator,
                raw_filename=filename,
                declared_mime=mime_type,
                file_stream=io.BytesIO(file_bytes),
                storage_root=storage_root,
                max_upload_bytes=max_upload_bytes,
                source_uri=source_uri,
                requirement_id=reqs_by_code[req_code].id,
                ip_address="127.0.0.1",
            )
            evidence_created += 1

        if ev.upload_status != UploadStatus.PROCESSED:
            extract_evidence_claims(
                db,
                evidence_id=ev.id,
                settings=settings,
                actor=investigator,
                ip_address="127.0.0.1",
            )
            evidence_extracted += 1

    analysis = analyze_case(
        db,
        case_id=case.id,
        actor=investigator,
        ip_address="127.0.0.1",
    )

    return SeedSummary(
        case_id=str(case.id),
        case_code=case.case_code,
        users_created=users_created,
        case_created=case_created,
        requirements_created=requirements_created,
        evidence_created=evidence_created,
        evidence_extracted=evidence_extracted,
        newly_detected_contradictions=analysis.newly_detected_contradictions,
        total_contradictions=analysis.total_contradictions,
        open_contradictions=analysis.open_contradictions,
        recommendation_count=len(analysis.recommendations),
    )


def main() -> int:
    settings = get_settings()
    engine = build_engine(settings.get_database_url())
    session_factory = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    try:
        with session_factory() as db:
            summary = seed_demo_dataset(db, settings)
        print(json.dumps(asdict(summary), indent=2))
        return 0
    finally:
        engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
