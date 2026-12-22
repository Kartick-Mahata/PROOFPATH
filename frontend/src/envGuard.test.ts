import { describe, expect, it } from "vitest";

describe("frontend environment safety", () => {
  it("does not expose server secrets via VITE_ env", () => {
    const keys = Object.keys(import.meta.env);
    expect(keys).not.toContain("GEMINI_API_KEY");
    expect(keys).not.toContain("DATABASE_URL");
    expect(keys).not.toContain("JWT_SECRET_KEY");
  });
});
