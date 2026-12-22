import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AnalysisNbeeTab } from "../components/AnalysisNbeeTab";
import { GraphClaimsTab } from "../components/GraphClaimsTab";
import { ReviewTab } from "../components/ReviewTab";
import { TopStatusBar } from "../components/TopStatusBar";
import type {
  ContradictionItem,
  EvidenceClaim,
  EvidenceGraphResponse,
  NextBestEvidenceItem,
} from "../types/api";

describe("PROOFPATH React component rendering", () => {
  it("renders mock-mode guardrail and user role badges in TopStatusBar", () => {
    const html = renderToStaticMarkup(
      <TopStatusBar
        appName="PROOFPATH"
        health={{
          status: "ok",
          app: "PROOFPATH",
          ai_mode: "mock",
          ocr_mode: "mock",
          asr_mode: "mock",
          allow_external_ai_upload: false,
        }}
        healthError={null}
        user={{
          id: "u1",
          email: "rev@example.com",
          full_name: "Lead Reviewer",
          role: "reviewer",
          is_active: true,
          created_at: "2026-12-21T00:00:00Z",
        }}
        onLogout={vi.fn()}
      />,
    );

    expect(html).toContain("AI: mock | OCR: mock | ASR: mock");
    expect(html).toContain("Lead Reviewer");
    expect(html).toContain("reviewer");
  });

  it("renders SVG EDG nodes, CONTRADICTS edges, and claim provenance excerpts", () => {
    const graph: EvidenceGraphResponse = {
      case_id: "c1",
      nodes: [
        { id: "case:c1", node_type: "case", label: "CASE-1", attributes: { case_code: "CASE-1" } },
        { id: "claim:a", node_type: "claim", label: "status=SAFE", attributes: {} },
        { id: "claim:b", node_type: "claim", label: "status=UNSAFE", attributes: {} },
      ],
      edges: [
        { source: "claim:a", target: "claim:b", relation: "CONTRADICTS", attributes: {} },
      ],
      metrics: {
        total_nodes: 3,
        total_edges: 1,
        requirement_count: 0,
        satisfied_or_partial_requirements: 0,
        missing_requirements: 0,
        requirement_coverage_ratio: 0,
        evidence_count: 0,
        processed_evidence_count: 0,
        unlinked_evidence_count: 0,
        quarantined_or_failed_evidence_ids: [],
        unverified_evidence_ids: [],
        claim_count: 2,
        mock_claim_count: 0,
        total_contradiction_count: 1,
        open_contradiction_count: 1,
      },
    };
    const claims: EvidenceClaim[] = [
      {
        id: "a",
        case_id: "c1",
        evidence_id: "e1",
        claim_type: "status",
        subject: "log_a.txt",
        predicate: "status",
        value: "SAFE",
        unit: null,
        confidence: 0.9,
        source_excerpt: "status: SAFE",
        source_location: { line: 1 },
        extractor_name: "deterministic_local",
        extractor_mode: "deterministic_local",
        created_by_id: "u1",
        created_at: "2026-12-21T00:00:00Z",
      },
    ];

    const html = renderToStaticMarkup(<GraphClaimsTab graph={graph} claims={claims} />);
    expect(html).toContain("<svg");
    expect(html).toContain('data-relation="CONTRADICTS"');
    expect(html).toContain("status: SAFE");
  });

  it("renders contradiction details and NBEE priority scores", () => {
    const contradictions: ContradictionItem[] = [
      {
        id: "con-1",
        case_id: "c1",
        claim_a_id: "a",
        claim_b_id: "b",
        contradiction_type: "status_conflict",
        severity: "critical",
        status: "open",
        explanation: "Status conflict between log_a and log_b.",
        details: {},
        detector_name: "deterministic_contradiction_detector",
        created_at: "2026-12-21T00:00:00Z",
        updated_at: "2026-12-21T00:00:00Z",
        claim_a: null,
        claim_b: null,
      },
    ];
    const recommendations: NextBestEvidenceItem[] = [
      {
        priority_score: 92,
        priority_label: "critical",
        category: "open_contradiction",
        title: "Resolve critical status_conflict: status",
        recommended_action: "Collect primary verification record.",
        expected_modality: "document",
        rationale: "Conflicting safety assertions.",
        linked_ids: { contradiction_id: "con-1" },
      },
    ];

    const html = renderToStaticMarkup(
      <AnalysisNbeeTab
        contradictions={contradictions}
        recommendations={recommendations}
        canAnalyzeCase={true}
        busy={false}
        onRunAnalysis={vi.fn(async () => undefined)}
      />,
    );

    expect(html).toContain("status_conflict");
    expect(html).toContain("Score 92 / 100 (critical)");
    expect(html).toContain("Run Analysis");
  });

  it("enforces separation-of-duties notice for investigators and shows review form for reviewers", () => {
    const investigatorHtml = renderToStaticMarkup(
      <ReviewTab
        userRole="investigator"
        canSubmitReview={false}
        contradictions={[]}
        requirements={[]}
        reviews={[]}
        busy={false}
        onSubmitReview={vi.fn(async () => true)}
      />,
    );
    expect(investigatorHtml).toContain("Separation-of-Duties Active (investigator)");
    expect(investigatorHtml).not.toContain("Submit Governance Review");

    const reviewerHtml = renderToStaticMarkup(
      <ReviewTab
        userRole="reviewer"
        canSubmitReview={true}
        contradictions={[]}
        requirements={[]}
        reviews={[]}
        busy={false}
        onSubmitReview={vi.fn(async () => true)}
      />,
    );
    expect(reviewerHtml).toContain("Submit Governance Review");
    expect(reviewerHtml).toContain("approve_case");
  });
});
