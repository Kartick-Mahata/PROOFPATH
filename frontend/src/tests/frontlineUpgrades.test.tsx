import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CasePassportModal } from "../components/CasePassportModal";
import {
  clampSplitPercentage,
  EvidenceCompareSlider,
} from "../components/EvidenceCompareSlider";
import { EvidenceTab } from "../components/EvidenceTab";
import {
  extractSafetyTimelinePoints,
  SafetyRiskTimeline,
} from "../components/SafetyRiskTimeline";
import {
  buildBilingualShiftHandoffText,
  ShiftHandoffModal,
} from "../components/ShiftHandoffModal";
import type {
  CaseDetail,
  ContradictionItem,
  EvidenceClaim,
  EvidenceItem,
  GraphMetrics,
  HumanReviewItem,
  NextBestEvidenceItem,
} from "../types/api";
import {
  clearMemoryOfflineQueue,
  computeSha256Hex,
  enqueueOfflineEvidence,
  listQueuedEvidence,
  queuedItemToFile,
  updateQueuedEvidenceStatus,
} from "../utils/offlineQueue";

const TEST_CASE: CaseDetail = {
  id: "case-uuid-1",
  case_code: "CASE-2026-IND-001",
  title: "Substation Transformer B-04",
  description: "Thermal & oil leak safety inspection",
  status: "open",
  created_by_id: "user-1",
  created_at: "2026-12-22T09:00:00Z",
  updated_at: "2026-12-22T10:00:00Z",
  requirement_count: 3,
  evidence_count: 2,
};

const TEST_EVIDENCE: EvidenceItem[] = [
  {
    id: "ev-1",
    case_id: "case-uuid-1",
    uploaded_by_id: "user-1",
    original_filename: "shift_a_sensor.txt",
    storage_key: "case/ev-1.txt",
    mime_type: "text/plain",
    file_size_bytes: 128,
    sha256_hash: "a1b2c3d4".repeat(8),
    modality: "text",
    upload_status: "processed",
    source_uri: "sensor://shift-a",
    captured_at: null,
    provenance_metadata: {},
    is_immutable: true,
    created_at: "2026-12-22T09:10:00Z",
  },
  {
    id: "ev-2",
    case_id: "case-uuid-1",
    uploaded_by_id: "user-1",
    original_filename: "supervisor_log.json",
    storage_key: "case/ev-2.json",
    mime_type: "application/json",
    file_size_bytes: 256,
    sha256_hash: "e5f60718".repeat(8),
    modality: "text",
    upload_status: "verified",
    source_uri: "field://inspector",
    captured_at: null,
    provenance_metadata: {},
    is_immutable: true,
    created_at: "2026-12-22T09:30:00Z",
  },
];

const TEST_CLAIMS: EvidenceClaim[] = [
  {
    id: "cl-1",
    case_id: "case-uuid-1",
    evidence_id: "ev-1",
    claim_type: "measurement",
    subject: "transformer",
    predicate: "temperature",
    value: "42",
    unit: "C",
    confidence: 0.92,
    source_excerpt: "temperature: 42 C",
    source_location: { line: 1 },
    extractor_name: "local_text_extractor",
    extractor_mode: "deterministic_local",
    created_by_id: "user-1",
    created_at: "2026-12-22T09:11:00Z",
  },
  {
    id: "cl-2",
    case_id: "case-uuid-1",
    evidence_id: "ev-2",
    claim_type: "measurement",
    subject: "transformer",
    predicate: "temperature",
    value: "89",
    unit: "C",
    confidence: 0.95,
    source_excerpt: "temperature: 89 C",
    source_location: { line: 1 },
    extractor_name: "local_json_extractor",
    extractor_mode: "deterministic_local",
    created_by_id: "user-1",
    created_at: "2026-12-22T09:31:00Z",
  },
];

const TEST_CONTRADICTIONS: ContradictionItem[] = [
  {
    id: "con-1",
    case_id: "case-uuid-1",
    claim_a_id: "cl-1",
    claim_b_id: "cl-2",
    contradiction_type: "numeric_mismatch",
    severity: "critical",
    status: "open",
    explanation: "42 C conflicts with 89 C",
    details: {},
    detector_name: "deterministic_contradiction_detector",
    created_at: "2026-12-22T09:35:00Z",
    updated_at: "2026-12-22T09:35:00Z",
    claim_a: null,
    claim_b: null,
  },
];

const TEST_METRICS: GraphMetrics = {
  total_nodes: 6,
  total_edges: 5,
  requirement_count: 3,
  satisfied_or_partial_requirements: 2,
  missing_requirements: 1,
  requirement_coverage_ratio: 0.67,
  evidence_count: 2,
  processed_evidence_count: 2,
  unlinked_evidence_count: 0,
  quarantined_or_failed_evidence_ids: [],
  unverified_evidence_ids: [],
  claim_count: 2,
  mock_claim_count: 0,
  total_contradiction_count: 1,
  open_contradiction_count: 1,
};

const TEST_REVIEWS: HumanReviewItem[] = [];

const TEST_REC: NextBestEvidenceItem = {
  priority_score: 95,
  priority_label: "critical",
  category: "open_contradiction",
  title: "Resolve critical temperature mismatch",
  recommended_action: "Capture secondary infrared reading and oil seal check.",
  expected_modality: "image",
  rationale: "42 C vs 89 C conflict.",
  linked_ids: { contradiction_id: "con-1" },
};

describe("Printable Case Passport modal", () => {
  it("renders closed as empty and open with SHA-256 digests, QR SVG badge, lock state, and close handler", () => {
    const onClose = vi.fn();
    const closedHtml = renderToStaticMarkup(
      <CasePassportModal
        open={false}
        caseDetail={TEST_CASE}
        evidence={TEST_EVIDENCE}
        contradictions={TEST_CONTRADICTIONS}
        reviews={TEST_REVIEWS}
        metrics={TEST_METRICS}
        verificationUrl="https://proofpath.example/?case=case-uuid-1"
        onClose={onClose}
      />,
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      <CasePassportModal
        open={true}
        caseDetail={TEST_CASE}
        evidence={TEST_EVIDENCE}
        contradictions={TEST_CONTRADICTIONS}
        reviews={TEST_REVIEWS}
        metrics={TEST_METRICS}
        verificationUrl="https://proofpath.example/?case=case-uuid-1"
        onClose={onClose}
      />,
    );
    expect(openHtml).toContain("CASE-2026-IND-001");
    expect(openHtml).toContain("a1b2c3d4".repeat(8));
    expect(openHtml).toContain("1 open / 1 total");
    expect(openHtml).toContain("Unlocked — Pending Reviewer Sign-Off");
    expect(openHtml).toContain("passport-qr-svg");
    expect(openHtml).toContain("Print / Save as PDF");
    expect(openHtml).toContain("https://proofpath.example/?case=case-uuid-1");
  });
});

describe("Offline Field Evidence Queue and SHA-256", () => {
  afterEach(() => {
    clearMemoryOfflineQueue();
    vi.unstubAllGlobals();
  });

  it("computes standard SHA-256 digest and enqueues/syncs offline evidence cleanly", async () => {
    const abcDigest = await computeSha256Hex(new TextEncoder().encode("abc"));
    expect(abcDigest).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );

    const file = new File(["temperature: 88 C\n"], "offline_note.txt", {
      type: "text/plain",
    });
    const queued = await enqueueOfflineEvidence({
      caseId: "case-uuid-1",
      file,
      sourceUri: "field-mic://bn-rarh",
    });
    expect(queued.status).toBe("pending");
    expect(queued.sha256Hex).toHaveLength(64);

    const list = await listQueuedEvidence("case-uuid-1");
    expect(list).toHaveLength(1);
    expect(list[0].filename).toBe("offline_note.txt");

    const restored = queuedItemToFile(list[0]);
    expect(restored.name).toBe("offline_note.txt");

    await updateQueuedEvidenceStatus(queued.id, "synced", null);
    const updatedList = await listQueuedEvidence("case-uuid-1");
    expect(updatedList[0].status).toBe("synced");
  });

  it("renders Online pill, Save to Offline Queue, and Offline Queue section in EvidenceTab", () => {
    const html = renderToStaticMarkup(
      <EvidenceTab
        caseId="case-uuid-1"
        evidence={TEST_EVIDENCE}
        requirements={[]}
        canUploadEvidence={true}
        canVerifyIntegrity={true}
        canExtractClaims={true}
        busy={false}
        lastVerifyResult={null}
        lastExtractResult={null}
        onUploadEvidence={vi.fn(async () => true)}
        onVerifyEvidence={vi.fn(async () => undefined)}
        onExtractEvidence={vi.fn(async () => undefined)}
      />,
    );
    expect(html).toContain(">Online<");
    expect(html).toContain("Save to Offline Queue");
    expect(html).toContain("Offline Field Evidence Queue");
    expect(html).toContain("Compare Evidence (Before vs After Split Slider)");
  });
});

describe("Before vs After Evidence Comparison Slider", () => {
  it("renders synthetic thermal/oil-leak fallback previews and accessible range control", () => {
    const html = renderToStaticMarkup(
      <EvidenceCompareSlider evidence={TEST_EVIDENCE} />,
    );
    expect(html).toContain('type="range"');
    expect(html).toContain('min="0"');
    expect(html).toContain('max="100"');
    expect(html).toContain("BEFORE ·");
    expect(html).toContain("AFTER ·");
    expect(html).toContain("89 °C Thermal Hotspot");
    expect(html).toContain("42 °C Normal Operating Baseline");

    expect(clampSplitPercentage(78.4)).toBe(78);
    expect(clampSplitPercentage(-15)).toBe(0);
    expect(clampSplitPercentage(140)).toBe(100);
    expect(clampSplitPercentage(Number.NaN)).toBe(50);
  });
});

describe("Native SVG Safety Risk & Temperature Timeline", () => {
  it("extracts chronological telemetry, highlights contradicting points, and renders threshold lines", () => {
    const points = extractSafetyTimelinePoints(
      TEST_CLAIMS,
      TEST_CONTRADICTIONS,
      TEST_EVIDENCE,
    );
    expect(points).toHaveLength(2);
    expect(points[0].numericValue).toBe(42);
    expect(points[1].numericValue).toBe(89);
    expect(points[0].isContradiction).toBe(true);
    expect(points[1].isContradiction).toBe(true);

    const html = renderToStaticMarkup(
      <SafetyRiskTimeline
        claims={TEST_CLAIMS}
        contradictions={TEST_CONTRADICTIONS}
        evidence={TEST_EVIDENCE}
      />,
    );
    expect(html).toContain("<svg");
    expect(html).toContain('data-threshold="warning-85"');
    expect(html).toContain('data-threshold="critical-95"');
    expect(html).toContain("Warning Threshold (85°C)");
    expect(html).toContain("Contradicting Reading");
    expect(html).toContain("supervisor_log.json");
  });
});

describe("Bilingual (English + Bengali) Shift Handoff Summary", () => {
  it("builds English + Bengali handoff message and WhatsApp actions cleanly", () => {
    const text = buildBilingualShiftHandoffText({
      caseDetail: TEST_CASE,
      openContradictions: 1,
      coveragePct: "67%",
      topRecommendation: TEST_REC,
      verificationUrl: "https://proofpath.example/?case=case-uuid-1",
    });

    expect(text).toContain("PROOFPATH Shift Handoff — CASE-2026-IND-001");
    expect(text).toContain("Open Contradictions: 1");
    expect(text).toContain("Resolve critical temperature mismatch");
    expect(text).toContain("বাংলা শিফট হ্যান্ডঅফ সারসংক্ষেপ");
    expect(text).toContain("মামলা আইডি: CASE-2026-IND-001");
    expect(text).toContain("খোলা অসঙ্গতি (Contradictions): 1টি");
    expect(text).toContain("https://proofpath.example/?case=case-uuid-1");

    const modalHtml = renderToStaticMarkup(
      <ShiftHandoffModal
        open={true}
        caseDetail={TEST_CASE}
        metrics={TEST_METRICS}
        recommendations={[TEST_REC]}
        verificationUrl="https://proofpath.example/?case=case-uuid-1"
        onClose={vi.fn()}
      />,
    );
    expect(modalHtml).toContain("Copy for WhatsApp");
    expect(modalHtml).toContain("Open WhatsApp Share");
    expect(modalHtml).toContain("https://wa.me/?text=");
  });
});
