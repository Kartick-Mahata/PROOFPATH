---
name: contradiction-detection
description: >-
  Detects, classifies, and explains factual, temporal, numerical, and identity
  contradictions across multimodal claims in the PROOFPATH Evidence Dependency
  Graph. Use when building or refining cross-source conflict detection logic.
---

# Contradiction Detection

## When to Use
- Comparing extracted claims across documents, OCR regions, and audio transcripts.
- Implementing rule-based, numeric/date tolerance, or Gemini-assisted pairwise conflict checks validated by Pydantic.
- Storing `CONTRADICTS` edges and structured conflict explanations in the evidence graph.

## Do Not Use When
- Performing initial OCR/transcription extraction (use `multimodal-ai`).
- Ranking follow-up evidence to collect next (use `next-best-evidence`).

## Core Invariants
1. **Evidence-Grounded Conflicts Only**: Every detected contradiction must cite both conflicting `claim_id`s and their underlying source provenance spans; never fabricate a conflict or a resolution.
2. **Preserve Ambiguity**: When evidence is insufficient to resolve a conflict, mark status as `unresolved` or `requires_corroboration` instead of picking a winner arbitrarily.
3. **Deterministic Checks Before LLM Calls**: Run deterministic checks first (numeric mismatch, date/timeline conflicts, entity identifier mismatches, negation patterns) before invoking Gemini for semantic contradiction evaluation.
4. **Pydantic-Validated Conflict Schema**: Validate conflict `category`, `severity`, `confidence`, `claim_a_id`, `claim_b_id`, and `rationale` with Pydantic v2.

## Procedure
1. Normalize candidate claim pairs sharing entities, topics, or temporal anchors in the NetworkX graph.
2. Run deterministic numeric/date/attribute comparators and record clear mismatches.
3. For semantic conflicts, pass only bounded claim + provenance snippets to the structured Gemini verifier and parse via `Pydantic`.
4. Emit `CONTRADICTS` edges and conflict records with severity (`low`, `medium`, `high`, `critical`) and preserve full audit lineage.

## Verification
- Test deterministic conflict fixtures (contradicting dates, amounts, negated statements, and compatible paraphrases that must NOT trigger false positives).
- Confirm unresolved conflicts remain inspectable in graph outputs.
