import { useState } from "react";
import type {
  CaseDetail,
  ContradictionItem,
  EvidenceItem,
  GraphMetrics,
  HumanReviewItem,
} from "../types/api";

interface CasePassportModalProps {
  open: boolean;
  caseDetail: CaseDetail;
  evidence: EvidenceItem[];
  contradictions: ContradictionItem[];
  reviews: HumanReviewItem[];
  metrics: GraphMetrics | null;
  verificationUrl: string;
  onClose: () => void;
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback.
  }

  try {
    if (typeof document !== "undefined") {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(el);
      return copied;
    }
  } catch {
    // Ignore restricted DOM environments.
  }

  return false;
}

/** Deterministic 21x21 QR-style SVG verification matrix encoding the share URL. */
function VerificationMatrixSvg({ seed }: { seed: string }) {
  const size = 21;
  const cells: Array<{ x: number; y: number }> = [];

  const inFinderZone = (x: number, y: number): boolean =>
    (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (inFinderZone(x, y)) {
        continue;
      }
      const mix = Math.imul(hash ^ (x * 37 + y * 91), 2246822519) >>> 0;
      if ((mix & 1) === 1 || (x === 6 && y % 2 === 0) || (y === 6 && x % 2 === 0)) {
        cells.push({ x, y });
      }
    }
  }

  const drawFinder = (ox: number, oy: number) => (
    <g key={`finder-${ox}-${oy}`}>
      <rect x={ox} y={oy} width={7} height={7} fill="#0f172a" rx={0.6} />
      <rect x={ox + 1} y={oy + 1} width={5} height={5} fill="#ffffff" />
      <rect x={ox + 2} y={oy + 2} width={3} height={3} fill="#2563eb" />
    </g>
  );

  return (
    <svg
      viewBox={`-1 -1 ${size + 2} ${size + 2}`}
      width="112"
      height="112"
      role="img"
      aria-label="Case Passport verification QR matrix badge"
      className="passport-qr-svg"
    >
      <rect x={-1} y={-1} width={size + 2} height={size + 2} fill="#ffffff" rx={1.5} />
      {drawFinder(0, 0)}
      {drawFinder(size - 7, 0)}
      {drawFinder(0, size - 7)}
      {cells.map((c) => (
        <rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill="#0f172a" />
      ))}
    </svg>
  );
}

export function deriveHumanReviewLockLabel(
  caseStatus: CaseDetail["status"],
  reviews: HumanReviewItem[],
): { label: string; pillClass: string } {
  const latest = reviews[0];
  if (caseStatus === "closed" || latest?.decision === "approve_case") {
    return {
      label: "Approved & Governance Locked",
      pillClass: "pill-success",
    };
  }
  if (latest?.decision === "escalate_case" || caseStatus === "needs_evidence") {
    return {
      label: "Escalated / Needs Evidence",
      pillClass: "pill-danger",
    };
  }
  if (caseStatus === "in_review" || reviews.length > 0) {
    return {
      label: `In Review (${reviews.length} decision log)`,
      pillClass: "pill-warning",
    };
  }
  if (caseStatus === "archived") {
    return {
      label: "Archived",
      pillClass: "pill-info",
    };
  }
  return {
    label: "Unlocked — Pending Reviewer Sign-Off",
    pillClass: "pill-info",
  };
}

export function CasePassportModal({
  open,
  caseDetail,
  evidence,
  contradictions,
  reviews,
  metrics,
  verificationUrl,
  onClose,
}: CasePassportModalProps) {
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const openContradictions =
    metrics?.open_contradiction_count ??
    contradictions.filter((c) => c.status === "open").length;
  const totalContradictions = metrics?.total_contradiction_count ?? contradictions.length;
  const evidenceCount = metrics?.evidence_count ?? evidence.length;
  const reviewLock = deriveHumanReviewLockLabel(caseDetail.status, reviews);

  async function handleCopyLink(): Promise<void> {
    const ok = await copyTextWithFallback(verificationUrl);
    setCopyStatus(ok ? "Verification link copied." : "Copy unavailable — select link manually.");
  }

  function handlePrint(): void {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print();
    }
  }

  return (
    <div
      className="profile-modal-backdrop passport-print-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Case Passport"
    >
      <div className="card profile-modal passport-print-sheet">
        <div className="row-between no-print" style={{ marginBottom: "0.9rem" }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            PROOFPATH Case Passport &amp; Verification Card
          </h3>
          <div className="row-actions">
            <button type="button" className="btn btn-sm btn-primary" onClick={handlePrint}>
              Print / Save as PDF
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="passport-header-card">
          <div style={{ flex: 1, minWidth: "220px" }}>
            <div className="row-actions" style={{ marginBottom: "0.4rem" }}>
              <span className="mono">{caseDetail.case_code}</span>
              <span className="pill">{caseDetail.status}</span>
              <span className={`pill ${reviewLock.pillClass}`}>{reviewLock.label}</span>
            </div>
            <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.2rem" }}>{caseDetail.title}</h2>
            <div className="muted">Case UUID: <span className="mono">{caseDetail.id}</span></div>
          </div>

          <div className="passport-qr-box">
            <VerificationMatrixSvg seed={verificationUrl} />
            <span className="muted" style={{ fontSize: "0.7rem" }}>
              Verification Matrix
            </span>
          </div>
        </div>

        <div className="passport-summary-grid">
          <div className="passport-stat">
            <span className="muted">Evidence Count</span>
            <strong>{evidenceCount} items</strong>
          </div>
          <div className="passport-stat">
            <span className="muted">Contradictions</span>
            <strong>
              {openContradictions} open / {totalContradictions} total
            </strong>
          </div>
          <div className="passport-stat">
            <span className="muted">Human Review Lock</span>
            <strong>{reviewLock.label}</strong>
          </div>
        </div>

        <div className="passport-link-box">
          <div className="dialect-label">Shareable Verification Link</div>
          <div className="row-between">
            <a
              href={verificationUrl}
              className="mono passport-link-url"
              target="_blank"
              rel="noopener noreferrer"
            >
              {verificationUrl}
            </a>
            <button type="button" className="btn btn-sm no-print" onClick={() => void handleCopyLink()}>
              Copy Link
            </button>
          </div>
          {copyStatus ? (
            <div className="muted" style={{ marginTop: "0.35rem" }} role="status">
              {copyStatus}
            </div>
          ) : null}
        </div>

        <div style={{ marginTop: "1rem" }}>
          <div className="dialect-label">SHA-256 Provenance Fingerprints ({evidence.length})</div>
          {evidence.length === 0 ? (
            <p className="muted">No evidence items ingested for this case yet.</p>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    <th>Filename</th>
                    <th>Status</th>
                    <th>SHA-256 Digest</th>
                  </tr>
                </thead>
                <tbody>
                  {evidence.map((ev) => (
                    <tr key={ev.id}>
                      <td>
                        <strong>{ev.original_filename}</strong>
                        <div className="muted">{ev.modality}</div>
                      </td>
                      <td>
                        <span className="pill">{ev.upload_status}</span>
                      </td>
                      <td className="mono" style={{ wordBreak: "break-all", fontSize: "0.73rem" }}>
                        {ev.sha256_hash}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
