import type { ThemeMode } from "./TopStatusBar";

interface ThemeToggleSwitchProps {
  theme: ThemeMode;
  onToggle: () => void;
  className?: string;
}

function SunOutlineIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.2v2.1M12 19.7v2.1M4.93 4.93l1.48 1.48M17.59 17.59l1.48 1.48M2.2 12h2.1M19.7 12h2.1M4.93 19.07l1.48-1.48M17.59 6.41l1.48-1.48" />
    </svg>
  );
}

function MoonSparklesOutlineIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M19.4 14.4A7.6 7.6 0 0 1 9.6 4.6a7.4 7.4 0 1 0 9.8 9.8Z" />
      <path d="M16.3 3.6 16.9 5.1 18.4 5.7 16.9 6.3 16.3 7.8 15.7 6.3 14.2 5.7 15.7 5.1Z" />
      <path d="M20.2 8.2 20.6 9.1 21.5 9.5 20.6 9.9 20.2 10.8 19.8 9.9 18.9 9.5 19.8 9.1Z" />
    </svg>
  );
}

export function ThemeToggleSwitch({
  theme,
  onToggle,
  className = "",
}: ThemeToggleSwitchProps) {
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label="Toggle dark mode"
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={`theme-pill-switch ${isDark ? "is-dark" : "is-light"} ${className}`.trim()}
      onClick={onToggle}
    >
      <span className="theme-pill-track" aria-hidden="true">
        <span className="theme-pill-slot theme-pill-slot-sun">
          <SunOutlineIcon />
        </span>
        <span className="theme-pill-slot theme-pill-slot-moon">
          <MoonSparklesOutlineIcon />
        </span>
        <span className="theme-pill-knob">
          {isDark ? (
            <MoonSparklesOutlineIcon className="theme-pill-knob-icon-moon" />
          ) : (
            <SunOutlineIcon className="theme-pill-knob-icon-sun" />
          )}
        </span>
      </span>
    </button>
  );
}
