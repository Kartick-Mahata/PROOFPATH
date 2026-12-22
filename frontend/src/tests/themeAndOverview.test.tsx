import { isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  BreakdownDonutChart,
  buildCaseActivitySeries,
  NbeeStripedBarChart,
  WaveActivityChart,
} from "../components/DashboardCharts";
import { OverviewKpiGrid, OverviewTab } from "../components/OverviewTab";
import { ThemeToggleSwitch } from "../components/ThemeToggleSwitch";
import { TopStatusBar } from "../components/TopStatusBar";
import type {
  CaseDetail,
  EvidenceClaim,
  EvidenceItem,
  GraphMetrics,
  HumanReviewItem,
  NextBestEvidenceItem,
  RequirementItem,
} from "../types/api";

const SAMPLE_CASE: CaseDetail = {
  id: "case-1",
  case_code: "CASE-2026-IND-001",
  title: "Substation Transformer B-04",
  description: "Synthetic inspection workspace",
  status: "open",
  created_by_id: "u1",
  created_at: "2026-12-20T09:00:00Z",
  updated_at: "2026-12-20T10:00:00Z",
  requirement_count: 2,
  evidence_count: 2,
};

const SAMPLE_EVIDENCE: EvidenceItem[] = [
  {
    id: "ev-1",
    case_id: "case-1",
    uploaded_by_id: "u1",
    original_filename: "sensor_a.txt",
    storage_key: "case-1/ev-1.txt",
    mime_type: "text/plain",
    file_size_bytes: 120,
    sha256_hash: "a".repeat(64),
    modality: "text",
    upload_status: "processed",
    source_uri: null,
    captured_at: null,
    provenance_metadata: {},
    is_immutable: true,
    created_at: "2026-12-20T09:15:00Z",
  },
  {
    id: "ev-2",
    case_id: "case-1",
    uploaded_by_id: "u1",
    original_filename: "thermal.png",
    storage_key: "case-1/ev-2.png",
    mime_type: "image/png",
    file_size_bytes: 3109,
    sha256_hash: "b".repeat(64),
    modality: "image",
    upload_status: "processed",
    source_uri: null,
    captured_at: null,
    provenance_metadata: {},
    is_immutable: true,
    created_at: "2026-12-20T09:30:00Z",
  },
];

const SAMPLE_CLAIMS: EvidenceClaim[] = [
  {
    id: "cl-1",
    case_id: "case-1",
    evidence_id: "ev-1",
    claim_type: "measurement",
    subject: "sensor_a.txt",
    predicate: "temperature",
    value: "42",
    unit: "C",
    confidence: 0.9,
    source_excerpt: "temperature: 42 C",
    source_location: { line: 1 },
    extractor_name: "local_text_extractor",
    extractor_mode: "deterministic_local",
    created_by_id: "u1",
    created_at: "2026-12-20T09:16:00Z",
  },
];

const SAMPLE_REQUIREMENTS: RequirementItem[] = [
  {
    id: "req-1",
    case_id: "case-1",
    requirement_code: "REQ-TEMP",
    title: "Shift A Telemetry",
    description: null,
    expected_modality: "text",
    priority: "high",
    status: "satisfied",
    satisfied_by_evidence_id: "ev-1",
    rationale: null,
    created_by_id: "u1",
    created_at: "2026-12-20T09:05:00Z",
    updated_at: "2026-12-20T09:20:00Z",
  },
  {
    id: "req-2",
    case_id: "case-1",
    requirement_code: "REQ-CALIB",
    title: "Backup Gauge Certificate",
    description: null,
    expected_modality: "document",
    priority: "critical",
    status: "missing",
    satisfied_by_evidence_id: null,
    rationale: null,
    created_by_id: "u1",
    created_at: "2026-12-20T09:06:00Z",
    updated_at: "2026-12-20T09:06:00Z",
  },
];

const SAMPLE_RECS: NextBestEvidenceItem[] = [
  {
    priority_score: 96,
    priority_label: "critical",
    category: "open_contradiction",
    title: "Resolve temperature mismatch",
    recommended_action: "Collect calibrated document.",
    expected_modality: "document",
    rationale: "42 C vs 89 C",
    linked_ids: { contradiction_id: "c1" },
  },
  {
    priority_score: 82,
    priority_label: "high",
    category: "missing_requirement",
    title: "Fulfill REQ-CALIB",
    recommended_action: "Upload calibration sheet.",
    expected_modality: "document",
    rationale: "Critical requirement missing.",
    linked_ids: { requirement_id: "req-2" },
  },
];

const SAMPLE_REVIEWS: HumanReviewItem[] = [
  {
    id: "rev-1",
    case_id: "case-1",
    contradiction_id: null,
    requirement_id: null,
    reviewer_id: "u2",
    decision: "escalate_case",
    rationale: "Awaiting secondary gauge check.",
    created_at: "2026-12-20T10:00:00Z",
  },
];

const SAMPLE_METRICS: GraphMetrics = {
  total_nodes: 6,
  total_edges: 5,
  requirement_count: 2,
  satisfied_or_partial_requirements: 1,
  missing_requirements: 1,
  requirement_coverage_ratio: 0.5,
  evidence_count: 2,
  processed_evidence_count: 2,
  unlinked_evidence_count: 0,
  quarantined_or_failed_evidence_ids: [],
  unverified_evidence_ids: [],
  claim_count: 1,
  mock_claim_count: 0,
  total_contradiction_count: 1,
  open_contradiction_count: 1,
};

describe("Dual-theme executive dashboard & pure-CSS/SVG charts", () => {
  it("computes real chronological series and renders SVG wave chart", () => {
    const series = buildCaseActivitySeries(
      SAMPLE_EVIDENCE,
      SAMPLE_CLAIMS,
      SAMPLE_REVIEWS,
    );
    expect(series.length).toBeGreaterThanOrEqual(3);
    expect(series[series.length - 1].claimsCount).toBe(2);

    const html = renderToStaticMarkup(
      <WaveActivityChart
        evidence={SAMPLE_EVIDENCE}
        claims={SAMPLE_CLAIMS}
        reviews={SAMPLE_REVIEWS}
      />,
    );
    expect(html).toContain("<svg");
    expect(html).toContain("proofpath-wave-fill");
    expect(html).toContain("1 Claims Tracked");
  });

  it("renders striped NBEE bars with top bar highlighted and conic-gradient donut", () => {
    const barHtml = renderToStaticMarkup(
      <NbeeStripedBarChart recommendations={SAMPLE_RECS} />,
    );
    expect(barHtml).toContain("bar-fill-highlight");
    expect(barHtml).toContain("bar-fill-striped");
    expect(barHtml).toContain("96");
    expect(barHtml).toContain("82");

    const donutHtml = renderToStaticMarkup(
      <BreakdownDonutChart
        evidence={SAMPLE_EVIDENCE}
        requirements={SAMPLE_REQUIREMENTS}
      />,
    );
    expect(donutHtml).toContain("conic-gradient(");
    expect(donutHtml).toContain("Text / JSON");
    expect(donutHtml).toContain("Image");
  });

  it("renders OverviewTab 2x2 KPI hero layout, progress bars, and activity table", () => {
    const html = renderToStaticMarkup(
      <OverviewTab
        caseDetail={SAMPLE_CASE}
        requirements={SAMPLE_REQUIREMENTS}
        metrics={SAMPLE_METRICS}
        evidence={SAMPLE_EVIDENCE}
        claims={SAMPLE_CLAIMS}
        recommendations={SAMPLE_RECS}
        reviews={SAMPLE_REVIEWS}
        canCreateRequirement={true}
        busy={false}
        onCreateRequirement={vi.fn(async () => true)}
      />,
    );

    expect(html).toContain("kpi-card-hero");
    expect(html).toContain("kpi-card-clickable");
    expect(html).toContain("50%");
    expect(html).toContain("2 / 2");
    expect(html).toContain("In Progress");
    expect(html).toContain("Verified");
    expect(html).toContain("Validated");
    expect(html).toContain("Action Needed");
    expect(html).toContain("REQ-TEMP");
    expect(html).toContain("sensor_a.txt");
    expect(html).toContain("escalate_case");
  });

  it("navigates to matching workspace tabs when clickable KPI cards are clicked", () => {
    const onNavigateTab = vi.fn();
    const onFocusRequirements = vi.fn();

    function findButtons(node: unknown, out: ReactElement<Record<string, unknown>>[] = []) {
      if (Array.isArray(node)) {
        for (const item of node) findButtons(item, out);
        return out;
      }
      if (!isValidElement(node)) {
        return out;
      }
      const props = node.props as Record<string, unknown>;
      if (node.type === "button") {
        out.push(node as ReactElement<Record<string, unknown>>);
      }
      if (props.children !== undefined) {
        findButtons(props.children, out);
      }
      return out;
    }

    function textOf(node: unknown): string {
      if (typeof node === "string" || typeof node === "number") return String(node);
      if (Array.isArray(node)) return node.map(textOf).join(" ");
      if (isValidElement(node)) {
        return textOf((node.props as Record<string, unknown>).children);
      }
      return "";
    }

    const tree = OverviewKpiGrid({
      coveragePct: "50%",
      metReqs: 1,
      totalReqs: 2,
      processedCount: 2,
      totalEvidence: 2,
      quarantinedCount: 0,
      claimCount: 1,
      mockClaimCount: 0,
      openContradictions: 1,
      totalContradictions: 1,
      onFocusRequirements,
      onNavigateTab,
    });

    const buttons = findButtons(tree);
    expect(buttons).toHaveLength(4);

    const contradictionsBtn = buttons.find((b) =>
      textOf(b).includes("Open Contradictions"),
    );
    expect(contradictionsBtn).toBeDefined();
    (contradictionsBtn!.props.onClick as () => void)();
    expect(onNavigateTab).toHaveBeenCalledWith("analysis");

    const evidenceBtn = buttons.find((b) => textOf(b).includes("Evidence Processed"));
    (evidenceBtn!.props.onClick as () => void)();
    expect(onNavigateTab).toHaveBeenCalledWith("evidence");

    const claimsBtn = buttons.find((b) => textOf(b).includes("Extracted Claims"));
    (claimsBtn!.props.onClick as () => void)();
    expect(onNavigateTab).toHaveBeenCalledWith("graph");

    const reqBtn = buttons.find((b) => textOf(b).includes("Requirement Coverage"));
    (reqBtn!.props.onClick as () => void)();
    expect(onFocusRequirements).toHaveBeenCalledTimes(1);
  });

  it("renders signed-in TopStatusBar greeting, breadcrumb, search, and theme toggle", () => {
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
          email: "inv@example.com",
          full_name: "Demo Investigator",
          role: "investigator",
          is_active: true,
          created_at: "2026-12-21T00:00:00Z",
        }}
        theme="dark"
        activeTabLabel="Overview & Requirements"
        searchQuery=""
        onToggleTheme={vi.fn()}
        onSearchChange={vi.fn()}
        onLogout={vi.fn()}
      />,
    );

    expect(html).toContain("Workspace / Overview &amp; Requirements");
    expect(html).toContain("Welcome back, Demo Investigator");
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Toggle dark mode"');
    expect(html).toContain("theme-pill-switch is-dark");
    expect(html).toContain("DI");
  });

  it("renders tactile 3D ThemeToggleSwitch with aria-checked states and invokes onToggle", () => {
    const onToggle = vi.fn();

    const darkHtml = renderToStaticMarkup(
      <ThemeToggleSwitch theme="dark" onToggle={onToggle} />,
    );
    expect(darkHtml).toContain('role="switch"');
    expect(darkHtml).toContain('aria-checked="true"');
    expect(darkHtml).toContain('aria-label="Toggle dark mode"');
    expect(darkHtml).toContain("theme-pill-switch is-dark");
    expect(darkHtml).toContain("theme-pill-knob-icon-moon");

    const lightHtml = renderToStaticMarkup(
      <ThemeToggleSwitch theme="light" onToggle={onToggle} />,
    );
    expect(lightHtml).toContain('role="switch"');
    expect(lightHtml).toContain('aria-checked="false"');
    expect(lightHtml).toContain("theme-pill-switch is-light");
    expect(lightHtml).toContain("theme-pill-knob-icon-sun");

    const switchEl = ThemeToggleSwitch({ theme: "dark", onToggle }) as ReactElement<
      Record<string, unknown>
    >;
    (switchEl.props.onClick as () => void)();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
