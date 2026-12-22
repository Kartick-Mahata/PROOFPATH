import { useId } from "react";

interface ProofpathLogoProps {
  size?: number;
  showWordmark?: boolean;
  showSubtitle?: boolean;
  wordmark?: string;
  subtitle?: string;
  className?: string;
}

export function ProofpathLogo({
  size = 36,
  showWordmark = false,
  showSubtitle = false,
  wordmark = "PROOFPATH",
  subtitle = "EVIDENCE-FIRST AI COPILOT",
  className = "",
}: ProofpathLogoProps) {
  const uid = useId().replace(/:/g, "");
  const gradLeftId = `pp-shield-grad-${uid}`;
  const gradRightId = `pp-shield-split-${uid}`;
  const clipId = `pp-shield-clip-${uid}`;
  const glowId = `pp-shield-glow-${uid}`;

  return (
    <span className={`proofpath-logo ${className}`.trim()}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="proofpath-logo-svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradLeftId} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#2563eb" />
          </linearGradient>
          <linearGradient id={gradRightId} x1="24" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#1d4ed8" />
          </linearGradient>
          <clipPath id={clipId}>
            <path d="M24 3.5C16.2 3.5 9.8 6.4 7.4 7.5C6.1 8.1 5.2 9.4 5.2 10.9V22.8C5.2 34.1 13.5 41.8 24 44.8C34.5 41.8 42.8 34.1 42.8 22.8V10.9C42.8 9.4 41.9 8.1 40.6 7.5C38.2 6.4 31.8 3.5 24 3.5Z" />
          </clipPath>
          <filter id={glowId} x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.2" floodColor="#38bdf8" floodOpacity="0.4" />
          </filter>
        </defs>

        <g filter={`url(#${glowId})`}>
          <g clipPath={`url(#${clipId})`}>
            <rect x="0" y="0" width="48" height="48" fill={`url(#${gradLeftId})`} />
            <rect x="24" y="0" width="24" height="48" fill={`url(#${gradRightId})`} opacity="0.68" />
            <path
              d="M4.5 29.8L14.5 28.4L22.5 34.8L34.5 18.8"
              stroke="#ffffff"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          <path
            d="M24 3.5C16.2 3.5 9.8 6.4 7.4 7.5C6.1 8.1 5.2 9.4 5.2 10.9V22.8C5.2 34.1 13.5 41.8 24 44.8C34.5 41.8 42.8 34.1 42.8 22.8V10.9C42.8 9.4 41.9 8.1 40.6 7.5C38.2 6.4 31.8 3.5 24 3.5Z"
            stroke="#bae6fd"
            strokeOpacity="0.78"
            strokeWidth="1.5"
          />

          <circle cx="14.5" cy="28.4" r="3.1" fill="#1e62d0" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="22.5" cy="34.8" r="3.3" fill="#1d56c4" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="34.5" cy="18.8" r="3.3" fill="#1955c6" stroke="#ffffff" strokeWidth="2.2" />
        </g>
      </svg>

      {showWordmark || showSubtitle ? (
        <span className="proofpath-logo-text">
          {showWordmark ? (
            <span className="proofpath-logo-wordmark">{wordmark}</span>
          ) : null}
          {showSubtitle ? (
            <span className="proofpath-logo-subtitle">{subtitle}</span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
