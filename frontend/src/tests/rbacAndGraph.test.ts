import { describe, expect, it } from "vitest";
import type { EvidenceGraphResponse } from "../types/api";
import { computeGraphLayout, truncateLabel } from "../utils/graphLayout";
import { getRolePermissions } from "../utils/rbac";

describe("RBAC UI capability matrix", () => {
  it("enforces least privilege and separation of duties across roles", () => {
    const viewer = getRolePermissions("viewer");
    expect(viewer.canCreateCase).toBe(false);
    expect(viewer.canUploadEvidence).toBe(false);
    expect(viewer.canVerifyIntegrity).toBe(false);
    expect(viewer.canAnalyzeCase).toBe(false);
    expect(viewer.canSubmitReview).toBe(false);

    const investigator = getRolePermissions("investigator");
    expect(investigator.canCreateCase).toBe(true);
    expect(investigator.canCreateRequirement).toBe(true);
    expect(investigator.canUploadEvidence).toBe(true);
    expect(investigator.canExtractClaims).toBe(true);
    expect(investigator.canAnalyzeCase).toBe(true);
    expect(investigator.canSubmitReview).toBe(false);

    const reviewer = getRolePermissions("reviewer");
    expect(reviewer.canCreateCase).toBe(false);
    expect(reviewer.canUploadEvidence).toBe(false);
    expect(reviewer.canVerifyIntegrity).toBe(true);
    expect(reviewer.canAnalyzeCase).toBe(true);
    expect(reviewer.canSubmitReview).toBe(true);

    const admin = getRolePermissions("admin");
    expect(admin.canCreateCase).toBe(true);
    expect(admin.canUploadEvidence).toBe(true);
    expect(admin.canSubmitReview).toBe(true);
  });
});

describe("SVG Evidence Dependency Graph layout", () => {
  it("lays out case, requirement, evidence, claim layers and CONTRADICTS edges", () => {
    const graph: EvidenceGraphResponse = {
      case_id: "c1",
      nodes: [
        { id: "case:c1", node_type: "case", label: "CASE-1", attributes: {} },
        { id: "req:r1", node_type: "requirement", label: "REQ-1", attributes: {} },
        { id: "ev:e1", node_type: "evidence", label: "sensor_a.txt", attributes: {} },
        { id: "claim:k1", node_type: "claim", label: "status=SAFE", attributes: {} },
        { id: "claim:k2", node_type: "claim", label: "status=UNSAFE", attributes: {} },
      ],
      edges: [
        { source: "case:c1", target: "req:r1", relation: "HAS_REQUIREMENT", attributes: {} },
        { source: "ev:e1", target: "req:r1", relation: "SATISFIES", attributes: {} },
        { source: "ev:e1", target: "claim:k1", relation: "EXTRACTED_CLAIM", attributes: {} },
        { source: "claim:k1", target: "claim:k2", relation: "CONTRADICTS", attributes: {} },
      ],
      metrics: {
        total_nodes: 5,
        total_edges: 4,
        requirement_count: 1,
        satisfied_or_partial_requirements: 1,
        missing_requirements: 0,
        requirement_coverage_ratio: 1,
        evidence_count: 1,
        processed_evidence_count: 1,
        unlinked_evidence_count: 0,
        quarantined_or_failed_evidence_ids: [],
        unverified_evidence_ids: [],
        claim_count: 2,
        mock_claim_count: 0,
        total_contradiction_count: 1,
        open_contradiction_count: 1,
      },
    };

    const layout = computeGraphLayout(graph);
    expect(layout.nodes).toHaveLength(5);
    expect(layout.edges).toHaveLength(4);

    const xsByType = new Map(layout.nodes.map((n) => [n.node.id, n.x]));
    expect(xsByType.get("case:c1")!).toBeLessThan(xsByType.get("req:r1")!);
    expect(xsByType.get("req:r1")!).toBeLessThan(xsByType.get("ev:e1")!);
    expect(xsByType.get("ev:e1")!).toBeLessThan(xsByType.get("claim:k1")!);

    const contradictEdge = layout.edges.find((e) => e.relation === "CONTRADICTS");
    expect(contradictEdge?.pathD).toContain("C ");
    expect(truncateLabel("A".repeat(30), 10)).toBe("AAAAAAAAA…");
  });
});
