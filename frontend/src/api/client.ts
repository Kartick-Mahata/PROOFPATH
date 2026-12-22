import { getApiBaseUrl } from "./config";
import type {
  CaseAnalysisResponse,
  CaseCreatePayload,
  CaseDetail,
  CaseItem,
  CaseListResponse,
  ContradictionListResponse,
  ContradictionStatus,
  DialectDecodeRequest,
  DialectDecodeResponse,
  EvidenceClaimListResponse,
  EvidenceExtractionResponse,
  EvidenceGraphResponse,
  EvidenceItem,
  EvidenceListResponse,
  EvidenceVerifyResponse,
  HealthResponse,
  HumanReviewCreatePayload,
  HumanReviewCreateResponse,
  HumanReviewListResponse,
  NextBestEvidenceListResponse,
  RequirementCreatePayload,
  RequirementItem,
  RequirementListResponse,
  TokenResponse,
  UserPublic,
} from "../types/api";

const STORAGE_KEY = "proofpath.access_token";

export function loadStoredToken(): string | null {
  try {
    if (typeof sessionStorage === "undefined") {
      return null;
    }
    return sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveStoredToken(token: string): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(STORAGE_KEY, token);
    }
  } catch {
    // Ignore storage restriction errors in restricted environments.
  }
}

export function clearStoredToken(): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction errors.
  }
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly errorCode: string;

  constructor(status: number, errorCode: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.errorCode = errorCode;
  }
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  formData?: FormData;
  auth?: boolean;
}

export interface ApiClientConfig {
  baseUrl?: string;
  getToken?: () => string | null;
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
}

function extractErrorMessage(payload: unknown, status: number): { code: string; message: string } {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const code = typeof obj.error_code === "string" ? obj.error_code : `http_${status}`;
    if (typeof obj.detail === "string" && obj.detail.trim()) {
      return { code, message: obj.detail };
    }
    if (Array.isArray(obj.detail) && obj.detail.length > 0) {
      const first = obj.detail[0] as Record<string, unknown>;
      const msg = typeof first?.msg === "string" ? first.msg : `Validation error (${status})`;
      return { code: "validation_error", message: msg };
    }
  }
  return { code: `http_${status}`, message: `Request failed with HTTP ${status}.` };
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly getToken: () => string | null;
  private readonly onUnauthorized?: () => void;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ApiClientConfig = {}) {
    this.baseUrl = getApiBaseUrl(config.baseUrl);
    this.getToken = config.getToken ?? loadStoredToken;
    this.onUnauthorized = config.onUnauthorized;
    this.fetchImpl = config.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.auth !== false) {
      const token = this.getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    let requestBody: BodyInit | undefined;
    if (options.formData) {
      requestBody = options.formData;
    } else if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      requestBody = JSON.stringify(options.body);
    }

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: requestBody,
    });

    let parsed: unknown = null;
    const rawText = await response.text();
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as unknown;
      } catch {
        parsed = { detail: rawText };
      }
    }

    if (!response.ok) {
      if (response.status === 401 && options.auth !== false) {
        clearStoredToken();
        this.onUnauthorized?.();
      }
      const { code, message } = extractErrorMessage(parsed, response.status);
      throw new ApiClientError(response.status, code, message);
    }

    return parsed as T;
  }

  getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>("/health", { auth: false });
  }

  register(payload: {
    email: string;
    full_name: string;
    password: string;
  }): Promise<UserPublic> {
    return this.request<UserPublic>("/api/v1/auth/register", {
      method: "POST",
      body: payload,
      auth: false,
    });
  }

  login(payload: { email: string; password: string }): Promise<TokenResponse> {
    return this.request<TokenResponse>("/api/v1/auth/login", {
      method: "POST",
      body: payload,
      auth: false,
    });
  }

  getMe(): Promise<UserPublic> {
    return this.request<UserPublic>("/api/v1/auth/me");
  }

  listCases(): Promise<CaseListResponse> {
    return this.request<CaseListResponse>("/api/v1/cases?limit=100");
  }

  createCase(payload: CaseCreatePayload): Promise<CaseItem> {
    return this.request<CaseItem>("/api/v1/cases", {
      method: "POST",
      body: payload,
    });
  }

  getCaseDetail(caseId: string): Promise<CaseDetail> {
    return this.request<CaseDetail>(`/api/v1/cases/${encodeURIComponent(caseId)}`);
  }

  listRequirements(caseId: string): Promise<RequirementListResponse> {
    return this.request<RequirementListResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/requirements`,
    );
  }

  createRequirement(
    caseId: string,
    payload: RequirementCreatePayload,
  ): Promise<RequirementItem> {
    return this.request<RequirementItem>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/requirements`,
      {
        method: "POST",
        body: payload,
      },
    );
  }

  listEvidence(caseId: string): Promise<EvidenceListResponse> {
    return this.request<EvidenceListResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/evidence?limit=100`,
    );
  }

  uploadEvidence(
    caseId: string,
    params: {
      file: File;
      sourceUri?: string;
      requirementId?: string;
    },
  ): Promise<EvidenceItem> {
    const formData = new FormData();
    formData.append("file", params.file);
    if (params.sourceUri && params.sourceUri.trim()) {
      formData.append("source_uri", params.sourceUri.trim());
    }
    if (params.requirementId && params.requirementId.trim()) {
      formData.append("requirement_id", params.requirementId.trim());
    }
    return this.request<EvidenceItem>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/evidence`,
      {
        method: "POST",
        formData,
      },
    );
  }

  verifyEvidence(evidenceId: string): Promise<EvidenceVerifyResponse> {
    return this.request<EvidenceVerifyResponse>(
      `/api/v1/evidence/${encodeURIComponent(evidenceId)}/verify`,
      { method: "POST" },
    );
  }

  extractEvidence(evidenceId: string): Promise<EvidenceExtractionResponse> {
    return this.request<EvidenceExtractionResponse>(
      `/api/v1/evidence/${encodeURIComponent(evidenceId)}/extract`,
      { method: "POST" },
    );
  }

  listClaims(caseId: string): Promise<EvidenceClaimListResponse> {
    return this.request<EvidenceClaimListResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/claims?limit=200`,
    );
  }

  getGraph(caseId: string): Promise<EvidenceGraphResponse> {
    return this.request<EvidenceGraphResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/graph`,
    );
  }

  analyzeCase(caseId: string): Promise<CaseAnalysisResponse> {
    return this.request<CaseAnalysisResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/analyze`,
      { method: "POST" },
    );
  }

  listContradictions(
    caseId: string,
    status?: ContradictionStatus,
  ): Promise<ContradictionListResponse> {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    return this.request<ContradictionListResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/contradictions${query}`,
    );
  }

  listRecommendations(caseId: string): Promise<NextBestEvidenceListResponse> {
    return this.request<NextBestEvidenceListResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/recommendations`,
    );
  }

  createReview(
    caseId: string,
    payload: HumanReviewCreatePayload,
  ): Promise<HumanReviewCreateResponse> {
    return this.request<HumanReviewCreateResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/reviews`,
      {
        method: "POST",
        body: payload,
      },
    );
  }

  listReviews(caseId: string): Promise<HumanReviewListResponse> {
    return this.request<HumanReviewListResponse>(
      `/api/v1/cases/${encodeURIComponent(caseId)}/reviews`,
    );
  }

  decodeDialect(payload: DialectDecodeRequest): Promise<DialectDecodeResponse> {
    return this.request<DialectDecodeResponse>("/api/v1/evidence/decode-dialect", {
      method: "POST",
      body: payload,
    });
  }
}
