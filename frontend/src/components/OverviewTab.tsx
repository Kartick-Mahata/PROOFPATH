import { type FormEvent, useRef, useState } from "react";
import type {
  CaseDetail,
  EvidenceClaim,
  EvidenceItem,
  EvidenceModality,
  GraphMetrics,
  HumanReviewItem,
  NextBestEvidenceItem,
  RequirementCreatePayload,
  RequirementItem,
  RequirementPriority,
} from "../types/api";
import { getPreferredScrollBehavior } from "../utils/scroll";
import type { WorkspaceTabKey } from "./CaseSidebar";
import {
  BreakdownDonutChart,
  NbeeStripedBarChart,
  WaveActivityChart,
} from "./DashboardCharts";

interface OverviewTabProps {
  caseDetail: CaseDetail;
  requirements: RequirementItem[];
  metrics: GraphMetrics | null;
  evidence?: EvidenceItem[];
  claims?: EvidenceClaim[];
  recommendations?: NextBestEvidenceItem[];
  reviews?: HumanReviewItem[];
  searchQuery?: string;
  canCreateRequirement: boolean;
  busy: boolean;
  onCreateRequirement: (payload: RequirementCreatePayload) => Promise<boolean>;
  onNavigateTab?: (tab: WorkspaceTabKey) => void;
}

function requirementProgressPct(status: RequirementItem["status"]): number {
  if (status === "satisfied" || status === "waived") {
    return 100;
  }
  if (status === "partial") {
    return 55;
  }
  if (status === "conflicted") {
    return 40;
  }
  return 10;
}

function requirementFillColor(status: RequirementItem["status"]): string {
  if (status === "satisfied" || status === "waived") {
    return "#10b981";
  }
  if (status === "partial") {
    return "#f59e0b";
  }
  return "#ef4444";
}

function formatShortTimestamp(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}

interface OverviewKpiGridProps {
  coveragePct: string;
  metReqs: number;
  totalReqs: number;
  processedCount: number;
  totalEvidence: number;
  quarantinedCount: number;
  claimCount: number;
  mockClaimCount: number | null;
  openContradictions: number;
  totalContradictions: number | null;
  onFocusRequirements: () => void;
  onNavigateTab?: (tab: WorkspaceTabKey) => void;
}

export function OverviewKpiGrid({
  coveragePct,
  metReqs,
  totalReqs,
  processedCount,
  totalEvidence,
  quarantinedCount,
  claimCount,
  mockClaimCount,
  openContradictions,
  totalContradictions,
  onFocusRequirements,
  onNavigateTab,
}: OverviewKpiGridProps) {
  return (
    <section className="kpi-grid-2x2" aria-label="Case KPI summary">
      <button
        type="button"
        className="kpi-card kpi-card-hero kpi-card-clickable"
        onClick={onFocusRequirements}
      >
        <div className="kpi-top-row">
          <span className="kpi-label">Requirement Coverage</span>
          <span className="kpi-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
        <div className="kpi-value">{coveragePct}</div>
        <div className="row-between">
          <span className="kpi-sub">
            {metReqs} / {totalReqs} requirements met
          </span>
          <span
            className="pill"
            style={{
              background: "rgba(255,255,255,0.18)",
              borderColor: "rgba(255,255,255,0.3)",
              color: "#ffffff",
            }}
          >
            {totalReqs - metReqs === 0 && totalReqs > 0 ? "Complete" : "In Progress"}
          </span>
        </div>
      </button>

      <button
        type="button"
        className="kpi-card kpi-card-clickable"
        onClick={() => onNavigateTab?.("evidence")}
      >
        <div className="kpi-top-row">
          <span className="kpi-label">Evidence Processed</span>
          <span className="kpi-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
              <path d="M14 2v6h6" />
            </svg>
          </span>
        </div>
        <div className="kpi-value">
          {processedCount} / {totalEvidence}
        </div>
        <div className="row-between">
          <span className="kpi-sub">SHA-256 provenance</span>
          <span className={`pill ${quarantinedCount > 0 ? "pill-danger" : "pill-success"}`}>
            {quarantinedCount > 0 ? `${quarantinedCount} Quarantined` : "Verified"}
          </span>
        </div>
      </button>

      <button
        type="button"
        className="kpi-card kpi-card-clickable"
        onClick={() => onNavigateTab?.("graph")}
      >
        <div className="kpi-top-row">
          <span className="kpi-label">Extracted Claims</span>
          <span className="kpi-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="6" cy="6" r="3" />
              <circle cx="18" cy="6" r="3" />
              <circle cx="12" cy="18" r="3" />
              <path d="M8.5 7.5 11 15.5M15.5 7.5 13 15.5" />
            </svg>
          </span>
        </div>
        <div className="kpi-value">{claimCount}</div>
        <div className="row-between">
          <span className="kpi-sub">
            {mockClaimCount !== null ? `${mockClaimCount} mock-mode` : "Structured"}
          </span>
          <span className="pill pill-info">Validated</span>
        </div>
      </button>

      <button
        type="button"
        className="kpi-card kpi-card-clickable"
        onClick={() => onNavigateTab?.("analysis")}
      >
        <div className="kpi-top-row">
          <span className="kpi-label">Open Contradictions</span>
          <span className="kpi-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M10.3 3.9 1.8 18.2A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z" />
              <path d="M12 9v4M12 17h.01" strokeLinecap="round" />
            </svg>
          </span>
        </div>
        <div className="kpi-value">{openContradictions}</div>
        <div className="row-between">
          <span className="kpi-sub">
            {totalContradictions !== null
              ? `${totalContradictions} total detected`
              : "Graph conflicts"}
          </span>
          <span className={`pill ${openContradictions > 0 ? "pill-danger" : "pill-success"}`}>
            {openContradictions > 0 ? "Action Needed" : "Clear"}
          </span>
        </div>
      </button>
    </section>
  );
}

export function OverviewTab({
  caseDetail,
  requirements,
  metrics,
  evidence = [],
  claims = [],
  recommendations = [],
  reviews = [],
  searchQuery = "",
  canCreateRequirement,
  busy,
  onCreateRequirement,
  onNavigateTab,
}: OverviewTabProps) {
  const requirementsSectionRef = useRef<HTMLElement | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [reqCode, setReqCode] = useState("");
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<RequirementPriority>("high");
  const [modality, setModality] = useState<EvidenceModality | "">("document");
  const [description, setDescription] = useState("");

  async function handleAddRequirement(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!reqCode.trim() || !title.trim()) {
      return;
    }
    const ok = await onCreateRequirement({
      requirement_code: reqCode.trim(),
      title: title.trim(),
      priority,
      expected_modality: modality || null,
      description: description.trim() || null,
    });
    if (ok) {
      setReqCode("");
      setTitle("");
      setDescription("");
      setShowAddForm(false);
    }
  }

  const coveragePct = metrics ? `${Math.round(metrics.requirement_coverage_ratio * 100)}%` : "0%";
  const totalReqs = metrics?.requirement_count ?? requirements.length;
  const metReqs =
    metrics?.satisfied_or_partial_requirements ??
    requirements.filter((r) => r.status === "satisfied" || r.status === "partial").length;
  const processedCount =
    metrics?.processed_evidence_count ??
    evidence.filter((e) => e.upload_status === "processed").length;
  const totalEvidence = metrics?.evidence_count ?? Math.max(caseDetail.evidence_count, evidence.length);
  const claimCount = metrics?.claim_count ?? claims.length;
  const openContradictions = metrics?.open_contradiction_count ?? 0;

  const normalizedFilter = searchQuery.trim().toLowerCase();
  const filteredRequirements = normalizedFilter
    ? requirements.filter(
        (r) =>
          r.requirement_code.toLowerCase().includes(normalizedFilter) ||
          r.title.toLowerCase().includes(normalizedFilter),
      )
    : requirements;

  const activityRows = [
    ...evidence.map((ev) => ({
      id: `ev-${ev.id}`,
      label: ev.original_filename,
      category: ev.modality,
      status: ev.upload_status,
      timestamp: ev.created_at,
    })),
    ...reviews.map((rev) => ({
      id: `rev-${rev.id}`,
      label: rev.decision,
      category: "human_review",
      status: "recorded",
      timestamp: rev.created_at,
    })),
  ]
    .filter((row) =>
      normalizedFilter
        ? row.label.toLowerCase().includes(normalizedFilter) ||
          row.category.toLowerCase().includes(normalizedFilter)
        : true,
    )
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 6);

  return (
    <div className="stack">
      {/* Row 1: 2x2 KPI Grid (left 7) + Case Composition Donut (right 5) */}
      <div className="overview-grid-12">
        <div className="col-span-7">
          <OverviewKpiGrid
            coveragePct={coveragePct}
            metReqs={metReqs}
            totalReqs={totalReqs}
            processedCount={processedCount}
            totalEvidence={totalEvidence}
            quarantinedCount={metrics?.quarantined_or_failed_evidence_ids.length ?? 0}
            claimCount={claimCount}
            mockClaimCount={metrics ? metrics.mock_claim_count : null}
            openContradictions={openContradictions}
            totalContradictions={metrics ? metrics.total_contradiction_count : null}
            onFocusRequirements={() => {
              if (requirementsSectionRef.current?.scrollIntoView) {
                requirementsSectionRef.current.scrollIntoView({
                  behavior: getPreferredScrollBehavior(),
                  block: "start",
                });
              } else {
                onNavigateTab?.("overview");
              }
            }}
            onNavigateTab={onNavigateTab}
          />
        </div>

        <div className="col-span-5">
          <BreakdownDonutChart evidence={evidence} requirements={requirements} />
        </div>
      </div>

      {/* Row 2: Smooth SVG Area/Wave Chart (left 7) + Striped Vertical Bar Chart (right 5) */}
      <div className="overview-grid-12">
        <div className="col-span-7">
          <WaveActivityChart evidence={evidence} claims={claims} reviews={reviews} />
        </div>
        <div className="col-span-5">
          <NbeeStripedBarChart recommendations={recommendations} />
        </div>
      </div>

      {/* Row 3: Requirements Progress Table (left 6) + Recent Activity Table (right 6) */}
      <div className="overview-grid-12">
        <section ref={requirementsSectionRef} id="overview-requirements-section" className="card col-span-6">
          <div className="row-between" style={{ marginBottom: "0.75rem" }}>
            <h3 className="card-title" style={{ margin: 0 }}>
              Verification Requirements ({filteredRequirements.length})
            </h3>
            {canCreateRequirement ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setShowAddForm((prev) => !prev)}
              >
                {showAddForm ? "Cancel" : "+ Add Requirement"}
              </button>
            ) : null}
          </div>

          {showAddForm && canCreateRequirement ? (
            <form
              onSubmit={(e) => void handleAddRequirement(e)}
              style={{
                padding: "0.85rem",
                marginBottom: "0.9rem",
                borderRadius: "var(--radius-sm)",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-muted)",
              }}
            >
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="req-code">Requirement Code</label>
                  <input
                    id="req-code"
                    className="input mono"
                    value={reqCode}
                    onChange={(e) => setReqCode(e.target.value)}
                    placeholder="REQ-01"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="req-title">Title</label>
                  <input
                    id="req-title"
                    className="input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Primary sensor inspection log"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="req-priority">Priority</label>
                  <select
                    id="req-priority"
                    className="select"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as RequirementPriority)}
                  >
                    <option value="critical">critical</option>
                    <option value="high">high</option>
                    <option value="medium">medium</option>
                    <option value="low">low</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="req-modality">Expected Modality</label>
                  <select
                    id="req-modality"
                    className="select"
                    value={modality}
                    onChange={(e) => setModality(e.target.value as EvidenceModality | "")}
                  >
                    <option value="document">document</option>
                    <option value="text">text</option>
                    <option value="image">image</option>
                    <option value="audio">audio</option>
                    <option value="">any</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="req-desc">Description (optional)</label>
                <input
                  id="req-desc"
                  className="input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                Save Requirement
              </button>
            </form>
          ) : null}

          {filteredRequirements.length === 0 ? (
            <p className="muted">No matching requirements found for this case.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Requirement</th>
                    <th>Progress</th>
                    <th>Priority</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRequirements.map((req) => {
                    const pct = requirementProgressPct(req.status);
                    return (
                      <tr key={req.id}>
                        <td>
                          <div className="mono">{req.requirement_code}</div>
                          <div>{req.title}</div>
                        </td>
                        <td>
                          <div className="progress-track" title={`${pct}%`}>
                            <div
                              className="progress-fill"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: requirementFillColor(req.status),
                              }}
                            />
                          </div>
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              req.priority === "critical" || req.priority === "high"
                                ? "pill-warning"
                                : ""
                            }`}
                          >
                            {req.priority}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              req.status === "satisfied"
                                ? "pill-success"
                                : req.status === "missing"
                                  ? "pill-danger"
                                  : "pill-info"
                            }`}
                          >
                            {req.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card col-span-6">
          <div className="row-between" style={{ marginBottom: "0.75rem" }}>
            <h3 className="card-title" style={{ margin: 0 }}>
              Recent Evidence &amp; Review Activity ({activityRows.length})
            </h3>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onNavigateTab?.("review")}
            >
              Human Review ({reviews.length}) &rarr;
            </button>
          </div>

          {activityRows.length === 0 ? (
            <p className="muted">No evidence uploads or human reviews recorded yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Item / Decision</th>
                    <th>Channel</th>
                    <th>UTC</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {activityRows.map((row) => (
                    <tr key={row.id}>
                      <td style={{ wordBreak: "break-word" }}>
                        <strong>{row.label}</strong>
                      </td>
                      <td>
                        <span className="pill">{row.category}</span>
                      </td>
                      <td className="mono muted" style={{ whiteSpace: "nowrap" }}>
                        {formatShortTimestamp(row.timestamp).slice(5)}
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            row.status === "processed" ||
                            row.status === "verified" ||
                            row.status === "recorded"
                              ? "pill-success"
                              : row.status === "quarantined" || row.status === "failed"
                                ? "pill-danger"
                                : "pill-warning"
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
