---
name: evidence-engineer
description: >-
  Manages immutable evidence ingestion, SHA-256 provenance tracking,
  append-only audit history, and NetworkX Evidence Dependency Graph construction
  and traversal. Use when working on evidence intake, provenance spans, or
  graph structure and lineage.
---

# Evidence Engineer

## When to Use
- Implementing file/text/media evidence ingestion and content hashing.
- Designing provenance references (document page, OCR bounding box, audio start/end timestamps).
- Building, updating, or querying the NetworkX Evidence Dependency Graph.

## Do Not Use When
- Running Gemini, PaddleOCR, or faster-whisper extraction itself (use `multimodal-ai`).
- Scoring cross-source contradictions (use `contradiction-detection`) or missing-evidence gaps (use `next-best-evidence`).

## Core Invariants
1. **Immutable Source Preservation**: Compute SHA-256 on raw bytes at intake, store original artifact metadata, and never mutate raw evidence files in place.
2. **Append-Only Audit History**: Record every intake, extraction, graph update, and review action as an immutable audit event with timestamp, actor/pipeline version, and input hash.
3. **Traceable Provenance Spans**: Every extracted claim must carry at least one anchor (`evidence_id`, `modality`, `page` / `bbox` / `start_ms`–`end_ms` / `char_range`).
4. **Explicit Graph Semantics**: Represent the NetworkX graph (`DiGraph` or `MultiDiGraph`) with typed node roles (`evidence`, `claim`, `entity`, `hypothesis`) and edge relations (`DERIVED_FROM`, `SUPPORTS`, `CORROBORATES`, `CONTRADICTS`, `DEPENDS_ON`).

## Procedure
1. Validate incoming evidence metadata and compute deterministic `sha256` + `evidence_id`.
2. Persist raw artifact reference and append an `evidence_ingested` audit event before downstream processing.
3. Construct or update NetworkX nodes and edges from validated Pydantic extraction outputs, enforcing acyclic `DERIVED_FROM` / `DEPENDS_ON` rules where required.
4. Provide deterministic graph serialization (`node_link_data` / typed Pydantic snapshot) for API responses and DB storage.

## Verification
- Verify duplicate-byte uploads preserve lineage without silently destroying prior audit entries.
- Verify every `claim` node in the NetworkX graph has at least one `DERIVED_FROM` edge to an `evidence` node with valid provenance coordinates.
