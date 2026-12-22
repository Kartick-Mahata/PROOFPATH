import { useState } from "react";
import type { ContradictionItem, EvidenceClaim, EvidenceItem } from "../types/api";

export const WARNING_TEMP_THRESHOLD_C = 85;
export const CRITICAL_TEMP_THRESHOLD_C = 95;

export interface SafetyTimelinePoint {
  claimId: string;
  label: string;
  claimText: string;
  sourceFilename: string;
  timestamp: string;
  numericValue: number;
  unitLabel: string;
  isContradiction: boolean;
  severity: "critical" | "warning" | "normal";
}

export function extractSafetyTimelinePoints(
  claims: EvidenceClaim[],
  contradictions: ContradictionItem[],
  evidence: EvidenceItem[] = [],
): SafetyTimelinePoint[] {
  const contradictedIds = new Set<string>();
  for (const c of contradictions) {
    contradictedIds.add(c.claim_a_id);
    contradictedIds.add(c.claim_b_id);
  }

  const evidenceById = new Map<string, EvidenceItem>();
  for (const ev of evidence) {
    evidenceById.set(ev.id, ev);
  }

  const parsed: SafetyTimelinePoint[] = [];
  for (const claim of claims) {
    const rawNum = Number.parseFloat(String(claim.value).replace(/[^\d.-]/g, ""));
    const isNumericSignal =
      Number.isFinite(rawNum) &&
      (claim.claim_type === "measurement" ||
        /temp|heat|pressure|volt|amp|level|risk|oil/i.test(claim.predicate));
    if (!isNumericSignal) {
      continue;
    }

    const rawUnit = (claim.unit ?? "").trim();
    const isFahrenheit = /^f$/i.test(rawUnit) || /fahrenheit/i.test(rawUnit);
    const normalizedVal = isFahrenheit
      ? Math.round((((rawNum - 32) * 5) / 9) * 10) / 10
      : rawNum;
    const unitLabel = isFahrenheit ? "°C" : rawUnit ? rawUnit : "°C";

    const ev = evidenceById.get(claim.evidence_id);
    const sourceFilename = ev?.original_filename ?? claim.subject;
    const timestamp = ev?.captured_at ?? ev?.created_at ?? claim.created_at;
    const isContradiction = contradictedIds.has(claim.id);

    let severity: SafetyTimelinePoint["severity"] = "normal";
    if (isContradiction || normalizedVal >= CRITICAL_TEMP_THRESHOLD_C) {
      severity = "critical";
    } else if (normalizedVal >= WARNING_TEMP_THRESHOLD_C) {
      severity = "warning";
    }

    parsed.push({
      claimId: claim.id,
      label: `${normalizedVal}${unitLabel}`,
      claimText: `${claim.predicate}: ${claim.value}${rawUnit ? ` ${rawUnit}` : ""} (${claim.source_excerpt})`,
      sourceFilename,
      timestamp,
      numericValue: normalizedVal,
      unitLabel,
      isContradiction,
      severity,
    });
  }

  return parsed.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export function SafetyRiskTimeline({
  claims,
  contradictions,
  evidence = [],
}: {
  claims: EvidenceClaim[];
  contradictions: ContradictionItem[];
  evidence?: EvidenceItem[];
}) {
  const points = extractSafetyTimelinePoints(claims, contradictions, evidence);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(
    points[points.length - 1]?.claimId ?? null,
  );

  const activePoint =
    points.find((p) => p.claimId === selectedClaimId) ?? points[points.length - 1] ?? null;

  const svgW = 640;
  const svgH = 228;
  const padL = 52;
  const padR = 26;
  const padT = 24;
  const padB = 36;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const baseBottom = padT + plotH;

  const maxData = Math.max(105, ...points.map((p) => p.numericValue + 10));
  const minData = Math.min(20, ...points.map((p) => Math.floor(p.numericValue / 10) * 10));

  const yForValue = (val: number): number => {
    const ratio = (val - minData) / Math.max(1, maxData - minData);
    return Math.round(baseBottom - ratio * plotH);
  };

  const warningY = yForValue(WARNING_TEMP_THRESHOLD_C);
  const criticalY = yForValue(CRITICAL_TEMP_THRESHOLD_C);

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? Math.round(padL + plotW / 2)
        : Math.round(padL + (idx / (points.length - 1)) * plotW);
    const y = yForValue(pt.numericValue);
    return { x, y, pt };
  });

  const linePoints = coords.map((c) => `${c.x},${c.y}`).join(" ");

  const markerFill = (sev: SafetyTimelinePoint["severity"]) => {
    if (sev === "critical") return "#ef4444";
    if (sev === "warning") return "#f59e0b";
    return "#10b981";
  };

  return (
    <section className="card" aria-label="Safety Risk and Temperature Timeline">
      <div className="chart-card-header">
        <div>
          <h3 className="card-title" style={{ marginBottom: "0.15rem" }}>
            Safety Risk &amp; Temperature Timeline
          </h3>
          <div className="muted">
            Chronological extracted numeric claims against 85°C warning &amp; 95°C critical limits
          </div>
        </div>
        <div className="row-actions">
          <span className="pill pill-warning">Warning: {WARNING_TEMP_THRESHOLD_C}°C</span>
          <span className="pill pill-danger">Critical: {CRITICAL_TEMP_THRESHOLD_C}°C</span>
        </div>
      </div>

      {points.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          No numeric measurement claims extracted yet. Extract telemetry claims (e.g. temperature °C)
          to populate the Safety Risk Timeline.
        </p>
      ) : (
        <>
          <svg
            role="img"
            aria-label="Safety risk and temperature time-series SVG chart"
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ width: "100%", height: "auto", display: "block" }}
          >
            {/* Horizontal grid lines */}
            {[minData, Math.round((minData + maxData) / 2), WARNING_TEMP_THRESHOLD_C, CRITICAL_TEMP_THRESHOLD_C].map(
              (tick) => {
                const ty = yForValue(tick);
                return (
                  <g key={`tick-${tick}`}>
                    <line
                      x1={padL}
                      y1={ty}
                      x2={svgW - padR}
                      y2={ty}
                      stroke="var(--chart-grid)"
                      strokeWidth="1"
                      strokeDasharray={
                        tick === WARNING_TEMP_THRESHOLD_C || tick === CRITICAL_TEMP_THRESHOLD_C
                          ? undefined
                          : "3 4"
                      }
                    />
                    <text
                      x={padL - 8}
                      y={ty + 4}
                      textAnchor="end"
                      fill="var(--text-secondary)"
                      fontSize="11"
                    >
                      {tick}°
                    </text>
                  </g>
                );
              },
            )}

            {/* Warning dashed threshold (85C) */}
            <line
              x1={padL}
              y1={warningY}
              x2={svgW - padR}
              y2={warningY}
              stroke="#f59e0b"
              strokeWidth="1.6"
              strokeDasharray="6 4"
              data-threshold="warning-85"
            />
            <text x={svgW - padR - 4} y={warningY - 5} textAnchor="end" fill="#f59e0b" fontSize="10" fontWeight="700">
              Warning Threshold (85°C)
            </text>

            {/* Critical dashed threshold (95C) */}
            <line
              x1={padL}
              y1={criticalY}
              x2={svgW - padR}
              y2={criticalY}
              stroke="#ef4444"
              strokeWidth="1.6"
              strokeDasharray="4 4"
              data-threshold="critical-95"
            />
            <text x={svgW - padR - 4} y={criticalY - 5} textAnchor="end" fill="#ef4444" fontSize="10" fontWeight="700">
              Critical Threshold (95°C)
            </text>

            {/* Time series polyline */}
            {coords.length > 1 ? (
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={linePoints}
              />
            ) : null}

            {/* Interactive Data Markers */}
            {coords.map(({ x, y, pt }) => {
              const color = markerFill(pt.severity);
              const isSelected = activePoint?.claimId === pt.claimId;
              return (
                <g
                  key={pt.claimId}
                  tabIndex={0}
                  role="button"
                  aria-label={`${pt.sourceFilename}: ${pt.label}${pt.isContradiction ? " (contradiction)" : ""}`}
                  style={{ cursor: "pointer", outline: "none" }}
                  onMouseEnter={() => setSelectedClaimId(pt.claimId)}
                  onFocus={() => setSelectedClaimId(pt.claimId)}
                  onClick={() => setSelectedClaimId(pt.claimId)}
                >
                  {pt.isContradiction || isSelected ? (
                    <circle
                      cx={x}
                      cy={y}
                      r={isSelected ? 10 : 8}
                      fill={color}
                      fillOpacity={0.22}
                      stroke={color}
                      strokeWidth="1.5"
                    />
                  ) : null}
                  <circle
                    cx={x}
                    cy={y}
                    r={5.5}
                    fill={color}
                    stroke="#ffffff"
                    strokeWidth="1.8"
                  />
                  <text
                    x={x}
                    y={y - 12}
                    textAnchor="middle"
                    fill={color}
                    fontSize="11"
                    fontWeight="700"
                  >
                    {pt.label}
                  </text>
                  <text
                    x={x}
                    y={baseBottom + 18}
                    textAnchor="middle"
                    fill="var(--text-secondary)"
                    fontSize="10"
                  >
                    {pt.sourceFilename.slice(0, 14)}
                  </text>
                </g>
              );
            })}
          </svg>

          {activePoint ? (
            <div className="timeline-tooltip-bar" role="status">
              <div>
                <strong>{activePoint.sourceFilename}</strong> &mdash;{" "}
                <span className="mono">{activePoint.claimText}</span>
              </div>
              <div className="row-actions">
                <span className="mono muted">{activePoint.timestamp.slice(0, 19).replace("T", " ")}</span>
                {activePoint.isContradiction ? (
                  <span className="pill pill-danger">Contradicting Reading</span>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
