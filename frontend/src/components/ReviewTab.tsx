import { type FormEvent, useState } from "react";
import type {
  ContradictionItem,
  HumanReviewCreatePayload,
  HumanReviewItem,
  RequirementItem,
  ReviewDecision,
  UserRole,
} from "../types/api";

interface ReviewTabProps {
  userRole: UserRole;
  canSubmitReview: boolean;
  contradictions: ContradictionItem[];
  requirements: RequirementItem[];
  reviews: HumanReviewItem[];
  busy: boolean;
  onSubmitReview: (payload: HumanReviewCreatePayload) => Promise<boolean>;
}

const CONTRADICTION_DECISIONS = new Set<ReviewDecision>([
  "resolve_contradiction",
  "dismiss_contradiction",
  "mark_requires_corroboration",
]);

export function ReviewTab({
  userRole,
  canSubmitReview,
  contradictions,
  requirements,
  reviews,
  busy,
  onSubmitReview,
}: ReviewTabProps) {
  const [decision, setDecision] = useState<ReviewDecision>("resolve_contradiction");
  const [contradictionId, setContradictionId] = useState("");
  const [requirementId, setRequirementId] = useState("");
  const [rationale, setRationale] = useState("");

  const needsContradiction = CONTRADICTION_DECISIONS.has(decision);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!rationale.trim()) {
      return;
    }
    if (needsContradiction && !contradictionId) {
      return;
    }

    const ok = await onSubmitReview({
      decision,
      rationale: rationale.trim(),
      contradiction_id: needsContradiction ? contradictionId : contradictionId || null,
      requirement_id: requirementId || null,
    });
    if (ok) {
      setRationale("");
    }
  }

  return (
    <div className="stack">
      {!canSubmitReview ? (
        <div className="alert alert-warning" role="note">
          <strong>Separation-of-Duties Active ({userRole}):</strong> Only independent{" "}
          <span className="mono">reviewer</span> or <span className="mono">admin</span> accounts can
          resolve contradictions, request additional evidence, or approve case closure.
        </div>
      ) : (
        <section className="card">
          <h3 className="card-title">Submit Governance Review</h3>
          <form onSubmit={(e) => void handleSubmit(e)}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="review-decision">Decision</label>
                <select
                  id="review-decision"
                  className="select"
                  value={decision}
                  onChange={(e) => setDecision(e.target.value as ReviewDecision)}
                >
                  <option value="resolve_contradiction">resolve_contradiction</option>
                  <option value="dismiss_contradiction">dismiss_contradiction</option>
                  <option value="mark_requires_corroboration">mark_requires_corroboration</option>
                  <option value="request_more_evidence">request_more_evidence</option>
                  <option value="escalate_case">escalate_case</option>
                  <option value="approve_case">approve_case (closes case)</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="review-contradiction">
                  Target Contradiction {needsContradiction ? "(required)" : "(optional)"}
                </label>
                <select
                  id="review-contradiction"
                  className="select"
                  value={contradictionId}
                  onChange={(e) => setContradictionId(e.target.value)}
                  required={needsContradiction}
                >
                  <option value="">Select contradiction...</option>
                  {contradictions.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{c.status}] {c.contradiction_type} — {c.explanation.slice(0, 56)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="review-requirement">Target Requirement (optional)</label>
                <select
                  id="review-requirement"
                  className="select"
                  value={requirementId}
                  onChange={(e) => setRequirementId(e.target.value)}
                >
                  <option value="">None</option>
                  {requirements.map((req) => (
                    <option key={req.id} value={req.id}>
                      {req.requirement_code} — {req.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="review-rationale">Human Rationale (append-only audit record)</label>
              <textarea
                id="review-rationale"
                className="textarea"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Explain the verification basis for this governance decision..."
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || (needsContradiction && !contradictionId)}
            >
              Submit Review
            </button>
          </form>
        </section>
      )}

      <section className="card">
        <h3 className="card-title">Immutable Human Review Timeline ({reviews.length})</h3>
        {reviews.length === 0 ? (
          <p className="muted">No governance reviews recorded for this case yet.</p>
        ) : (
          <div className="stack">
            {reviews.map((rev) => (
              <article
                key={rev.id}
                className="card"
                style={{ background: "var(--bg-subtle)" }}
              >
                <div className="row-between" style={{ marginBottom: "0.35rem" }}>
                  <span className="pill pill-role">{rev.decision}</span>
                  <span className="mono muted">{rev.created_at}</span>
                </div>
                <p style={{ margin: "0.25rem 0 0" }}>{rev.rationale}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
