export type UserRole = "admin" | "investigator" | "reviewer" | "viewer";

export type CaseStatus =
  | "open"
  | "in_review"
  | "needs_evidence"
  | "closed"
  | "archived";

export type EvidenceModality =
  | "document"
  | "image"
  | "audio"
  | "text"
  | "other";

export type UploadStatus =
  | "pending"
  | "stored"
  | "verified"
  | "processing"
  | "processed"
  | "failed"
  | "quarantined";

export type RequirementPriority = "low" | "medium" | "high" | "critical";

export type RequirementStatus =
  | "missing"
  | "partial"
  | "satisfied"
  | "conflicted"
  | "waived";

export type ClaimType =
  | "measurement"
  | "timestamp"
  | "status"
  | "entity"
  | "statement"
  | "observation";

export type ContradictionType =
  | "numeric_mismatch"
  | "timestamp_mismatch"
  | "status_conflict"
  | "categorical_conflict";

export type ContradictionSeverity = "low" | "medium" | "high" | "critical";

export type ContradictionStatus =
  | "open"
  | "resolved"
  | "dismissed"
  | "requires_corroboration";

export type ReviewDecision =
  | "approve_case"
  | "request_more_evidence"
  | "resolve_contradiction"
  | "dismiss_contradiction"
  | "mark_requires_corroboration"
  | "escalate_case";

export interface HealthResponse {
  status: string;
  app: string;
  ai_mode: string;
  ocr_mode: string;
  asr_mode: string;
  allow_external_ai_upload: boolean;
}

export interface UserPublic {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in_seconds: number;
  user: UserPublic;
}

export interface CaseItem {
  id: string;
  case_code: string;
  title: string;
  description: string | null;
  status: CaseStatus;
  created_by_id: string;
  created_at: string;
  updated_at: string;
}

export interface CaseDetail extends CaseItem {
  requirement_count: number;
  evidence_count: number;
}

export interface CaseListResponse {
  items: CaseItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface CaseCreatePayload {
  case_code: string;
  title: string;
  description?: string | null;
}

export interface RequirementItem {
  id: string;
  case_id: string;
  requirement_code: string;
  title: string;
  description: string | null;
  expected_modality: EvidenceModality | null;
  priority: RequirementPriority;
  status: RequirementStatus;
  satisfied_by_evidence_id: string | null;
  rationale: string | null;
  created_by_id: string;
  created_at: string;
  updated_at: string;
}

export interface RequirementListResponse {
  items: RequirementItem[];
  total: number;
}

export interface RequirementCreatePayload {
  requirement_code: string;
  title: string;
  description?: string | null;
  expected_modality?: EvidenceModality | null;
  priority: RequirementPriority;
}

export interface EvidenceItem {
  id: string;
  case_id: string;
  uploaded_by_id: string;
  original_filename: string;
  storage_key: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_hash: string;
  modality: EvidenceModality;
  upload_status: UploadStatus;
  source_uri: string | null;
  captured_at: string | null;
  provenance_metadata: Record<string, unknown>;
  is_immutable: boolean;
  created_at: string;
}

export interface EvidenceListResponse {
  items: EvidenceItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface EvidenceVerifyResponse {
  evidence_id: string;
  case_id: string;
  expected_sha256: string;
  actual_sha256: string | null;
  integrity_valid: boolean;
  upload_status: UploadStatus;
  verified_at: string;
  message: string;
}

export interface EvidenceClaim {
  id: string;
  case_id: string;
  evidence_id: string;
  claim_type: ClaimType;
  subject: string;
  predicate: string;
  value: string;
  unit: string | null;
  confidence: number;
  source_excerpt: string;
  source_location: Record<string, unknown>;
  extractor_name: string;
  extractor_mode: string;
  created_by_id: string | null;
  created_at: string;
}

export interface EvidenceClaimListResponse {
  items: EvidenceClaim[];
  total: number;
  limit: number;
  offset: number;
}

export interface EvidenceExtractionResponse {
  evidence_id: string;
  case_id: string;
  upload_status: UploadStatus;
  extractor_name: string;
  extractor_mode: string;
  claims_created: number;
  claims: EvidenceClaim[];
  warnings: string[];
}

export type GraphNodeType = "case" | "requirement" | "evidence" | "claim";

export type GraphEdgeRelation =
  | "HAS_REQUIREMENT"
  | "HAS_EVIDENCE"
  | "SATISFIES"
  | "EXTRACTED_CLAIM"
  | "CONTRADICTS";

export interface GraphNode {
  id: string;
  node_type: GraphNodeType;
  label: string;
  attributes: Record<string, unknown>;
}

export interface GraphEdge {
  source: string;
  target: string;
  relation: GraphEdgeRelation;
  attributes: Record<string, unknown>;
}

export interface GraphMetrics {
  total_nodes: number;
  total_edges: number;
  requirement_count: number;
  satisfied_or_partial_requirements: number;
  missing_requirements: number;
  requirement_coverage_ratio: number;
  evidence_count: number;
  processed_evidence_count: number;
  unlinked_evidence_count: number;
  quarantined_or_failed_evidence_ids: string[];
  unverified_evidence_ids: string[];
  claim_count: number;
  mock_claim_count: number;
  total_contradiction_count: number;
  open_contradiction_count: number;
}

export interface EvidenceGraphResponse {
  case_id: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  metrics: GraphMetrics;
}

export interface ContradictionClaimSummary {
  claim_id: string;
  evidence_id: string;
  original_filename: string;
  subject: string;
  predicate: string;
  value: string;
  unit: string | null;
  confidence: number;
  source_excerpt: string;
}

export interface ContradictionItem {
  id: string;
  case_id: string;
  claim_a_id: string;
  claim_b_id: string;
  contradiction_type: ContradictionType;
  severity: ContradictionSeverity;
  status: ContradictionStatus;
  explanation: string;
  details: Record<string, unknown>;
  detector_name: string;
  created_at: string;
  updated_at: string;
  claim_a: ContradictionClaimSummary | null;
  claim_b: ContradictionClaimSummary | null;
}

export interface ContradictionListResponse {
  case_id: string;
  total: number;
  open_count: number;
  items: ContradictionItem[];
}

export type RecommendationCategory =
  | "quarantined_or_failed_evidence"
  | "open_contradiction"
  | "missing_requirement"
  | "unverified_or_unprocessed_evidence"
  | "low_confidence_or_mock_claim";

export type PriorityLabel = "critical" | "high" | "medium" | "low";

export interface NextBestEvidenceItem {
  priority_score: number;
  priority_label: PriorityLabel;
  category: RecommendationCategory;
  title: string;
  recommended_action: string;
  expected_modality: EvidenceModality | null;
  rationale: string;
  linked_ids: Record<string, string>;
}

export interface NextBestEvidenceListResponse {
  case_id: string;
  total: number;
  items: NextBestEvidenceItem[];
}

export interface CaseAnalysisResponse {
  case_id: string;
  newly_detected_contradictions: number;
  total_contradictions: number;
  open_contradictions: number;
  contradictions: ContradictionItem[];
  recommendations: NextBestEvidenceItem[];
  graph_metrics: GraphMetrics;
}

export interface HumanReviewCreatePayload {
  decision: ReviewDecision;
  rationale: string;
  contradiction_id?: string | null;
  requirement_id?: string | null;
}

export interface HumanReviewItem {
  id: string;
  case_id: string;
  contradiction_id: string | null;
  requirement_id: string | null;
  reviewer_id: string;
  decision: ReviewDecision;
  rationale: string;
  created_at: string;
}

export interface HumanReviewCreateResponse {
  review: HumanReviewItem;
  case_status: CaseStatus;
  contradiction_status: ContradictionStatus | null;
}

export interface HumanReviewListResponse {
  case_id: string;
  total: number;
  items: HumanReviewItem[];
}

export type LanguageProfile = "bn-rarh" | "bn-IN" | "hi-IN" | "en-IN";

export interface DialectDecodeRequest {
  text: string;
  language_profile: LanguageProfile;
}

export interface DialectTermMatch {
  source_term: string;
  standard_term: string;
}

export interface DialectInspectionSignals {
  detected_temperature_celsius: number | null;
  oil_leak_detected: boolean;
  smoke_detected: boolean;
  work_completed: boolean;
  urgency: "critical" | "warning" | "normal";
}

export interface DialectDecodeResponse {
  language_profile: LanguageProfile;
  detected_dialect: string;
  original_text: string;
  normalized_standard_text: string;
  english_summary: string;
  matched_dialect_terms: DialectTermMatch[];
  signals: DialectInspectionSignals;
  decoder_mode: "deterministic_local";
}
