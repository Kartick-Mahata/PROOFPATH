import type {
  ContradictionItem,
  EvidenceClaim,
  EvidenceItem,
  NextBestEvidenceItem,
} from "../types/api";
import { SafetyRiskTimeline } from "./SafetyRiskTimeline";

interface AnalysisNbeeTabProps {
  contradictions: ContradictionItem[];
  recommendations: NextBestEvidenceItem[];
  claims?: EvidenceClaim[];
  evidence?: EvidenceItem[];
  canAnalyzeCase: boolean;
  busy: boolean;
  onRunAnalysis: () => Promise<void>;
}

function severityPillClass(severity: ContradictionItem["severity"]): string {
  if (severity === "critical" || severity === "high") {
    return "pill-danger";
  }
  if (severity === "medium") {
    return "pill-warning";
  }
  return "pill-info";
}

function statusPillClass(status: ContradictionItem["status"]): string {
  if (status === "open") {
    return "pill-danger";
  }
  if (status === "requires_corroboration") {
    return "pill-warning";
  }
  return "pill-success";
}

export function AnalysisNbeeTab({
  contradictions,
  recommendations,
  claims = [],
  evidence = [],
  canAnalyzeCase,
  busy,
  onRunAnalysis,
}: AnalysisNbeeTabProps) {
  return (
    <div className="stack">
      <section className="card row-between">
        <div>
          <h3 className="card-title" style={{ marginBottom: "0.25rem" }}>
            Contradiction Detection &amp; Next-Best-Evidence Engine
          </h3>
          <p className="muted" style={{ margin: 0 }}>
            Runs deterministic cross-evidence rules and recomputes transparent 0–100 priority recommendations.
          </p>
        </div>
        {canAnalyzeCase ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void onRunAnalysis()}
          >
            {busy ? "Analyzing..." : "Run Analysis"}
          </button>
        ) : null}
      </section>

      <SafetyRiskTimeline
        claims={claims}
        contradictions={contradictions}
        evidence={evidence}
      />

      <section className="card">
        <h3 className="card-title">Detected Contradictions ({contradictions.length})</h3>
        {contradictions.length === 0 ? (
          <p className="muted">No contradictions recorded. Upload claims and click Run Analysis.</p>
        ) : (
          <div className="stack">
            {contradictions.map((item) => (
              <article
                key={item.id}
                className="card"
                style={{ background: "var(--bg-subtle)" }}
              >
                <div className="row-between" style={{ marginBottom: "0.5rem" }}>
                  <div className="row-actions">
                    <span className={`pill ${severityPillClass(item.severity)}`}>
                      {item.severity}
                    </span>
                    <span className="pill">{item.contradiction_type}</span>
                    <span className={`pill ${statusPillClass(item.status)}`}>{item.status}</span>
                  </div>
                  <span className="mono muted">{item.detector_name}</span>
                </div>

                <p style={{ margin: "0.25rem 0 0.65rem" }}>{item.explanation}</p>

                {item.claim_a && item.claim_b ? (
                  <div className="form-grid">
                    <div className="kpi-card">
                      <div className="muted">{item.claim_a.original_filename}</div>
                      <div className="mono" style={{ marginTop: "0.2rem" }}>
                        {item.claim_a.predicate}: {item.claim_a.value}
                        {item.claim_a.unit ? ` ${item.claim_a.unit}` : ""}
                      </div>
                      <div className="muted">{item.claim_a.source_excerpt}</div>
                    </div>
                    <div className="kpi-card">
                      <div className="muted">{item.claim_b.original_filename}</div>
                      <div className="mono" style={{ marginTop: "0.2rem" }}>
                        {item.claim_b.predicate}: {item.claim_b.value}
                        {item.claim_b.unit ? ` ${item.claim_b.unit}` : ""}
                      </div>
                      <div className="muted">{item.claim_b.source_excerpt}</div>
                    </div>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h3 className="card-title">
          Next-Best-Evidence Recommendations ({recommendations.length})
        </h3>
        {recommendations.length === 0 ? (
          <p className="muted">No outstanding evidence gaps or uncorroborated claims detected.</p>
        ) : (
          <div className="stack">
            {recommendations.map((rec, idx) => (
              <article
                key={`${rec.category}:${rec.title}:${idx}`}
                className="card"
                style={{ background: "var(--bg-subtle)" }}
              >
                <div className="row-between" style={{ marginBottom: "0.45rem" }}>
                  <div className="row-actions">
                    <span className={`pill ${severityPillClass(rec.priority_label)}`}>
                      Score {rec.priority_score} / 100 ({rec.priority_label})
                    </span>
                    <span className="pill">{rec.category}</span>
                    {rec.expected_modality ? (
                      <span className="pill pill-info">Modality: {rec.expected_modality}</span>
                    ) : null}
                  </div>
                </div>
                <h4 style={{ margin: "0.25rem 0" }}>{rec.title}</h4>
                <p style={{ margin: "0.25rem 0" }}>{rec.recommended_action}</p>
                <p className="muted" style={{ margin: 0 }}>
                  {rec.rationale}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
