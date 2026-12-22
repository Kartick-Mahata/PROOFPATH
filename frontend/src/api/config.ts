export const DEFAULT_LOCAL_API_URL = "http://127.0.0.1:8000";

export function getApiBaseUrl(override?: string): string {
  const env =
    typeof import.meta !== "undefined" && import.meta.env
      ? (import.meta.env as Record<string, string | undefined>)
      : undefined;
  const raw =
    override ??
    env?.VITE_API_URL ??
    env?.VITE_API_BASE_URL ??
    DEFAULT_LOCAL_API_URL;
  const trimmed = raw.trim();
  return (trimmed || DEFAULT_LOCAL_API_URL).replace(/\/+$/, "");
}

export function getApiDocsUrl(override?: string): string {
  return `${getApiBaseUrl(override)}/docs`;
}
