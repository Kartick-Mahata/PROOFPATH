---
name: next-best-evidence
description: >-
  Analyzes gaps, single-source bottlenecks, weak confidence chains, and
  unresolved contradictions in the NetworkX Evidence Dependency Graph to rank
  high-value follow-up evidence recommendations. Use when building uncertainty
  scoring or next-best-evidence recommendation features.
---

# Next Best Evidence

## When to Use
- Implementing graph-based evidence gap detection and recommendation ranking.
- Scoring which missing document, unverified claim, or unresolved contradiction most impacts conclusion reliability.
- Designing UI/API payloads explaining *why* an evidence item is requested next.

## Do Not Use When
- Constructing the base evidence graph or hashing raw uploads (use `evidence-engineer`).
- Detecting contradictions themselves (use `contradiction-detection`).

## Core Invariants
1. **Graph-Derived Traceability**: Recommendations must trace directly to identifiable NetworkX subgraphs (uncorroborated root claims, `CONTRADICTS` pairs, high-centrality dependencies with low confidence, or missing modalities).
2. **Deterministic, Explainable Scoring**: Compute transparent priority scores (e.g., graph dependency impact × uncertainty/conflict weight) in Python rather than opaque black-box scores.
3. **Actionable Specificity**: Each recommendation must specify target `claim_id` / `conflict_id`, missing evidence type (e.g., primary receipt, timestamped audio clarification, higher-res scan), and expected impact on graph confidence.
4. **Strict Pydantic Output**: Validate ranked recommendation items with Pydantic v2 before returning from FastAPI.

## Procedure
1. Traverse the NetworkX Evidence Dependency Graph to collect:
   - High out-degree or conclusion-critical claims backed by a single source (`corroboration_count == 1`).
   - Active `CONTRADICTS` edges that remain `unresolved`.
   - Claims derived from low-confidence OCR/ASR spans below threshold.
2. Score and rank candidate gaps deterministically by downstream dependency impact and severity.
3. Optionally format human-readable acquisition prompts using a Pydantic-validated template or Gemini helper without altering the underlying priority math.
4. Return ranked `NextBestEvidenceItem` entries linked to affected node/edge IDs.

## Verification
- Unit-test synthetic NetworkX graphs with single-source bottlenecks, resolved vs unresolved contradictions, and isolated nodes to verify deterministic ranking order.
