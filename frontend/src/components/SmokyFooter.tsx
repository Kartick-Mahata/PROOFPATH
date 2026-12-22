import { useEffect, useState } from "react";
import { getApiDocsUrl } from "../api/config";
import type { HealthResponse } from "../types/api";
import type { WorkspaceTabKey } from "./CaseSidebar";
import { ProofpathLogo } from "./ProofpathLogo";
import type { ThemeMode } from "./TopStatusBar";

interface SmokyFooterProps {
  health: HealthResponse | null;
  theme?: ThemeMode;
  onSelectTab: (tab: WorkspaceTabKey) => void;
}

function readDomDarkTheme(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  const htmlEl = document.documentElement;
  const bodyEl = document.body;
  return (
    htmlEl.getAttribute("data-theme") === "dark" ||
    htmlEl.classList.contains("dark") ||
    bodyEl?.classList.contains("dark") === true
  );
}

const NAV_LINKS: ReadonlyArray<{ tab: WorkspaceTabKey; label: string }> = [
  { tab: "overview", label: "Overview" },
  { tab: "evidence", label: "Evidence" },
  { tab: "graph", label: "Graph & Claims" },
  { tab: "analysis", label: "Analysis & NBEE" },
  { tab: "review", label: "Human Review" },
];

export function SmokyFooter({ health, theme, onSelectTab }: SmokyFooterProps) {
  const [domDark, setDomDark] = useState<boolean>(readDomDarkTheme);
  const [showPolicyNote, setShowPolicyNote] = useState(false);

  const isDarkMode = theme !== undefined ? theme === "dark" : domDark;
  const apiDocsUrl = getApiDocsUrl();

  useEffect(() => {
    if (
      theme !== undefined ||
      typeof MutationObserver === "undefined" ||
      typeof document === "undefined"
    ) {
      return;
    }
    setDomDark(readDomDarkTheme());
    const observer = new MutationObserver(() => {
      setDomDark(readDomDarkTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["data-theme", "class"],
      });
    }
    return () => observer.disconnect();
  }, [theme]);

  return (
    <footer
      className={`smoky-footer ${isDarkMode ? "smoky-footer-dark" : "smoky-footer-light"}`}
      data-footer-theme={isDarkMode ? "dark" : "light"}
      aria-label="PROOFPATH platform footer"
    >
      <div className="smoky-footer-inner">
        <div className="smoky-footer-hero">
          <h2 className="smoky-footer-headline">Every claim, backed by proof.</h2>
          <p className="smoky-footer-subtitle">
            Evidence-first multimodal verification, tamper-evident SHA-256 provenance, and
            human-in-the-loop safety governance.
          </p>
          <div className="smoky-footer-actions">
            <button
              type="button"
              className="btn smoky-footer-primary-btn"
              onClick={() => onSelectTab("graph")}
            >
              Open Evidence Graph
            </button>
            <a
              className="btn smoky-footer-secondary-btn"
              href={apiDocsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              View API Docs
            </a>
          </div>
        </div>

        <div className="smoky-footer-columns">
          <div>
            <div className="smoky-footer-brand-row">
              <ProofpathLogo size={32} />
              <strong className="smoky-footer-brand-name">PROOFPATH</strong>
            </div>
            <p className="smoky-footer-col-text">
              PROOFPATH — Zero-cost offline AI copilot for verifiable frontline investigations.
            </p>
          </div>

          <div>
            <h3 className="smoky-footer-col-heading">Navigate</h3>
            <ul className="smoky-footer-link-list">
              {NAV_LINKS.map((item) => (
                <li key={item.tab}>
                  <button
                    type="button"
                    className="smoky-footer-link-btn"
                    onClick={() => onSelectTab(item.tab)}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="smoky-footer-col-heading">Resources</h3>
            <ul className="smoky-footer-link-list">
              <li>
                <a
                  className="smoky-footer-link-btn"
                  href={apiDocsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  API Docs (Swagger)
                </a>
              </li>
              <li>
                <span className="smoky-footer-meta-text">
                  Mock Mode: {health ? `${health.ai_mode}/${health.ocr_mode}/${health.asr_mode}` : "mock/mock/mock"}
                </span>
              </li>
              <li>
                <button
                  type="button"
                  className="smoky-footer-link-btn"
                  onClick={() => setShowPolicyNote((prev) => !prev)}
                >
                  Zero-Cost Policy
                </button>
              </li>
            </ul>
            {showPolicyNote ? (
              <p className="smoky-footer-policy-note" role="status">
                Offline-first SQLite &amp; mock extraction active; external paid API uploads remain disabled.
              </p>
            ) : null}
          </div>
        </div>

        <div className="smoky-footer-legal">
          <span>&copy; 2026 PROOFPATH.</span>
          <span>Local-First • No External AI Uploads</span>
        </div>
      </div>
    </footer>
  );
}
