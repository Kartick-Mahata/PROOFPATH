import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AuthView,
  capitalizeFullNameWords,
  DEMO_ROLE_PASSCODE,
  DEMO_ROLES,
  evaluatePasswordStrength,
} from "../components/AuthView";
import {
  DEFAULT_FLAME_OPTIONS,
  FlameWrap,
  supportsExperimentalHtmlInCanvas,
} from "../components/FlameWrap";
import { ProofpathLogo } from "../components/ProofpathLogo";

describe("FlameWrap shader defaults and environment guards", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("matches exact FlameWrap shader configuration defaults", () => {
    expect(DEFAULT_FLAME_OPTIONS).toEqual({
      color: [0.42, 0.54, 0.96],
      intensity: 0.6,
      height: 170,
      spread: 10,
      radius: 40,
      speed: 0.28,
      scale: 0.75,
      turbulence: 0.5,
      turbulenceScale: 0.5,
      turbulenceReach: 25,
      sparks: 1.5,
      sparkSize: 0.35,
      sparkDensity: 1.0,
      sparkSpeed: 1.0,
      rim: 2.2,
      melt: 4.0,
      distortion: 8,
      smoke: 1.2,
      ember: 1.8,
      scorch: 0.0,
    });
  });

  it("excludes Android and falls back cleanly when html-in-canvas is absent", () => {
    expect(supportsExperimentalHtmlInCanvas()).toBe(false);

    vi.stubGlobal("window", {
      HTMLCanvasElement: { prototype: { requestPaint: vi.fn() } },
      WebGL2RenderingContext: { prototype: { texElementImage2D: vi.fn() } },
    });
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
    });
    expect(supportsExperimentalHtmlInCanvas()).toBe(false);

    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
    });
    expect(supportsExperimentalHtmlInCanvas()).toBe(true);
  });

  it("wraps children inside FlameWrap cleanly", () => {
    const html = renderToStaticMarkup(
      <FlameWrap>
        <div className="inner-card">Login Card Content</div>
      </FlameWrap>,
    );
    expect(html).toContain('class="flame-wrap"');
    expect(html).toContain("Login Card Content");
  });
});

describe("50/50 Split-Screen AuthView UI (Dark & Light Themes)", () => {
  it("renders both dark and light themes with synced Sun/Moon toggle and showcase panel", () => {
    const darkHtml = renderToStaticMarkup(
      <AuthView
        busy={false}
        error={null}
        notice={null}
        theme="dark"
        onToggleTheme={vi.fn()}
        onLogin={vi.fn(async () => undefined)}
        onRegister={vi.fn(async () => undefined)}
      />,
    );

    expect(darkHtml).toContain('class="auth-split-shell"');
    expect(darkHtml).toContain('data-theme="dark"');
    expect(darkHtml).toContain('role="switch"');
    expect(darkHtml).toContain('aria-checked="true"');
    expect(darkHtml).toContain('aria-label="Toggle dark mode"');
    expect(darkHtml).toContain("Evidence-First • Zero-Cost");
    expect(darkHtml).toContain("Sign in to PROOFPATH");
    expect(darkHtml).toContain('placeholder="Work email"');
    expect(darkHtml).toContain('placeholder="Password"');
    expect(darkHtml).toContain('aria-label="Show password"');
    expect(darkHtml).toContain("Remember me");
    expect(darkHtml).toContain("Forgot password?");
    expect(darkHtml).toContain(">Sign in<");
    expect(darkHtml).toContain("SHA-256 Verified");
    expect(darkHtml).toContain("Evidence Coverage");
    expect(darkHtml).toContain("75%");
    expect(darkHtml).toContain("Tamper Detection");
    expect(darkHtml).toContain("RBAC Separation");
    expect(darkHtml).not.toContain("Continue with Google");

    const lightHtml = renderToStaticMarkup(
      <AuthView
        busy={false}
        error={null}
        notice={null}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );
    expect(lightHtml).toContain('data-theme="light"');
    expect(lightHtml).toContain('role="switch"');
    expect(lightHtml).toContain('aria-checked="false"');
    expect(lightHtml).toContain('aria-label="Toggle dark mode"');
  });

  it("renders Register mode with First name, Last name autoCapitalize, and 5-segment Password Strength Meter", () => {
    const registerHtml = renderToStaticMarkup(
      <AuthView
        busy={false}
        theme="light"
        defaultMode="register"
        onRegister={vi.fn(async () => undefined)}
      />,
    );

    expect(registerHtml).toContain("Create your account");
    expect(registerHtml).toContain('id="auth-firstname"');
    expect(registerHtml).toContain('id="auth-lastname"');
    expect(registerHtml).toContain('autoCapitalize="words"');
    expect(registerHtml).toContain('class="pw-meter"');
    expect((registerHtml.match(/class="pw-meter-seg/g) ?? [])).toHaveLength(5);
    expect(registerHtml).toContain(">Create account<");
    expect(registerHtml).toContain("Already have an account?");
    expect(registerHtml).toContain(">Log in<");
  });

  it("evaluates all 5 Password Strength Meter tiers accurately", () => {
    expect(evaluatePasswordStrength("")).toMatchObject({ score: 0, tone: "idle" });
    expect(evaluatePasswordStrength("abc")).toEqual({
      score: 1,
      label: "Too short",
      tone: "too-short",
    });
    expect(evaluatePasswordStrength("abcdefgh")).toEqual({
      score: 2,
      label: "Weak password",
      tone: "weak",
    });
    expect(evaluatePasswordStrength("Abcdefg1")).toEqual({
      score: 3,
      label: "Fair password",
      tone: "fair",
    });
    expect(evaluatePasswordStrength("Abcdefghijkl1")).toEqual({
      score: 4,
      label: "Good password",
      tone: "good",
    });
    expect(evaluatePasswordStrength("DemoOnly!ProofPath2026")).toEqual({
      score: 5,
      label: "Strong password",
      tone: "strong",
    });
  });

  it("displays client-safe feedback banners when error or notice is provided", () => {
    const html = renderToStaticMarkup(
      <AuthView busy={false} error="Invalid credentials" notice={null} />,
    );
    expect(html).toContain("Invalid credentials");
    expect(html).toContain('role="alert"');
  });

  it("renders unified ProofpathLogo shield+3-node SVG with optional wordmark and subtitle", () => {
    const html = renderToStaticMarkup(
      <ProofpathLogo size={42} showWordmark showSubtitle />,
    );

    expect(html).toContain('class="proofpath-logo"');
    expect(html).toContain('width="42"');
    expect(html).toContain("#38bdf8");
    expect(html).toContain("#2563eb");
    expect(html).toContain("<circle");
    expect(html).toContain("PROOFPATH");
    expect(html).toContain("EVIDENCE-FIRST AI COPILOT");
  });

  it("renders all 4 Quick Demo Role buttons on AuthView", () => {
    const html = renderToStaticMarkup(
      <AuthView
        busy={false}
        error={null}
        notice={null}
        onLogin={vi.fn(async () => undefined)}
        onRegister={vi.fn(async () => undefined)}
      />,
    );

    expect(html).toContain("or quick demo access");
    expect(DEMO_ROLES).toHaveLength(4);
    expect(DEMO_ROLE_PASSCODE).toBe("DemoOnly!ProofPath2026");

    for (const role of DEMO_ROLES) {
      expect(html).toContain(role.title);
      expect(html).toContain(role.description.replace(/&/g, "&amp;"));
    }
  });

  it("capitalizes Full Name / First & Last Name words cleanly while preserving spaces", () => {
    expect(capitalizeFullNameWords("rahul das")).toBe("Rahul Das");
    expect(capitalizeFullNameWords("  alice   b. carter ")).toBe("  Alice   B. Carter ");
    expect(capitalizeFullNameWords("dr. priya sharma")).toBe("Dr. Priya Sharma");
    expect(capitalizeFullNameWords("")).toBe("");
  });
});
