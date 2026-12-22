import { useEffect, useState } from "react";
import type { CaseDetail, GraphMetrics, NextBestEvidenceItem } from "../types/api";
import { copyTextWithFallback } from "./CasePassportModal";

interface ShiftHandoffModalProps {
  open: boolean;
  caseDetail: CaseDetail;
  metrics: GraphMetrics | null;
  recommendations: NextBestEvidenceItem[];
  verificationUrl: string;
  onClose: () => void;
}

function bengaliStatusLabel(status: CaseDetail["status"]): string {
  if (status === "closed") return "বন্ধ / অনুমোদিত (Closed)";
  if (status === "needs_evidence") return "আরও প্রমাণ প্রয়োজন (Needs Evidence)";
  if (status === "in_review") return "পর্যালোচনা চলছে (In Review)";
  if (status === "archived") return "সংরক্ষিত (Archived)";
  return "খোলা (Open)";
}

export function buildBilingualShiftHandoffText(params: {
  caseDetail: CaseDetail;
  openContradictions: number;
  coveragePct: string;
  topRecommendation: NextBestEvidenceItem | null;
  verificationUrl: string;
}): string {
  const {
    caseDetail,
    openContradictions,
    coveragePct,
    topRecommendation,
    verificationUrl,
  } = params;

  const topActionEn = topRecommendation
    ? `[${topRecommendation.priority_label.toUpperCase()} ${topRecommendation.priority_score}/100] ${topRecommendation.title} — ${topRecommendation.recommended_action}`
    : "No unresolved evidence blockers.";
  const topActionBn = topRecommendation
    ? `${topRecommendation.title} (${topRecommendation.recommended_action})`
    : "কোনো বাকি প্রমাণ বা জরুরি কাজ নেই।";

  return [
    `PROOFPATH Shift Handoff — ${caseDetail.case_code}`,
    `Case: ${caseDetail.title}`,
    `Status: ${caseDetail.status} | Coverage: ${coveragePct} | Open Contradictions: ${openContradictions}`,
    `Next Best Evidence: ${topActionEn}`,
    `Verify Link: ${verificationUrl}`,
    "",
    `--- বাংলা শিফট হ্যান্ডঅফ সারসংক্ষেপ ---`,
    `মামলা আইডি: ${caseDetail.case_code} (${caseDetail.title})`,
    `বর্তমান অবস্থা: ${bengaliStatusLabel(caseDetail.status)} | কভারেজ: ${coveragePct}`,
    `খোলা অসঙ্গতি (Contradictions): ${openContradictions}টি`,
    `পরবর্তী করণীয়: ${topActionBn}`,
    `যাচাই লিংক: ${verificationUrl}`,
  ].join("\n");
}

export function ShiftHandoffModal({
  open,
  caseDetail,
  metrics,
  recommendations,
  verificationUrl,
  onClose,
}: ShiftHandoffModalProps) {
  const openContradictions = metrics?.open_contradiction_count ?? 0;
  const coveragePct = metrics
    ? `${Math.round(metrics.requirement_coverage_ratio * 100)}%`
    : "0%";
  const topRecommendation = recommendations[0] ?? null;

  const generated = buildBilingualShiftHandoffText({
    caseDetail,
    openContradictions,
    coveragePct,
    topRecommendation,
    verificationUrl,
  });

  const [messageText, setMessageText] = useState(generated);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  useEffect(() => {
    setMessageText(generated);
    setCopyFeedback(null);
  }, [generated, open]);

  if (!open) {
    return null;
  }

  async function handleCopyForWhatsApp(): Promise<void> {
    const ok = await copyTextWithFallback(messageText);
    setCopyFeedback(
      ok
        ? "Bilingual handoff message copied to clipboard for WhatsApp."
        : "Clipboard unavailable — select text above to copy.",
    );
  }

  const whatsAppShareUrl = `https://wa.me/?text=${encodeURIComponent(messageText)}`;

  return (
    <div
      className="profile-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Bilingual Shift Handoff Summary"
    >
      <div className="card profile-modal">
        <div className="row-between" style={{ marginBottom: "0.75rem" }}>
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              Shift Handoff Summary (English + বাংলা)
            </h3>
            <div className="muted">
              One-click frontline handoff ready for WhatsApp or shift logbook
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="field">
          <label htmlFor="handoff-summary-box">Ready-to-Share Bilingual Handoff Note</label>
          <textarea
            id="handoff-summary-box"
            className="textarea"
            style={{ minHeight: "220px", fontFamily: "var(--font-sans)", lineHeight: 1.5 }}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
          />
        </div>

        <div className="row-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleCopyForWhatsApp()}
          >
            Copy for WhatsApp
          </button>
          <a
            href={whatsAppShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn"
            style={{ textDecoration: "none" }}
          >
            Open WhatsApp Share
          </a>
        </div>

        {copyFeedback ? (
          <div className="alert alert-info" style={{ marginTop: "0.75rem" }} role="status">
            {copyFeedback}
          </div>
        ) : null}
      </div>
    </div>
  );
}
