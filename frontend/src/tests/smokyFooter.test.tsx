import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SmokyFooter } from "../components/SmokyFooter";
import { getPreferredScrollBehavior, scrollWorkspaceToTop } from "../utils/scroll";

describe("Static clean PROOFPATH footer and theme gating", () => {
  it("renders clean static footer without WebGL canvas or hackathon line in Dark mode", () => {
    const html = renderToStaticMarkup(
      <SmokyFooter
        theme="dark"
        health={{
          status: "ok",
          app: "PROOFPATH",
          ai_mode: "mock",
          ocr_mode: "mock",
          asr_mode: "mock",
          allow_external_ai_upload: false,
        }}
        onSelectTab={vi.fn()}
      />,
    );

    expect(html).toContain("smoky-footer-dark");
    expect(html).toContain('data-footer-theme="dark"');
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("smoky-footer-canvas");
    expect(html).not.toContain("smoky-footer-top-blend");
    expect(html).toContain("Every claim, backed by proof.");
    expect(html).toContain('type="button" class="btn smoky-footer-primary-btn">Open Evidence Graph</button>');
    expect(html).toContain('type="button" class="smoky-footer-link-btn">Overview</button>');
    expect(html).toContain('type="button" class="smoky-footer-link-btn">Human Review</button>');
    expect(html).toContain("View API Docs");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Mock Mode: mock/mock/mock");
    expect(html).toContain("Local-First • No External AI Uploads");
    expect(html).toContain("© 2026 PROOFPATH.");
    expect(html).not.toContain("Built for hackathon demonstration with synthetic data only.");
  });

  it("renders clean static footer with NO canvas in Light mode (and defaults to light when unset)", () => {
    const lightHtml = renderToStaticMarkup(
      <SmokyFooter
        theme="light"
        health={{
          status: "ok",
          app: "PROOFPATH",
          ai_mode: "mock",
          ocr_mode: "mock",
          asr_mode: "mock",
          allow_external_ai_upload: false,
        }}
        onSelectTab={vi.fn()}
      />,
    );

    expect(lightHtml).toContain("smoky-footer-light");
    expect(lightHtml).toContain('data-footer-theme="light"');
    expect(lightHtml).not.toContain("<canvas");
    expect(lightHtml).not.toContain("smoky-footer-top-blend");
    expect(lightHtml).toContain("Every claim, backed by proof.");
    expect(lightHtml).toContain("Open Evidence Graph");
    expect(lightHtml).toContain("Mock Mode: mock/mock/mock");
    expect(lightHtml).not.toContain("Built for hackathon demonstration with synthetic data only.");

    const defaultHtml = renderToStaticMarkup(
      <SmokyFooter health={null} onSelectTab={vi.fn()} />,
    );
    expect(defaultHtml).toContain("smoky-footer-light");
    expect(defaultHtml).not.toContain("<canvas");
    expect(defaultHtml).not.toContain("Built for hackathon demonstration with synthetic data only.");
  });
});

describe("Workspace scroll-to-top helper on tab switch", () => {
  it("uses smooth scroll by default and auto when prefers-reduced-motion matches", () => {
    expect(getPreferredScrollBehavior({ matchMedia: () => ({ matches: false }) })).toBe("smooth");
    expect(getPreferredScrollBehavior({ matchMedia: () => ({ matches: true }) })).toBe("auto");
    expect(getPreferredScrollBehavior(null)).toBe("smooth");
  });

  it("scrolls both container ref and window to top: 0 with preferred behavior", () => {
    const containerScrollTo = vi.fn();
    const windowScrollTo = vi.fn();

    scrollWorkspaceToTop({
      container: { scrollTo: containerScrollTo, scrollTop: 420 },
      win: {
        scrollTo: windowScrollTo,
        matchMedia: () => ({ matches: false }),
      },
      doc: {
        documentElement: { scrollTop: 420 },
        body: { scrollTop: 420 },
      },
    });

    expect(containerScrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(windowScrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });

    containerScrollTo.mockClear();
    windowScrollTo.mockClear();

    scrollWorkspaceToTop({
      container: { scrollTo: containerScrollTo, scrollTop: 300 },
      win: {
        scrollTo: windowScrollTo,
        matchMedia: () => ({ matches: true }),
      },
    });

    expect(containerScrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
    expect(windowScrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
  });

  it("falls back to setting scrollTop = 0 when scrollTo is unavailable or throws", () => {
    const container = {
      scrollTop: 500,
      scrollTo: () => {
        throw new Error("Unsupported options");
      },
    };
    const docEl = { scrollTop: 850 };
    const bodyEl = { scrollTop: 200 };

    scrollWorkspaceToTop({
      container,
      win: {
        scrollTo: () => {
          throw new Error("Unsupported options");
        },
      },
      doc: {
        documentElement: docEl,
        body: bodyEl,
      },
    });

    expect(container.scrollTop).toBe(0);
    expect(docEl.scrollTop).toBe(0);
    expect(bodyEl.scrollTop).toBe(0);
  });
});
