export interface ScrollableElementLike {
  scrollTo?: (options: ScrollToOptions) => void;
  scrollTop: number;
}

export interface ScrollWindowLike {
  scrollTo?: (options: ScrollToOptions) => void;
  matchMedia?: (query: string) => { matches: boolean };
}

export interface ScrollDocumentLike {
  documentElement?: { scrollTop: number } | null;
  body?: { scrollTop: number } | null;
}

export interface ScrollTargetEnv {
  container?: ScrollableElementLike | null;
  win?: ScrollWindowLike | null;
  doc?: ScrollDocumentLike | null;
}

export function getPreferredScrollBehavior(
  win: ScrollWindowLike | null = typeof window !== "undefined" ? window : null,
): ScrollBehavior {
  try {
    if (win && typeof win.matchMedia === "function") {
      if (win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        return "auto";
      }
    }
  } catch {
    // Ignore restricted media query environments.
  }
  return "smooth";
}

function scrollElementTop(el: ScrollableElementLike | null | undefined, behavior: ScrollBehavior): void {
  if (!el) {
    return;
  }
  if (typeof el.scrollTo === "function") {
    try {
      el.scrollTo({ top: 0, behavior });
      return;
    } catch {
      // Fallback to direct scrollTop assignment below.
    }
  }
  el.scrollTop = 0;
}

export function scrollWorkspaceToTop(env: ScrollTargetEnv = {}): void {
  const win = env.win !== undefined ? env.win : typeof window !== "undefined" ? window : null;
  const doc = env.doc !== undefined ? env.doc : typeof document !== "undefined" ? document : null;
  const container = env.container ?? null;
  const behavior = getPreferredScrollBehavior(win);

  scrollElementTop(container, behavior);

  if (win && typeof win.scrollTo === "function") {
    try {
      win.scrollTo({ top: 0, behavior });
      return;
    } catch {
      // Fallback to document scrollTop reset below.
    }
  }

  if (doc?.documentElement) {
    doc.documentElement.scrollTop = 0;
  }
  if (doc?.body) {
    doc.body.scrollTop = 0;
  }
}
