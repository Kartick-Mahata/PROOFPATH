import { useState } from "react";
import type {
  EvidenceClaim,
  EvidenceItem,
  HumanReviewItem,
  NextBestEvidenceItem,
  RequirementItem,
} from "../types/api";

interface WavePoint {
  label: string;
  evidenceCount: number;
  claimsCount: number;
}

export function buildCaseActivitySeries(
  evidence: EvidenceItem[],
  claims: EvidenceClaim[],
  reviews: HumanReviewItem[],
): WavePoint[] {
  if (evidence.length === 0 && claims.length === 0 && reviews.length === 0) {
    return [
      { label: "Intake", evidenceCount: 0, claimsCount: 0 },
      { label: "Verify", evidenceCount: 0, claimsCount: 0 },
      { label: "Extract", evidenceCount: 0, claimsCount: 0 },
      { label: "Graph", evidenceCount: 0, claimsCount: 0 },
    ];
  }

  const orderedEvidence = [...evidence].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  const claimsByEvidence = new Map<string, number>();
  for (const claim of claims) {
    claimsByEvidence.set(
      claim.evidence_id,
      (claimsByEvidence.get(claim.evidence_id) ?? 0) + 1,
    );
  }

  const points: WavePoint[] = [{ label: "Start", evidenceCount: 0, claimsCount: 0 }];
  let cumEvidence = 0;
  let cumClaims = 0;
  orderedEvidence.forEach((ev, idx) => {
    cumEvidence += 1;
    cumClaims += claimsByEvidence.get(ev.id) ?? 0;
    points.push({
      label: `Ev ${idx + 1} (${ev.modality})`,
      evidenceCount: cumEvidence,
      claimsCount: cumClaims,
    });
  });

  if (reviews.length > 0) {
    points.push({
      label: `Reviews (${reviews.length})`,
      evidenceCount: cumEvidence,
      claimsCount: cumClaims + reviews.length,
    });
  }

  return points;
}

function buildSmoothWavePaths(
  coords: Array<{ x: number; y: number }>,
  baselineY: number,
): { linePath: string; areaPath: string } {
  if (coords.length === 0) {
    return { linePath: "", areaPath: "" };
  }
  if (coords.length === 1) {
    const p = coords[0];
    return {
      linePath: `M ${p.x} ${p.y}`,
      areaPath: `M ${p.x} ${baselineY} L ${p.x} ${p.y} L ${p.x} ${baselineY} Z`,
    };
  }

  let line = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const curr = coords[i];
    const next = coords[i + 1];
    const midX = (curr.x + next.x) / 2;
    line += ` C ${midX} ${curr.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
  }

  const last = coords[coords.length - 1];
  const first = coords[0];
  const area = `${line} L ${last.x} ${baselineY} L ${first.x} ${baselineY} Z`;
  return { linePath: line, areaPath: area };
}

export function WaveActivityChart({
  evidence,
  claims,
  reviews,
}: {
  evidence: EvidenceItem[];
  claims: EvidenceClaim[];
  reviews: HumanReviewItem[];
}) {
  const series = buildCaseActivitySeries(evidence, claims, reviews);
  const svgW = 540;
  const svgH = 210;
  const padL = 44;
  const padR = 44;
  const padT = 20;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const baselineY = padT + plotH;

  const maxVal = Math.max(
    4,
    ...series.map((p) => Math.max(p.claimsCount, p.evidenceCount)),
  );

  const coords = series.map((pt, idx) => {
    const x =
      series.length === 1
        ? padL + plotW / 2
        : padL + (idx / (series.length - 1)) * plotW;
    const y = baselineY - (pt.claimsCount / maxVal) * plotH;
    return { x: Math.round(x), y: Math.round(y), pt };
  });

  const { linePath, areaPath } = buildSmoothWavePaths(coords, baselineY);

  return (
    <section className="card" style={{ height: "100%" }}>
      <div className="chart-card-header">
        <div>
          <h3 className="card-title" style={{ marginBottom: "0.15rem" }}>
            Evidence &amp; Claim Progression
          </h3>
          <div className="muted">
            Cumulative extracted claims across ingested case evidence
          </div>
        </div>
        <span className="pill pill-info">{claims.length} Claims Tracked</span>
      </div>

      <svg
        role="img"
        aria-label="Evidence and claim progression wave chart"
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        <defs>
          <linearGradient id="proofpath-wave-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="proofpath-wave-stroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((frac) => {
          const y = Math.round(baselineY - frac * plotH);
          return (
            <line
              key={frac}
              x1={padL}
              y1={y}
              x2={svgW - padR}
              y2={y}
              stroke="var(--grid-line)"
              strokeDasharray="4 4"
            />
          );
        })}

        <line
          x1={padL}
          y1={baselineY}
          x2={svgW - padR}
          y2={baselineY}
          stroke="var(--border-muted)"
        />

        {areaPath ? <path d={areaPath} fill="url(#proofpath-wave-fill)" /> : null}
        {linePath ? (
          <path
            d={linePath}
            fill="none"
            stroke="url(#proofpath-wave-stroke)"
            strokeWidth="3"
            strokeLinecap="round"
          />
        ) : null}

        {coords.map((item, idx) => (
          <g key={`${item.pt.label}-${idx}`}>
            <circle
              cx={item.x}
              cy={item.y}
              r={4.5}
              fill="var(--bg-surface)"
              stroke="#38bdf8"
              strokeWidth="2.5"
            />
            <text
              x={item.x}
              y={svgH - 10}
              textAnchor="middle"
              fill="var(--text-secondary)"
              fontSize="11"
            >
              {item.pt.label}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}

const NBEE_SHORT_LABEL: Record<NextBestEvidenceItem["category"], string> = {
  quarantined_or_failed_evidence: "Integrity",
  open_contradiction: "Conflict",
  missing_requirement: "Missing",
  unverified_or_unprocessed_evidence: "Verify",
  low_confidence_or_mock_claim: "Mock",
};

export function NbeeStripedBarChart({
  recommendations,
}: {
  recommendations: NextBestEvidenceItem[];
}) {
  const topItems = recommendations.slice(0, 6);
  const maxScore = topItems.reduce(
    (best, item) => Math.max(best, item.priority_score),
    0,
  );

  return (
    <section className="card" style={{ height: "100%" }}>
      <div className="chart-card-header">
        <div>
          <h3 className="card-title" style={{ marginBottom: "0.15rem" }}>
            NBEE Priority Queue (0–100)
          </h3>
          <div className="muted">
            Deterministic Next-Best-Evidence scores ranked by graph impact
          </div>
        </div>
        <span className="pill">{recommendations.length} Actions</span>
      </div>

      {topItems.length === 0 ? (
        <p className="muted" style={{ padding: "2rem 0", textAlign: "center" }}>
          No open NBEE gaps. Run Analysis or upload evidence to compute priority bars.
        </p>
      ) : (
        <div className="bar-chart-grid" role="img" aria-label="NBEE Priority Bar Chart">
          {topItems.map((item, idx) => {
            const isTop = idx === 0 && item.priority_score === maxScore;
            const heightPct = Math.max(12, Math.min(100, item.priority_score));
            return (
              <div
                key={`${item.category}-${idx}`}
                className="bar-col"
                title={`${item.title} (${item.priority_score}/100)`}
              >
                <span className="bar-score-label">{item.priority_score}</span>
                <div className="bar-track">
                  <div
                    className={`bar-fill ${
                      isTop ? "bar-fill-highlight" : "bar-fill-striped"
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="bar-x-label">
                  {NBEE_SHORT_LABEL[item.category]} #{idx + 1}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

interface DonutSlice {
  label: string;
  count: number;
  color: string;
}

export function BreakdownDonutChart({
  evidence,
  requirements,
}: {
  evidence: EvidenceItem[];
  requirements: RequirementItem[];
}) {
  const [mode, setMode] = useState<"modality" | "requirements">("modality");

  const slices: DonutSlice[] =
    mode === "modality"
      ? [
          {
            label: "Document",
            count: evidence.filter((e) => e.modality === "document").length,
            color: "#2563eb",
          },
          {
            label: "Text / JSON",
            count: evidence.filter((e) => e.modality === "text").length,
            color: "#38bdf8",
          },
          {
            label: "Image",
            count: evidence.filter((e) => e.modality === "image").length,
            color: "#a78bfa",
          },
          {
            label: "Audio",
            count: evidence.filter((e) => e.modality === "audio").length,
            color: "#10b981",
          },
        ]
      : [
          {
            label: "Satisfied",
            count: requirements.filter((r) => r.status === "satisfied").length,
            color: "#10b981",
          },
          {
            label: "Partial",
            count: requirements.filter((r) => r.status === "partial").length,
            color: "#f59e0b",
          },
          {
            label: "Missing",
            count: requirements.filter((r) => r.status === "missing").length,
            color: "#ef4444",
          },
          {
            label: "Conflicted",
            count: requirements.filter((r) => r.status === "conflicted").length,
            color: "#a78bfa",
          },
        ];

  const total = slices.reduce((sum, s) => sum + s.count, 0);

  let gradientStyle = "conic-gradient(var(--bg-subtle) 0deg 360deg)";
  if (total > 0) {
    let cursor = 0;
    const segments: string[] = [];
    for (const slice of slices) {
      if (slice.count <= 0) {
        continue;
      }
      const nextCursor = cursor + (slice.count / total) * 360;
      segments.push(`${slice.color} ${cursor.toFixed(1)}deg ${nextCursor.toFixed(1)}deg`);
      cursor = nextCursor;
    }
    if (segments.length > 0) {
      gradientStyle = `conic-gradient(${segments.join(", ")})`;
    }
  }

  return (
    <section className="card" style={{ height: "100%" }}>
      <div className="chart-card-header">
        <div>
          <h3 className="card-title" style={{ marginBottom: "0.15rem" }}>
            Case Composition
          </h3>
          <div className="muted">Live breakdown by modality or checklist state</div>
        </div>
        <div className="segmented-toggle" role="group" aria-label="Breakdown mode">
          <button
            type="button"
            className={`segmented-btn ${mode === "modality" ? "active" : ""}`}
            onClick={() => setMode("modality")}
          >
            Modality
          </button>
          <button
            type="button"
            className={`segmented-btn ${mode === "requirements" ? "active" : ""}`}
            onClick={() => setMode("requirements")}
          >
            Status
          </button>
        </div>
      </div>

      <div className="donut-layout">
        <div
          className="donut-ring"
          role="img"
          aria-label={`${mode} breakdown donut chart`}
          style={{ background: gradientStyle }}
        >
          <div className="donut-hole">
            <span className="donut-total-num">{total}</span>
            <span className="donut-total-sub">
              {mode === "modality" ? "Evidence" : "Reqs"}
            </span>
          </div>
        </div>

        <div className="donut-legend">
          {slices.map((slice) => (
            <div key={slice.label} className="donut-legend-row">
              <span className="donut-legend-left">
                <span
                  className="donut-dot"
                  style={{ backgroundColor: slice.color }}
                />
                <span>{slice.label}</span>
              </span>
              <strong>{slice.count}</strong>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
