import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { getInitials, useUserAvatars } from "../utils/avatarStore";
import { ProofpathLogo } from "./ProofpathLogo";
import type { ThemeMode } from "./TopStatusBar";

interface AuthViewProps {
  busy?: boolean;
  error?: string | null;
  notice?: string | null;
  theme?: ThemeMode;
  defaultMode?: "login" | "register";
  onToggleTheme?: () => void;
  onLogin?: (email: string, password: string) => Promise<void>;
  onRegister?: (email: string, fullName: string, password: string) => Promise<void>;
}

export interface DemoRoleOption {
  id: "investigator" | "reviewer" | "admin" | "viewer";
  title: string;
  description: string;
  email: string;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4 | 5;
  label: string;
  tone: "idle" | "too-short" | "weak" | "fair" | "good" | "strong";
}

export const DEMO_ROLE_PASSCODE = "DemoOnly!ProofPath2026";

export const DEMO_ROLES: ReadonlyArray<DemoRoleOption> = [
  {
    id: "investigator",
    title: "Investigator",
    description: "Upload evidence, extract & analyze",
    email: "investigator@proofpath.local",
  },
  {
    id: "reviewer",
    title: "Reviewer",
    description: "Resolve contradictions & approve cases",
    email: "reviewer@proofpath.local",
  },
  {
    id: "admin",
    title: "System Admin",
    description: "Users, RBAC & immutable audit logs",
    email: "admin@proofpath.local",
  },
  {
    id: "viewer",
    title: "Viewer",
    description: "Read-only case & graph inspection",
    email: "viewer@proofpath.local",
  },
];

export function capitalizeFullNameWords(value: string): string {
  return value.replace(
    /(^|\s)(\S)/g,
    (_, prefix: string, ch: string) => prefix + ch.toUpperCase(),
  );
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      score: 0,
      label: "Use 12+ characters with mixed case, number & symbol",
      tone: "idle",
    };
  }

  const hasLen8 = password.length >= 8;
  const hasLen12 = password.length >= 12;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  if (!hasLen8) {
    return { score: 1, label: "Too short", tone: "too-short" };
  }

  const variety =
    Number(hasUpper) + Number(hasLower) + Number(hasDigit) + Number(hasSymbol);

  if (variety <= 1 || (!hasLen12 && variety <= 2)) {
    return { score: 2, label: "Weak password", tone: "weak" };
  }
  if (!hasLen12 || variety === 2) {
    return { score: 3, label: "Fair password", tone: "fair" };
  }
  if (variety === 3) {
    return { score: 4, label: "Good password", tone: "good" };
  }
  return { score: 5, label: "Strong password", tone: "strong" };
}

const REMEMBERED_EMAIL_KEY = "proofpath.remembered_email";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readRememberedEmail(): string {
  try {
    if (typeof localStorage === "undefined") {
      return "";
    }
    return localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeRememberedEmail(email: string | null): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    if (email) {
      localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function AuthView({
  busy = false,
  error = null,
  notice = null,
  theme,
  defaultMode = "login",
  onToggleTheme,
  onLogin,
  onRegister,
}: AuthViewProps) {
  const initialRemembered = readRememberedEmail();
  const { getProfile, saveProfilePhoto } = useUserAvatars();

  const [internalTheme, setInternalTheme] = useState<ThemeMode>("dark");
  const activeTheme: ThemeMode = theme ?? internalTheme;

  const [mode, setMode] = useState<"login" | "register">(defaultMode);
  const [email, setEmail] = useState(initialRemembered);
  const [lookupEmail, setLookupEmail] = useState(initialRemembered);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(Boolean(initialRemembered));
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      setLookupEmail(email);
      return;
    }
    const timer = window.setTimeout(() => {
      setLookupEmail(email);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [email]);

  function handleThemeToggle(): void {
    if (onToggleTheme) {
      onToggleTheme();
    } else {
      setInternalTheme((prev) => (prev === "dark" ? "light" : "dark"));
    }
  }

  async function handleLoginAvatarUpload(
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    const targetEmail = email.trim();
    if (!targetEmail || !EMAIL_PATTERN.test(targetEmail)) {
      setLocalError("Enter a valid work email first to attach a local photo.");
      return;
    }
    const combinedName = `${firstName.trim()} ${lastName.trim()}`.trim();
    setLocalError(null);
    setLocalNotice(null);
    try {
      await saveProfilePhoto({
        email: targetEmail,
        name: combinedName || targetEmail,
        role: "User",
        file,
      });
      setLookupEmail(targetEmail);
      setLocalNotice(`Saved local profile photo for ${targetEmail}.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Could not save profile photo.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setLocalError(null);
    setLocalNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
      setLocalError("Please enter a valid work email address.");
      return;
    }

    if (!password) {
      setLocalError("Password is required.");
      return;
    }

    if (mode === "register") {
      const cleanFirst = firstName.trim();
      const cleanLast = lastName.trim();
      if (!cleanFirst || !cleanLast) {
        setLocalError("First name and last name are required for registration.");
        return;
      }
      if (password.length < 12) {
        setLocalError("Password must be at least 12 characters.");
        return;
      }
      const combinedFullName = `${cleanFirst} ${cleanLast}`;
      if (onRegister) {
        await onRegister(trimmedEmail, combinedFullName, password);
      } else {
        setLocalNotice("Registration validated locally (offline demo mode).");
      }
      return;
    }

    writeRememberedEmail(rememberMe ? trimmedEmail : null);
    if (onLogin) {
      await onLogin(trimmedEmail, password);
    } else {
      setLocalNotice(`Signed in locally as ${trimmedEmail}.`);
    }
  }

  function handleForgotPassword(): void {
    setLocalError(null);
    setLocalNotice(
      "Offline local mode: reset credentials via your PROOFPATH administrator or use a seeded *.local demo role.",
    );
  }

  function handleSelectDemoRole(role: DemoRoleOption): void {
    setMode("login");
    setEmail(role.email);
    setLookupEmail(role.email);
    setPassword(DEMO_ROLE_PASSCODE);
    setLocalError(null);
    setLocalNotice(null);
  }

  const activeError = localError ?? error;
  const activeNotice = localNotice ?? notice;
  const matchedProfile = getProfile(lookupEmail || email);
  const matchedAvatarUrl = matchedProfile?.avatarDataUrl ?? null;
  const showDemoRoles = import.meta.env.VITE_ENABLE_DEMO_ROLES !== "false";
  const activeDemoRoleId =
    DEMO_ROLES.find(
      (role) =>
        role.email === email.trim().toLowerCase() && password === DEMO_ROLE_PASSCODE,
    )?.id ?? null;
  const passwordStrength = evaluatePasswordStrength(password);
  const displayInitials = getInitials(
    matchedProfile?.name ??
      (`${firstName} ${lastName}`.trim() || email || "PP"),
  );

  return (
    <section
      className="auth-split-shell"
      data-theme={activeTheme}
      aria-label="Authentication"
    >
      <div className="auth-left-pane">
        <div className="auth-form-container">
          <header className="auth-left-header">
            <ProofpathLogo size={32} showWordmark />

            <button
              type="button"
              className="auth-theme-toggle"
              aria-label={
                activeTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              title={
                activeTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              onClick={handleThemeToggle}
            >
              {activeTheme === "dark" ? (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="4" />
                  <path
                    d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
                </svg>
              )}
            </button>
          </header>

          <div className="auth-badge-row">
            <span className="auth-pill-badge">Evidence-First • Zero-Cost</span>

            <div className="auth-avatar-quick">
              <div className="auth-avatar-mini">
                {matchedAvatarUrl ? (
                  <img
                    src={matchedAvatarUrl}
                    alt="Saved account avatar"
                    className="glass-avatar-img"
                  />
                ) : (
                  <span>{displayInitials}</span>
                )}
              </div>
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="glass-avatar-file-input"
                aria-label="Choose avatar photo for login"
                onChange={(e) => void handleLoginAvatarUpload(e)}
              />
              <button
                type="button"
                className="auth-avatar-upload-btn"
                aria-label="Set profile photo"
                title="Attach local profile photo for this email"
                onClick={() => avatarFileInputRef.current?.click()}
              >
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
              </button>
            </div>
          </div>

          <h1 className="auth-headline">
            {mode === "register" ? "Create your account" : "Sign in to PROOFPATH"}
          </h1>

          {activeError ? (
            <div className="auth-feedback auth-feedback-error" role="alert">
              {activeError}
            </div>
          ) : null}

          {activeNotice ? (
            <div className="auth-feedback auth-feedback-info" role="status">
              {activeNotice}
            </div>
          ) : null}

          <form
            className="auth-form"
            noValidate
            onSubmit={(e) => void handleSubmit(e)}
          >
            {mode === "register" ? (
              <div className="auth-name-row">
                <div className="auth-field">
                  <label htmlFor="auth-firstname" className="auth-label">
                    First name
                  </label>
                  <input
                    id="auth-firstname"
                    className="auth-input"
                    type="text"
                    autoComplete="given-name"
                    autoCapitalize="words"
                    placeholder="First name"
                    value={firstName}
                    onChange={(e) =>
                      setFirstName(capitalizeFullNameWords(e.target.value))
                    }
                    required
                  />
                </div>

                <div className="auth-field">
                  <label htmlFor="auth-lastname" className="auth-label">
                    Last name
                  </label>
                  <input
                    id="auth-lastname"
                    className="auth-input"
                    type="text"
                    autoComplete="family-name"
                    autoCapitalize="words"
                    placeholder="Last name"
                    value={lastName}
                    onChange={(e) =>
                      setLastName(capitalizeFullNameWords(e.target.value))
                    }
                    required
                  />
                </div>
              </div>
            ) : null}

            <div className="auth-field">
              <label htmlFor="auth-email" className="auth-label">
                Work email
              </label>
              <input
                id="auth-email"
                className="auth-input"
                type="email"
                autoComplete="email"
                placeholder="Work email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="auth-field">
              <label htmlFor="auth-password" className="auth-label">
                Password
              </label>
              <div className="auth-password-wrap">
                <input
                  id="auth-password"
                  className="auth-input auth-password-input"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  placeholder={
                    mode === "register" ? "Password (min 12 chars)" : "Password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? (
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 3l18 18" strokeLinecap="round" />
                      <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" strokeLinecap="round" />
                      <path d="M9.9 5.1A10.7 10.7 0 0 1 12 5c5.5 0 9.5 4.2 10.5 7-.4 1.1-1.2 2.4-2.3 3.6m-3.1 2.2A10.6 10.6 0 0 1 12 19c-5.5 0-9.5-4.2-10.5-7a11.7 11.7 0 0 1 3.7-4.8" strokeLinecap="round" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12Z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>

              {mode === "register" ? (
                <div
                  className="pw-meter"
                  data-strength-score={passwordStrength.score}
                  data-strength-tone={passwordStrength.tone}
                >
                  <div className="pw-meter-bars" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((segmentIndex) => (
                      <span
                        key={segmentIndex}
                        className={`pw-meter-seg ${
                          passwordStrength.score >= segmentIndex
                            ? `filled tone-${passwordStrength.tone}`
                            : ""
                        }`.trim()}
                      />
                    ))}
                  </div>
                  <span
                    className={`pw-meter-label tone-${passwordStrength.tone}`}
                    role="status"
                    aria-live="polite"
                  >
                    {passwordStrength.label}
                  </span>
                </div>
              ) : null}
            </div>

            {mode === "login" ? (
              <div className="auth-options-row">
                <label className="auth-remember-label">
                  <input
                    type="checkbox"
                    className="auth-checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>

                <button
                  type="button"
                  className="auth-text-link"
                  onClick={handleForgotPassword}
                >
                  Forgot password?
                </button>
              </div>
            ) : null}

            <button
              type="submit"
              className="auth-submit-btn"
              disabled={busy}
            >
              {busy
                ? mode === "login"
                  ? "Signing in..."
                  : "Creating account..."
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>

          {showDemoRoles ? (
            <div className="auth-demo-section" aria-label="Quick Demo Role Picker">
              <div className="auth-divider">
                <span>or quick demo access</span>
              </div>

              <div className="auth-demo-grid">
                {DEMO_ROLES.map((role) => {
                  const isSelected = activeDemoRoleId === role.id;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      className={`auth-demo-pill ${isSelected ? "active" : ""}`.trim()}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectDemoRole(role)}
                    >
                      <span className="auth-demo-pill-title">{role.title}</span>
                      <span className="auth-demo-pill-desc">{role.description}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="auth-switch-row">
            <span>
              {mode === "register"
                ? "Already have an account?"
                : "New to PROOFPATH?"}
            </span>
            <button
              type="button"
              className="auth-switch-btn"
              onClick={() => {
                setMode((prev) => (prev === "login" ? "register" : "login"));
                setLocalError(null);
                setLocalNotice(null);
              }}
            >
              {mode === "register" ? "Log in" : "Create an account"}
            </button>
          </div>

          <footer className="auth-left-footer">
            &copy; 2026 PROOFPATH &middot; Local-First &middot; Zero-Cost Policy
          </footer>
        </div>
      </div>

      <aside className="auth-right-pane" aria-label="PROOFPATH verification overview">
        <div className="auth-showcase-card">
          <div className="auth-showcase-grid-bg" aria-hidden="true" />
          <svg
            className="auth-showcase-wave"
            viewBox="0 0 800 320"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="pp-wave-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(56, 189, 248, 0.04)" />
                <stop offset="45%" stopColor="rgba(96, 165, 250, 0.36)" />
                <stop offset="100%" stopColor="rgba(56, 189, 248, 0.14)" />
              </linearGradient>
            </defs>
            <path
              d="M0 240 C 180 140, 380 280, 560 150 C 660 80, 740 120, 800 70 L 800 320 L 0 320 Z"
              fill="url(#pp-wave-grad)"
            />
            <path
              d="M0 240 C 180 140, 380 280, 560 150 C 660 80, 740 120, 800 70"
              fill="none"
              stroke="rgba(125, 211, 252, 0.5)"
              strokeWidth="2"
            />
          </svg>
          <span className="auth-showcase-star star-a" aria-hidden="true">+</span>
          <span className="auth-showcase-star star-b" aria-hidden="true">+</span>
          <span className="auth-showcase-star star-c" aria-hidden="true">+</span>

          <div className="auth-showcase-top">
            <span className="auth-showcase-pill">
              SHA-256 Verified &middot; Human-in-the-Loop Governance
            </span>
          </div>

          <div className="auth-showcase-center">
            <blockquote className="auth-showcase-quote">
              &ldquo;Every claim backed by proof &mdash; and verified before action.&rdquo;
            </blockquote>

            <div className="auth-showcase-attribution">
              <span className="auth-showcase-monogram" aria-hidden="true">PP</span>
              <span>PROOFPATH Verification Engine</span>
            </div>
          </div>

          <div className="auth-showcase-metrics">
            <div className="auth-metric-card">
              <div className="auth-metric-label">Evidence Coverage</div>
              <div className="auth-metric-value">75%</div>
              <div className="auth-metric-trend">&uarr; SHA-256 verified chain</div>
            </div>

            <div className="auth-metric-card">
              <div className="auth-metric-label">Verification Guardrails</div>
              <div className="auth-guardrail-list">
                <div className="auth-guardrail-row">
                  <div className="auth-guardrail-head">
                    <span>Tamper Detection</span>
                    <span>100%</span>
                  </div>
                  <div className="auth-guardrail-track">
                    <div className="auth-guardrail-fill" style={{ width: "100%" }} />
                  </div>
                </div>
                <div className="auth-guardrail-row">
                  <div className="auth-guardrail-head">
                    <span>RBAC Separation</span>
                    <span>100%</span>
                  </div>
                  <div className="auth-guardrail-track">
                    <div className="auth-guardrail-fill" style={{ width: "100%" }} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </section>
  );
}
