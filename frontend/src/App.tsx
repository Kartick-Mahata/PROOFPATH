import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiClient,
  ApiClientError,
  clearStoredToken,
  loadStoredToken,
  saveStoredToken,
} from "./api/client";
import { AnalysisNbeeTab } from "./components/AnalysisNbeeTab";
import { AuthView } from "./components/AuthView";
import { CasePassportModal } from "./components/CasePassportModal";
import { CaseSidebar, type WorkspaceTabKey } from "./components/CaseSidebar";
import { EvidenceTab } from "./components/EvidenceTab";
import { GraphClaimsTab } from "./components/GraphClaimsTab";
import { OverviewTab } from "./components/OverviewTab";
import { ProfileModal } from "./components/ProfileModal";
import { ReviewTab } from "./components/ReviewTab";
import { ShiftHandoffModal } from "./components/ShiftHandoffModal";
import { SmokyFooter } from "./components/SmokyFooter";
import { type ThemeMode, TopStatusBar } from "./components/TopStatusBar";
import type {
  CaseCreatePayload,
  CaseDetail,
  CaseItem,
  ContradictionItem,
  EvidenceClaim,
  EvidenceExtractionResponse,
  EvidenceGraphResponse,
  EvidenceItem,
  EvidenceVerifyResponse,
  HealthResponse,
  HumanReviewCreatePayload,
  HumanReviewItem,
  NextBestEvidenceItem,
  RequirementCreatePayload,
  RequirementItem,
  UserPublic,
} from "./types/api";
import { getRolePermissions } from "./utils/rbac";
import { scrollWorkspaceToTop } from "./utils/scroll";

type WorkspaceTab = WorkspaceTabKey;

const THEME_STORAGE_KEY = "proofpath-theme";

const TAB_LABELS: Record<WorkspaceTab, string> = {
  overview: "Overview & Requirements",
  evidence: "Evidence & Provenance",
  graph: "Graph (EDG) & Claims",
  analysis: "Contradictions & NBEE",
  review: "Human Review",
};

function loadInitialTheme(): ThemeMode {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") {
        return saved;
      }
    }
  } catch {
    // Ignore storage restriction errors.
  }
  return "dark";
}

function formatApiError(err: unknown): string {
  if (err instanceof ApiClientError) {
    return `${err.message} (HTTP ${err.status})`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return "Unexpected request failure.";
}

export function App() {
  const appName = import.meta.env.VITE_APP_NAME || "PROOFPATH";

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [user, setUser] = useState<UserPublic | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [cases, setCases] = useState<CaseItem[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [passportOpen, setPassportOpen] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const mainContentRef = useRef<HTMLElement | null>(null);
  const pendingTabScrollRef = useRef(false);

  const scrollToTop = useCallback(() => {
    scrollWorkspaceToTop({ container: mainContentRef.current });
  }, []);

  const handleSelectTab = useCallback(
    (tab: WorkspaceTab) => {
      setMobileMenuOpen(false);
      if (tab === activeTab) {
        if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(() => scrollToTop());
        } else {
          scrollToTop();
        }
        return;
      }
      pendingTabScrollRef.current = true;
      setActiveTab(tab);
    },
    [activeTab, scrollToTop],
  );

  useEffect(() => {
    if (!pendingTabScrollRef.current) {
      return;
    }
    pendingTabScrollRef.current = false;
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      const rafId = window.requestAnimationFrame(() => {
        scrollToTop();
      });
      return () => window.cancelAnimationFrame(rafId);
    }
    scrollToTop();
  }, [activeTab, scrollToTop]);

  useEffect(() => {
    try {
      if (typeof document !== "undefined") {
        document.documentElement.setAttribute("data-theme", theme);
      }
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(THEME_STORAGE_KEY, theme);
      }
    } catch {
      // Ignore restricted DOM/storage environments.
    }
  }, [theme]);

  const [caseDetail, setCaseDetail] = useState<CaseDetail | null>(null);
  const [requirements, setRequirements] = useState<RequirementItem[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [claims, setClaims] = useState<EvidenceClaim[]>([]);
  const [graph, setGraph] = useState<EvidenceGraphResponse | null>(null);
  const [contradictions, setContradictions] = useState<ContradictionItem[]>([]);
  const [recommendations, setRecommendations] = useState<NextBestEvidenceItem[]>([]);
  const [reviews, setReviews] = useState<HumanReviewItem[]>([]);
  const [lastVerifyResult, setLastVerifyResult] = useState<EvidenceVerifyResponse | null>(
    null,
  );
  const [lastExtractResult, setLastExtractResult] =
    useState<EvidenceExtractionResponse | null>(null);

  const handleLogout = useCallback(() => {
    clearStoredToken();
    setUser(null);
    setCases([]);
    setSelectedCaseId(null);
    setCaseDetail(null);
    setRequirements([]);
    setEvidence([]);
    setClaims([]);
    setGraph(null);
    setContradictions([]);
    setRecommendations([]);
    setReviews([]);
    setLastVerifyResult(null);
    setLastExtractResult(null);
    setWorkspaceError(null);
  }, []);

  const client = useMemo(
    () =>
      new ApiClient({
        onUnauthorized: () => {
          handleLogout();
          setAuthError("Session expired or unauthorized. Please sign in again.");
        },
      }),
    [handleLogout],
  );

  const loadCasesAndBootstrap = useCallback(async (): Promise<void> => {
    const listed = await client.listCases();
    setCases(listed.items);
    let requestedCaseId: string | null = null;
    if (typeof window !== "undefined") {
      requestedCaseId = new URLSearchParams(window.location.search).get("case");
    }
    setSelectedCaseId((prev) => {
      if (requestedCaseId && listed.items.some((item) => item.id === requestedCaseId)) {
        return requestedCaseId;
      }
      if (prev && listed.items.some((item) => item.id === prev)) {
        return prev;
      }
      return listed.items[0]?.id ?? null;
    });
  }, [client]);

  const loadCaseWorkspace = useCallback(
    async (caseId: string): Promise<void> => {
      setWorkspaceError(null);
      const [detail, reqRes, evRes, claimRes, graphRes, contRes, recRes, revRes] =
        await Promise.all([
          client.getCaseDetail(caseId),
          client.listRequirements(caseId),
          client.listEvidence(caseId),
          client.listClaims(caseId),
          client.getGraph(caseId),
          client.listContradictions(caseId),
          client.listRecommendations(caseId),
          client.listReviews(caseId),
        ]);
      setCaseDetail(detail);
      setRequirements(reqRes.items);
      setEvidence(evRes.items);
      setClaims(claimRes.items);
      setGraph(graphRes);
      setContradictions(contRes.items);
      setRecommendations(recRes.items);
      setReviews(revRes.items);
    },
    [client],
  );

  useEffect(() => {
    let active = true;
    async function init(): Promise<void> {
      try {
        const h = await client.getHealth();
        if (active) {
          setHealth(h);
          setHealthError(null);
        }
      } catch (err) {
        if (active) {
          setHealthError(formatApiError(err));
        }
      }

      if (loadStoredToken()) {
        try {
          const me = await client.getMe();
          if (active) {
            setUser(me);
            await loadCasesAndBootstrap();
          }
        } catch {
          if (active) {
            clearStoredToken();
          }
        }
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [client, loadCasesAndBootstrap]);

  useEffect(() => {
    if (!user || !selectedCaseId) {
      return;
    }
    let active = true;
    async function load(): Promise<void> {
      try {
        await loadCaseWorkspace(selectedCaseId!);
      } catch (err) {
        if (active) {
          setWorkspaceError(formatApiError(err));
        }
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [user, selectedCaseId, loadCaseWorkspace]);

  async function handleLogin(email: string, password: string): Promise<void> {
    setBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const tokenRes = await client.login({ email, password });
      saveStoredToken(tokenRes.access_token);
      setUser(tokenRes.user);
      await loadCasesAndBootstrap();
    } catch (err) {
      setAuthError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(
    email: string,
    fullName: string,
    password: string,
  ): Promise<void> {
    setBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await client.register({ email, full_name: fullName, password });
      setAuthNotice("Account created with viewer role. You can now sign in.");
    } catch (err) {
      setAuthError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCase(payload: CaseCreatePayload): Promise<boolean> {
    setBusy(true);
    setWorkspaceError(null);
    try {
      const created = await client.createCase(payload);
      await loadCasesAndBootstrap();
      setSelectedCaseId(created.id);
      return true;
    } catch (err) {
      setWorkspaceError(formatApiError(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRequirement(payload: RequirementCreatePayload): Promise<boolean> {
    if (!selectedCaseId) {
      return false;
    }
    setBusy(true);
    setWorkspaceError(null);
    try {
      await client.createRequirement(selectedCaseId, payload);
      await loadCaseWorkspace(selectedCaseId);
      return true;
    } catch (err) {
      setWorkspaceError(formatApiError(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadEvidence(params: {
    file: File;
    sourceUri?: string;
    requirementId?: string;
  }): Promise<boolean> {
    if (!selectedCaseId) {
      return false;
    }
    setBusy(true);
    setWorkspaceError(null);
    setLastVerifyResult(null);
    setLastExtractResult(null);
    try {
      await client.uploadEvidence(selectedCaseId, params);
      await loadCaseWorkspace(selectedCaseId);
      return true;
    } catch (err) {
      setWorkspaceError(formatApiError(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyEvidence(evidenceId: string): Promise<void> {
    if (!selectedCaseId) {
      return;
    }
    setBusy(true);
    setWorkspaceError(null);
    try {
      const result = await client.verifyEvidence(evidenceId);
      setLastVerifyResult(result);
      await loadCaseWorkspace(selectedCaseId);
    } catch (err) {
      setWorkspaceError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleExtractEvidence(evidenceId: string): Promise<void> {
    if (!selectedCaseId) {
      return;
    }
    setBusy(true);
    setWorkspaceError(null);
    try {
      const result = await client.extractEvidence(evidenceId);
      setLastExtractResult(result);
      await loadCaseWorkspace(selectedCaseId);
    } catch (err) {
      setWorkspaceError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRunAnalysis(): Promise<void> {
    if (!selectedCaseId) {
      return;
    }
    setBusy(true);
    setWorkspaceError(null);
    try {
      await client.analyzeCase(selectedCaseId);
      await loadCaseWorkspace(selectedCaseId);
    } catch (err) {
      setWorkspaceError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReview(payload: HumanReviewCreatePayload): Promise<boolean> {
    if (!selectedCaseId) {
      return false;
    }
    setBusy(true);
    setWorkspaceError(null);
    try {
      await client.createReview(selectedCaseId, payload);
      await loadCasesAndBootstrap();
      await loadCaseWorkspace(selectedCaseId);
      return true;
    } catch (err) {
      setWorkspaceError(formatApiError(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const permissions = getRolePermissions(user?.role);

  return (
    <div className="app-shell" data-theme={theme}>
      {!user ? (
        <main>
          <AuthView
            busy={busy}
            error={authError}
            notice={authNotice}
            theme={theme}
            onToggleTheme={() =>
              setTheme((prev) => (prev === "dark" ? "light" : "dark"))
            }
            onLogin={handleLogin}
            onRegister={handleRegister}
          />
        </main>
      ) : (
        <div className="dashboard-shell">
          <CaseSidebar
            appName={appName}
            cases={cases}
            selectedCaseId={selectedCaseId}
            activeTab={activeTab}
            tabCounts={{
              evidence: evidence.length,
              claims: claims.length,
              contradictions: contradictions.filter((c) => c.status === "open").length,
              reviews: reviews.length,
            }}
            user={user}
            health={health}
            searchQuery={searchQuery}
            mobileOpen={mobileMenuOpen}
            canCreateCase={permissions.canCreateCase}
            busy={busy}
            onSelectCase={(id) => {
              setSelectedCaseId(id);
              setLastVerifyResult(null);
              setLastExtractResult(null);
            }}
            onSelectTab={handleSelectTab}
            onCloseMobile={() => setMobileMenuOpen(false)}
            onOpenProfile={() => setProfileOpen(true)}
            onCreateCase={handleCreateCase}
          />

          <div className="dashboard-main-col">
            <TopStatusBar
              appName={appName}
              health={health}
              healthError={healthError}
              user={user}
              theme={theme}
              activeTabLabel={TAB_LABELS[activeTab]}
              searchQuery={searchQuery}
              onToggleTheme={() =>
                setTheme((prev) => (prev === "dark" ? "light" : "dark"))
              }
              onSearchChange={setSearchQuery}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onOpenProfile={() => setProfileOpen(true)}
              onLogout={handleLogout}
            />

            <main ref={mainContentRef} className="main-panel">
              {workspaceError ? (
                <div className="alert alert-error" role="alert">
                  {workspaceError}
                </div>
              ) : null}

              {!caseDetail ? (
                <section className="card">
                  <h2 className="card-title">Select or Create a Verification Case</h2>
                  <p className="muted" style={{ margin: 0 }}>
                    Choose a case from the sidebar to inspect evidence provenance, the Evidence
                    Dependency Graph, contradiction detection, and NBEE recommendations.
                  </p>
                </section>
              ) : (
                <>
                  <section className="card row-between">
                    <div>
                      <div className="row-actions">
                        <span className="mono">{caseDetail.case_code}</span>
                        <span className="pill">{caseDetail.status}</span>
                      </div>
                      <h1 style={{ margin: "0.35rem 0 0", fontSize: "1.3rem" }}>
                        {caseDetail.title}
                      </h1>
                      {caseDetail.description ? (
                        <p className="muted" style={{ margin: "0.3rem 0 0" }}>
                          {caseDetail.description}
                        </p>
                      ) : null}
                    </div>

                    <div className="row-actions no-print">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setPassportOpen(true)}
                      >
                        Case Passport
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => setHandoffOpen(true)}
                      >
                        Shift Handoff
                      </button>
                    </div>
                  </section>

                  <nav className="tab-bar" aria-label="Case sections">
                    {(
                      [
                        ["overview", "1. Overview & Requirements"],
                        ["evidence", "2. Evidence & Provenance"],
                        ["graph", "3. Graph (EDG) & Claims"],
                        ["analysis", "4. Contradictions & NBEE"],
                        ["review", "5. Human Review"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        className={`tab-btn ${activeTab === key ? "active" : ""}`}
                        onClick={() => handleSelectTab(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </nav>

                  {activeTab === "overview" ? (
                    <OverviewTab
                      caseDetail={caseDetail}
                      requirements={requirements}
                      metrics={graph?.metrics ?? null}
                      evidence={evidence}
                      claims={claims}
                      recommendations={recommendations}
                      reviews={reviews}
                      searchQuery={searchQuery}
                      canCreateRequirement={permissions.canCreateRequirement}
                      busy={busy}
                      onCreateRequirement={handleCreateRequirement}
                      onNavigateTab={handleSelectTab}
                    />
                  ) : null}

                  {activeTab === "evidence" ? (
                    <EvidenceTab
                      caseId={caseDetail.id}
                      evidence={evidence}
                      requirements={requirements}
                      canUploadEvidence={permissions.canUploadEvidence}
                      canVerifyIntegrity={permissions.canVerifyIntegrity}
                      canExtractClaims={permissions.canExtractClaims}
                      busy={busy}
                      lastVerifyResult={lastVerifyResult}
                      lastExtractResult={lastExtractResult}
                      onUploadEvidence={handleUploadEvidence}
                      onVerifyEvidence={handleVerifyEvidence}
                      onExtractEvidence={handleExtractEvidence}
                      onDecodeDialect={(payload) => client.decodeDialect(payload)}
                    />
                  ) : null}

                  {activeTab === "graph" ? (
                    <GraphClaimsTab graph={graph} claims={claims} />
                  ) : null}

                  {activeTab === "analysis" ? (
                    <AnalysisNbeeTab
                      contradictions={contradictions}
                      recommendations={recommendations}
                      claims={claims}
                      evidence={evidence}
                      canAnalyzeCase={permissions.canAnalyzeCase}
                      busy={busy}
                      onRunAnalysis={handleRunAnalysis}
                    />
                  ) : null}

                  {activeTab === "review" ? (
                    <ReviewTab
                      userRole={user.role}
                      canSubmitReview={permissions.canSubmitReview}
                      contradictions={contradictions}
                      requirements={requirements}
                      reviews={reviews}
                      busy={busy}
                      onSubmitReview={handleSubmitReview}
                    />
                  ) : null}
                </>
              )}
            </main>

            <SmokyFooter
              health={health}
              theme={theme}
              onSelectTab={handleSelectTab}
            />
          </div>

          <ProfileModal
            open={profileOpen}
            activeUser={user}
            onClose={() => setProfileOpen(false)}
          />

          {caseDetail ? (
            <>
              <CasePassportModal
                open={passportOpen}
                caseDetail={caseDetail}
                evidence={evidence}
                contradictions={contradictions}
                reviews={reviews}
                metrics={graph?.metrics ?? null}
                verificationUrl={
                  typeof window !== "undefined"
                    ? `${window.location.origin}/?case=${encodeURIComponent(caseDetail.id)}`
                    : `/?case=${encodeURIComponent(caseDetail.id)}`
                }
                onClose={() => setPassportOpen(false)}
              />
              <ShiftHandoffModal
                open={handoffOpen}
                caseDetail={caseDetail}
                metrics={graph?.metrics ?? null}
                recommendations={recommendations}
                verificationUrl={
                  typeof window !== "undefined"
                    ? `${window.location.origin}/?case=${encodeURIComponent(caseDetail.id)}`
                    : `/?case=${encodeURIComponent(caseDetail.id)}`
                }
                onClose={() => setHandoffOpen(false)}
              />
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
