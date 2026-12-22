import type { HealthResponse, UserPublic } from "../types/api";
import { getInitials, useUserAvatars } from "../utils/avatarStore";

export type ThemeMode = "dark" | "light";

interface TopStatusBarProps {
  appName: string;
  health: HealthResponse | null;
  healthError: string | null;
  user: UserPublic | null;
  floating?: boolean;
  theme?: ThemeMode;
  activeTabLabel?: string;
  searchQuery?: string;
  onToggleTheme?: () => void;
  onSearchChange?: (value: string) => void;
  onOpenMobileMenu?: () => void;
  onOpenProfile?: () => void;
  onLogout: () => void;
}

export function TopStatusBar({
  appName,
  health,
  healthError,
  user,
  floating = false,
  theme = "dark",
  activeTabLabel = "Overview & Requirements",
  searchQuery = "",
  onToggleTheme,
  onSearchChange,
  onOpenMobileMenu,
  onOpenProfile,
  onLogout,
}: TopStatusBarProps) {
  const { getProfile } = useUserAvatars();
  const activeProfile = user ? getProfile(user.email) : null;
  const displayName = activeProfile?.name ?? user?.full_name ?? "";
  const displayRole = activeProfile?.role ?? user?.role ?? "";

  if (floating || !user) {
    return (
      <header className={`topbar ${floating ? "topbar-floating" : ""}`.trim()}>
        <div className="topbar-brand">
          <span className="brand-mark">{appName}</span>
          <span className="brand-sub">Multimodal Evidence Verification &amp; Provenance</span>
        </div>

        <div className="topbar-meta">
          {health ? (
            <span className="pill pill-mock" title="Zero-cost offline guardrail active">
              AI: {health.ai_mode} | OCR: {health.ocr_mode} | ASR: {health.asr_mode}
            </span>
          ) : (
            <span className="pill pill-warning" title={healthError ?? "Checking backend health"}>
              {healthError ? "API Offline" : "Checking API..."}
            </span>
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        {onOpenMobileMenu ? (
          <button
            type="button"
            className="btn btn-sm mobile-menu-btn"
            aria-label="Open navigation menu"
            onClick={onOpenMobileMenu}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
            </svg>
          </button>
        ) : null}

        <div>
          <div className="topbar-breadcrumb">Workspace / {activeTabLabel}</div>
          <div className="topbar-greeting">Welcome back, {displayName}</div>
        </div>
      </div>

      <div className="topbar-meta">
        {onSearchChange ? (
          <label className="search-box">
            <span className="search-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
            </span>
            <input
              type="search"
              className="search-input"
              aria-label="Filter cases and items"
              placeholder="Search cases or items..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </label>
        ) : null}

        {health ? (
          <span className="pill pill-mock" title="Zero-cost offline guardrail active">
            AI: {health.ai_mode} | OCR: {health.ocr_mode} | ASR: {health.asr_mode}
          </span>
        ) : (
          <span className="pill pill-warning" title={healthError ?? "Checking backend health"}>
            {healthError ? "API Offline" : "Checking API..."}
          </span>
        )}

        {onToggleTheme ? (
          <button
            type="button"
            className="theme-toggle-btn"
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            onClick={onToggleTheme}
          >
            {theme === "dark" ? (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        ) : null}

        <span className="pill pill-role">{displayRole}</span>
        <button
          type="button"
          className="user-avatar-chip user-avatar-chip-btn"
          title="Open Profile & Local Avatars"
          aria-label="Open profile and avatar settings"
          onClick={onOpenProfile}
        >
          {activeProfile?.avatarDataUrl ? (
            <img
              src={activeProfile.avatarDataUrl}
              alt={`${displayName} avatar`}
              className="avatar-thumb-img"
            />
          ) : (
            <span>{getInitials(displayName)}</span>
          )}
        </button>
        <button type="button" className="btn btn-sm" onClick={onLogout}>
          Logout
        </button>
      </div>
    </header>
  );
}
