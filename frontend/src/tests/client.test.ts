import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiClientError } from "../api/client";
import { DEFAULT_LOCAL_API_URL, getApiBaseUrl, getApiDocsUrl } from "../api/config";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ApiClient contracts and error handling", () => {
  it("attaches Bearer token and strips trailing slashes from baseUrl", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, { items: [], total: 0, limit: 100, offset: 0 }),
    );
    const client = new ApiClient({
      baseUrl: "http://127.0.0.1:8000///",
      getToken: () => "v1.test.token",
      fetchImpl: fetchMock,
    });

    await client.listCases();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:8000/api/v1/cases?limit=100");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer v1.test.token",
    );
  });

  it("omits manual Content-Type on multipart FormData evidence upload", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(201, {
        id: "ev-1",
        case_id: "case-1",
        uploaded_by_id: "user-1",
        original_filename: "log.txt",
        storage_key: "case-1/log.txt",
        mime_type: "text/plain",
        file_size_bytes: 12,
        sha256_hash: "a".repeat(64),
        modality: "text",
        upload_status: "stored",
        source_uri: "sensor://1",
        captured_at: null,
        provenance_metadata: {},
        is_immutable: true,
        created_at: "2026-12-21T00:00:00Z",
      }),
    );

    const client = new ApiClient({
      baseUrl: "http://127.0.0.1:8000",
      getToken: () => "tok",
      fetchImpl: fetchMock,
    });

    const file = new File(["status: OK\n"], "log.txt", { type: "text/plain" });
    await client.uploadEvidence("case-1", {
      file,
      sourceUri: "sensor://1",
      requirementId: "req-1",
    });

    const [, init] = fetchMock.mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBeUndefined();
    expect(init?.body).toBeInstanceOf(FormData);
  });

  it("surfaces structured ApiClientError for 403/409/413/415/422 responses", async () => {
    for (const [status, code, detail] of [
      [403, "forbidden", "Insufficient permissions for this operation."],
      [409, "conflict", "Cannot approve case for closure."],
      [413, "payload_too_large", "File exceeds max upload limit."],
      [415, "unsupported_media_type", "Disallowed file signature."],
      [422, "validation_error", "Rationale must not be blank."],
    ] as const) {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse(status, { detail, error_code: code }),
      );
      const client = new ApiClient({
        baseUrl: "http://127.0.0.1:8000",
        getToken: () => "tok",
        fetchImpl: fetchMock,
      });

      await expect(client.analyzeCase("case-1")).rejects.toMatchObject({
        name: "ApiClientError",
        status,
        errorCode: code,
        message: detail,
      });
    }
  });

  it("invokes onUnauthorized and raises ApiClientError on 401", async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(401, {
        detail: "Token expired.",
        error_code: "authentication_failed",
      }),
    );

    const client = new ApiClient({
      baseUrl: "http://127.0.0.1:8000",
      getToken: () => "expired",
      onUnauthorized,
      fetchImpl: fetchMock,
    });

    let caught: unknown;
    try {
      await client.getMe();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiClientError);
    expect((caught as ApiClientError).status).toBe(401);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("centralizes API base URL resolution with local fallback and trailing-slash trimming", () => {
    expect(getApiBaseUrl()).toBe(DEFAULT_LOCAL_API_URL);
    expect(getApiBaseUrl("https://proofpath-api.onrender.com///")).toBe(
      "https://proofpath-api.onrender.com",
    );
    expect(getApiDocsUrl("https://proofpath-api.onrender.com/")).toBe(
      "https://proofpath-api.onrender.com/docs",
    );
  });

  it("calls POST /api/v1/evidence/decode-dialect with bearer token and payload", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, {
        language_profile: "bn-rarh",
        detected_dialect: "Purulia / Bankura Rarh Bengali (bn-rarh)",
        original_text: "হামার ট্রান্সফরমার গরম হইছে",
        normalized_standard_text: "আমার ট্রান্সফরমার অতিরিক্ত তাপমাত্রা",
        english_summary: "[WARNING] Excessive temperature reported.",
        matched_dialect_terms: [{ source_term: "হামার", standard_term: "আমার" }],
        signals: {
          detected_temperature_celsius: null,
          oil_leak_detected: false,
          smoke_detected: false,
          work_completed: false,
          urgency: "warning",
        },
        decoder_mode: "deterministic_local",
      }),
    );

    const client = new ApiClient({
      baseUrl: "http://127.0.0.1:8000",
      getToken: () => "tok",
      fetchImpl: fetchMock,
    });

    const result = await client.decodeDialect({
      text: "হামার ট্রান্সফরমার গরম হইছে",
      language_profile: "bn-rarh",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:8000/api/v1/evidence/decode-dialect");
    expect(init?.method).toBe("POST");
    expect(result.decoder_mode).toBe("deterministic_local");
    expect(result.signals.urgency).toBe("warning");
  });
});
