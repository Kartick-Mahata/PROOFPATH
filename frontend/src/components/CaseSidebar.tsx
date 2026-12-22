import { type FormEvent, useState } from "react";
import type {
  CaseCreatePayload,
  CaseItem,
  HealthResponse,
  UserPublic,
} from "../types/api";
import { getInitials, useUserAvatars } from "../utils/avatarStore";
import { ProofpathLogo } from "./ProofpathLogo";

export type WorkspaceTabKey = "overview" | "evidence" | "graph" | "analysis" | "review";

interface CaseSidebarProps {
  appName?: string;
  cases: CaseItem[];
  selectedCaseId: string | null;
  activeTab?: WorkspaceTabKey;
  tabCounts?: {
    evidence: number;
    claims: number;
    contradictions: number;
    reviews: number;
  };
  user?: UserPublic | null;
  health?: HealthResponse | null;
  searchQuery?: string;
  mobileOpen?: boolean;
  canCreateCase: boolean;
  busy: boolean;
  onSelectCase: (caseId: string) => void;
  onSelectTab?: (tab: WorkspaceTabKey) => void;
  onCloseMobile?: () => void;
  onOpenProfile?: () => void;
  onCreateCase: (payload: CaseCreatePayload) => Promise<boolean>;
}

const NAV_ITEMS: ReadonlyArray<{
  key: WorkspaceTabKey;
  label: string;
}> = [
  { key: "overview", label: "Overview" },
  { key: "evidence", label: "Evidence" },
  { key: "graph", label: "Graph & Claims" },
  { key: "analysis", label: "Analysis & NBEE" },
  { key: "review", label: "Human Review" },
];

function NavIcon({ tab }: { tab: WorkspaceTabKey }) {
  if (tab === "overview") {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }
  if (tab === "evidence") {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
        <path d="M14 2v6h6M9 14l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (tab === "graph") {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="5" cy="12" r="2.5" />
        <circle cx="19" cy="6" r="2.5" />
        <circle cx="19" cy="18" r="2.5" />
        <path d="m7.3 11 9.4-4M7.3 13l9.4 4" />
      </svg>
    );
  }
  if (tab === "analysis") {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 19h16M7 15V9M12 15V5M17 15v-3" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 3 4 7v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V7l-8-4Z" />
      <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CaseSidebar({
  appName = "PROOFPATH",
  cases,
  selectedCaseId,
  activeTab = "overview",
  tabCounts,
  user,
  health,
  searchQuery = "",
  mobileOpen = false,
  canCreateCase,
  busy,
  onSelectCase,
  onSelectTab,
  onCloseMobile,
  onOpenProfile,
  onCreateCase,
}: CaseSidebarProps) {
  const { getProfile } = useUserAvatars();
  const [showForm, setShowForm] = useState(false);
  const [caseCode, setCaseCode] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!caseCode.trim() || !title.trim()) {
      return;
    }
    const ok = await onCreateCase({
      case_code: caseCode.trim(),
      title: title.trim(),
      description: description.trim() || null,
    });
    if (ok) {
      setCaseCode("");
      setTitle("");
      setDescription("");
      setShowForm(false);
    }
  }

  const normalized = searchQuery.trim().toLowerCase();
  const visibleCases = normalized
    ? cases.filter(
        (c) =>
          c.case_code.toLowerCase().includes(normalized) ||
          c.title.toLowerCase().includes(normalized),
      )
    : cases;

  function badgeValue(key: WorkspaceTabKey): number | null {
    if (!tabCounts) {
      return null;
    }
    if (key === "evidence") return tabCounts.evidence;
    if (key === "graph") return tabCounts.claims;
    if (key === "analysis") return tabCounts.contradictions;
    if (key === "review") return tabCounts.reviews;
    return null;
  }

  return (
    <>
      {mobileOpen && onCloseMobile ? (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      ) : null}

      <aside
        className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`.trim()}
        aria-label="Cases sidebar"
      >
        <div className="sidebar-brand-row">
          <div className="sidebar-brand-lockup">
            <ProofpathLogo size={34} />
            <div>
              <div className="brand-mark">{appName}</div>
              <div className="brand-sub">Evidence Graph</div>
            </div>
          </div>
          {mobileOpen && onCloseMobile ? (
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Close navigation menu"
              onClick={onCloseMobile}
            >
              ✕
            </button>
          ) : null}
        </div>

        {onSelectTab ? (
          <div>
            <div className="sidebar-section-label">Workspace</div>
            <nav className="sidebar-nav" aria-label="Primary workspace navigation">
              {NAV_ITEMS.map((item) => {
                const count = badgeValue(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`sidebar-nav-btn ${activeTab === item.key ? "active" : ""}`}
                    onClick={() => {
                      onSelectTab(item.key);
                      onCloseMobile?.();
                    }}
                  >
                    <span className="sidebar-nav-left">
                      <NavIcon tab={item.key} />
                      <span>{item.label}</span>
                    </span>
                    {count !== null ? (
                      <span className="sidebar-nav-count">{count}</span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>
        ) : null}

        <div>
          <div className="row-between" style={{ marginBottom: "0.55rem" }}>
            <div className="sidebar-section-label" style={{ marginBottom: 0 }}>
              Cases ({visibleCases.length})
            </div>
            {canCreateCase ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setShowForm((prev) => !prev)}
              >
                {showForm ? "Cancel" : "+ New Case"}
              </button>
            ) : null}
          </div>

          {showForm && canCreateCase ? (
            <form
              className="card"
              style={{ marginBottom: "0.75rem", padding: "0.85rem" }}
              onSubmit={(e) => void handleSubmit(e)}
            >
              <div className="field">
                <label htmlFor="new-case-code">Case Code</label>
                <input
                  id="new-case-code"
                  className="input mono"
                  value={caseCode}
                  onChange={(e) => setCaseCode(e.target.value)}
                  placeholder="CASE-2026-01"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="new-case-title">Title</label>
                <input
                  id="new-case-title"
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Thermal Sensor Discrepancy"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="new-case-desc">Description (optional)</label>
                <textarea
                  id="new-case-desc"
                  className="textarea"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={busy}
                style={{ width: "100%" }}
              >
                Create Case
              </button>
            </form>
          ) : null}

          {visibleCases.length === 0 ? (
            <p className="muted" style={{ padding: "0 0.35rem" }}>
              No matching cases found.
            </p>
          ) : (
            <div className="case-list">
              {visibleCases.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`case-item-btn ${item.id === selectedCaseId ? "active" : ""}`}
                  onClick={() => {
                    onSelectCase(item.id);
                    onCloseMobile?.();
                  }}
                >
                  <div className="row-between">
                    <span className="mono">{item.case_code}</span>
                    <span className="pill">{item.status}</span>
                  </div>
                  <div style={{ marginTop: "0.28rem", fontWeight: 600, fontSize: "0.84rem" }}>
                    {item.title}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="sidebar-footer-card">
          <div className="row-between">
            <span className="muted" style={{ fontSize: "0.74rem", fontWeight: 600 }}>
              Guardrail Status
            </span>
            <span className="pill pill-mock" style={{ fontSize: "0.68rem" }}>
              {health?.ai_mode ?? "mock"} mode
            </span>
          </div>
          {user ? (
            <button
              type="button"
              className="sidebar-profile-trigger"
              onClick={() => {
                onOpenProfile?.();
                onCloseMobile?.();
              }}
              title="Open Profile & Local Avatar Manager"
            >
              <span className="avatar-thumb-md">
                {getProfile(user.email)?.avatarDataUrl ? (
                  <img
                    src={getProfile(user.email)!.avatarDataUrl!}
                    alt={`${user.full_name} avatar`}
                    className="avatar-thumb-img"
                  />
                ) : (
                  <span>
                    {getInitials(getProfile(user.email)?.name ?? user.full_name)}
                  </span>
                )}
              </span>
              <span className="sidebar-profile-info">
                <strong>{getProfile(user.email)?.name ?? user.full_name}</strong>
                <span className="muted">
                  {getProfile(user.email)?.role ?? user.role} • Profile photo
                </span>
              </span>
            </button>
          ) : null}
        </div>
      </aside>
    </>
  );
}
