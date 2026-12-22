import { type FormEvent, useState } from "react";
import type {
  EvidenceExtractionResponse,
  EvidenceItem,
  EvidenceVerifyResponse,
  RequirementItem,
} from "../types/api";

interface EvidenceTabProps {
  evidence: EvidenceItem[];
  requirements: RequirementItem[];
  canUploadEvidence: boolean;
  canVerifyIntegrity: boolean;
  canExtractClaims: boolean;
  busy: boolean;
  lastVerifyResult: EvidenceVerifyResponse | null;
  lastExtractResult: EvidenceExtractionResponse | null;
  onUploadEvidence: (params: {
    file: File;
    sourceUri?: string;
    requirementId?: string;
  }) => Promise<boolean>;
  onVerifyEvidence: (evidenceId: string) => Promise<void>;
  onExtractEvidence: (evidenceId: string) => Promise<void>;
}

function statusPillClass(status: EvidenceItem["upload_status"]): string {
  if (status === "quarantined" || status === "failed") {
    return "pill-danger";
  }
  if (status === "processed" || status === "verified") {
    return "pill-success";
  }
  return "pill-warning";
}

export function EvidenceTab({
  evidence,
  requirements,
  canUploadEvidence,
  canVerifyIntegrity,
  canExtractClaims,
  busy,
  lastVerifyResult,
  lastExtractResult,
  onUploadEvidence,
  onVerifyEvidence,
  onExtractEvidence,
}: EvidenceTabProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceUri, setSourceUri] = useState("");
  const [requirementId, setRequirementId] = useState("");

  async function handleUpload(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedFile) {
      return;
    }
    const ok = await onUploadEvidence({
      file: selectedFile,
      sourceUri: sourceUri.trim() || undefined,
      requirementId: requirementId || undefined,
    });
    if (ok) {
      setSelectedFile(null);
      setSourceUri("");
      setRequirementId("");
      event.currentTarget.reset();
    }
  }

  return (
    <div className="stack">
      {canUploadEvidence ? (
        <section className="card">
          <h3 className="card-title">Upload Immutable Evidence</h3>
          <form onSubmit={(e) => void handleUpload(e)}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="ev-file">Evidence File (PDF, PNG/JPG/WEBP, TXT/JSON, WAV/MP3/OGG/M4A)</label>
                <input
                  id="ev-file"
                  className="input"
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="ev-req">Link to Requirement (optional)</label>
                <select
                  id="ev-req"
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
              <div className="field">
                <label htmlFor="ev-source">Source URI / Reference (optional)</label>
                <input
                  id="ev-source"
                  className="input"
                  value={sourceUri}
                  onChange={(e) => setSourceUri(e.target.value)}
                  placeholder="field-device://sensor-04"
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !selectedFile}
            >
              Upload &amp; Compute SHA-256
            </button>
          </form>
        </section>
      ) : null}

      {lastVerifyResult ? (
        <div
          className={`alert ${lastVerifyResult.integrity_valid ? "alert-info" : "alert-error"}`}
          role="status"
        >
          <strong>Integrity Verification:</strong> {lastVerifyResult.message}{" "}
          <span className="mono">({lastVerifyResult.upload_status})</span>
        </div>
      ) : null}

      {lastExtractResult ? (
        <div className="alert alert-info" role="status">
          <strong>Extraction Complete:</strong> {lastExtractResult.claims_created} claim(s) extracted via{" "}
          <span className="mono">{lastExtractResult.extractor_name}</span> ({lastExtractResult.extractor_mode}).
        </div>
      ) : null}

      <section className="card">
        <h3 className="card-title">Evidence Registry &amp; SHA-256 Provenance ({evidence.length})</h3>
        {evidence.length === 0 ? (
          <p className="muted">No evidence uploaded for this case yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Modality / Size</th>
                  <th>SHA-256 Provenance</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {evidence.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.original_filename}</strong>
                      {item.source_uri ? <div className="muted">{item.source_uri}</div> : null}
                    </td>
                    <td>
                      <div>{item.modality}</div>
                      <div className="muted">{item.file_size_bytes} bytes</div>
                    </td>
                    <td className="mono" title={item.sha256_hash}>
                      {item.sha256_hash.slice(0, 16)}…
                    </td>
                    <td>
                      <span className={`pill ${statusPillClass(item.upload_status)}`}>
                        {item.upload_status}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        {canVerifyIntegrity ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void onVerifyEvidence(item.id)}
                          >
                            Verify Integrity
                          </button>
                        ) : null}
                        {canExtractClaims ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={
                              busy ||
                              item.upload_status === "processed" ||
                              item.upload_status === "quarantined" ||
                              item.upload_status === "failed"
                            }
                            onClick={() => void onExtractEvidence(item.id)}
                          >
                            Extract Claims
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
