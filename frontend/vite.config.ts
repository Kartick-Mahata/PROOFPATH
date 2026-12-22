import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const FORBIDDEN_FRONTEND_KEYS = [
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "DATABASE_URL",
  "NEON_DATABASE_URL",
  "JWT_SECRET",
  "JWT_SECRET_KEY",
  "SECRET_KEY",
  "POSTGRES_PASSWORD",
];

const FORBIDDEN_VITE_PATTERN =
  /SECRET|PRIVATE|PASSWORD|TOKEN|DATABASE|API_KEY|GEMINI/i;

function assertNoServerSecretsInFrontendEnv(env: Record<string, string>): void {
  for (const key of Object.keys(env)) {
    if (FORBIDDEN_FRONTEND_KEYS.includes(key)) {
      throw new Error(
        `Security violation: server secret "${key}" must not be present in frontend env.`,
      );
    }
    if (key.startsWith("VITE_") && FORBIDDEN_VITE_PATTERN.test(key)) {
      throw new Error(
        `Security violation: "${key}" uses VITE_ prefix and would be exposed in client JS.`,
      );
    }
  }
}

export default defineConfig(({ mode }) => {
  // Read environment files strictly from frontend/ (never from repo root or backend/).
  const env = loadEnv(mode, ".", "");
  assertNoServerSecretsInFrontendEnv(env);

  const apiTarget =
    env.VITE_API_URL || env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

  return {
    plugins: [react()],
    envDir: ".",
    envPrefix: "VITE_",
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: "dist",
      sourcemap: false,
    },
  };
});
