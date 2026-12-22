import { type PointerEvent, useRef, useState } from "react";
import type { EvidenceItem } from "../types/api";

interface EvidenceCompareSliderProps {
  evidence: EvidenceItem[];
  localPreviews?: Record<string, string>;
}

export function clampSplitPercentage(raw: number): number {
  if (!Number.isFinite(raw)) {
    return 50;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
}

interface CompareCandidate {
  id: string;
  label: string;
  caption: string;
  sha256: string;
  imageUrl?: string;
  variant: "before-hotspot" | "after-clear" | "uploaded";
}

function SyntheticInspectionPreview({
  variant,
  title,
  sha256,
}: {
  variant: CompareCandidate["variant"];
  title: string;
  sha256: string;
}) {
  const isBefore = variant === "before-hotspot";
  return (
    <svg
      viewBox="0 0 640 340"
      preserveAspectRatio="xMidYMid slice"
      className="compare-svg-layer"
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient
          id={isBefore ? "cmp-bg-before" : "cmp-bg-after"}
          x1="0"
          y1="0"
          x2="1"
          y2="1"
        >
          <stop offset="0%" stopColor={isBefore ? "#1e1b2e" : "#0b172a"} />
          <stop offset="100%" stopColor={isBefore ? "#3b0a18" : "#0f2e2b"} />
        </linearGradient>
        <radialGradient id={isBefore ? "cmp-heat-spot" : "cmp-cool-spot"} cx="52%" cy="48%" r="36%">
          <stop
            offset="0%"
            stopColor={isBefore ? "#ef4444" : "#38bdf8"}
            stopOpacity="0.88"
          />
          <stop
            offset="55%"
            stopColor={isBefore ? "#f59e0b" : "#10b981"}
            stopOpacity="0.38"
          />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="640" height="340" fill={`url(#${isBefore ? "cmp-bg-before" : "cmp-bg-after"})`} />
      <rect width="640" height="340" fill={`url(#${isBefore ? "cmp-heat-spot" : "cmp-cool-spot"})`} />

      {/* Transformer housing silhouette */}
      <rect
        x="185"
        y="76"
        width="270"
        height="176"
        rx="14"
        fill="rgba(15,23,42,0.72)"
        stroke={isBefore ? "#fca5a5" : "#6ee7b7"}
        strokeWidth="2.5"
      />
      <circle
        cx="330"
        cy="160"
        r="52"
        fill="none"
        stroke={isBefore ? "#ef4444" : "#34d399"}
        strokeWidth="3"
        strokeDasharray={isBefore ? "6 4" : undefined}
      />

      {/* Oil leak droplet indicator on Before frame */}
      {isBefore ? (
        <path
          d="M330 220 C340 236, 344 252, 330 264 C316 252, 320 236, 330 220 Z"
          fill="#f59e0b"
          opacity="0.92"
        />
      ) : (
        <path
          d="M312 160 L325 174 L350 146"
          fill="none"
          stroke="#34d399"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      <text x="32" y="44" fill="#f8fafc" fontSize="16" fontWeight="700">
        {title}
      </text>
      <text x="32" y="68" fill="#cbd5e1" fontSize="12" fontFamily="monospace">
        {sha256 ? `SHA-256: ${sha256.slice(0, 20)}...` : "Synthetic Inspection Baseline"}
      </text>
      <text
        x="32"
        y="306"
        fill={isBefore ? "#fecaca" : "#a7f3d0"}
        fontSize="14"
        fontWeight="700"
      >
        {isBefore
          ? "BEFORE: 89 °C Thermal Hotspot & Valve Oil Seepage"
          : "AFTER: 42 °C Normal Operating Baseline & Sealed Valve"}
      </text>
    </svg>
  );
}

const SYNTHETIC_BEFORE: CompareCandidate = {
  id: "synthetic-before",
  label: "Before (Synthetic Hotspot — 89 °C & Oil Seepage)",
  caption: "Before: Thermal Hotspot (89 °C)",
  sha256: "b84f19a2e88c9012d4a5b609e771f23c91a8d2c3e4f5061728394a5b6c7d8e9f",
  variant: "before-hotspot",
};

const SYNTHETIC_AFTER: CompareCandidate = {
  id: "synthetic-after",
  label: "After (Synthetic Verified — 42 °C Sealed Baseline)",
  caption: "After: Sealed Baseline (42 °C)",
  sha256: "9c12e4770b33a91c8f11e5c28d77a90b41c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6",
  variant: "after-clear",
};

export function EvidenceCompareSlider({
  evidence,
  localPreviews = {},
}: EvidenceCompareSliderProps) {
  const imageItems = evidence.filter((item) => item.modality === "image");

  const candidates: CompareCandidate[] = [
    ...imageItems.map((item, idx) => ({
      id: item.id,
      label: `${item.original_filename} (${item.upload_status})`,
      caption: item.original_filename,
      sha256: item.sha256_hash,
      imageUrl: localPreviews[item.id] ?? localPreviews[item.original_filename],
      variant: (idx % 2 === 0 ? "before-hotspot" : "after-clear") as CompareCandidate["variant"],
    })),
    ...(imageItems.length < 2 ? [SYNTHETIC_BEFORE, SYNTHETIC_AFTER] : []),
  ];

  const [beforeId, setBeforeId] = useState<string>(candidates[0]?.id ?? SYNTHETIC_BEFORE.id);
  const [afterId, setAfterId] = useState<string>(
    candidates[1]?.id ?? SYNTHETIC_AFTER.id,
  );
  const [splitPct, setSplitPct] = useState<number>(50);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const beforeItem =
    candidates.find((c) => c.id === beforeId) ?? candidates[0] ?? SYNTHETIC_BEFORE;
  const afterItem =
    candidates.find((c) => c.id === afterId) ?? candidates[1] ?? SYNTHETIC_AFTER;

  const updateFromClientX = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = clampSplitPercentage(((clientX - rect.left) / rect.width) * 100);
    setSplitPct(pct);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  return (
    <div className="compare-slider-wrapper">
      <div className="form-grid" style={{ marginBottom: "0.75rem" }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="compare-before-select">Before Image</label>
          <select
            id="compare-before-select"
            className="select"
            value={beforeItem.id}
            onChange={(e) => setBeforeId(e.target.value)}
          >
            {candidates.map((c) => (
              <option key={`b-${c.id}`} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="compare-after-select">After Image</label>
          <select
            id="compare-after-select"
            className="select"
            value={afterItem.id}
            onChange={(e) => setAfterId(e.target.value)}
          >
            {candidates.map((c) => (
              <option key={`a-${c.id}`} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        ref={stageRef}
        className="compare-stage"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {/* Base Layer: After */}
        <div className="compare-layer">
          {afterItem.imageUrl ? (
            <img src={afterItem.imageUrl} alt={afterItem.label} className="compare-img" />
          ) : (
            <SyntheticInspectionPreview
              variant="after-clear"
              title={afterItem.caption}
              sha256={afterItem.sha256}
            />
          )}
          <span className="compare-corner-badge compare-badge-right">
            AFTER · {afterItem.caption}
          </span>
        </div>

        {/* Clipped Layer: Before */}
        <div
          className="compare-layer compare-layer-before"
          style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
        >
          {beforeItem.imageUrl ? (
            <img src={beforeItem.imageUrl} alt={beforeItem.label} className="compare-img" />
          ) : (
            <SyntheticInspectionPreview
              variant="before-hotspot"
              title={beforeItem.caption}
              sha256={beforeItem.sha256}
            />
          )}
          <span className="compare-corner-badge compare-badge-left">
            BEFORE · {beforeItem.caption}
          </span>
        </div>

        {/* Divider handle */}
        <div
          className="compare-divider"
          style={{ left: `${splitPct}%` }}
          aria-hidden="true"
        >
          <span className="compare-handle-knob">&harr;</span>
        </div>
      </div>

      <div className="compare-range-row">
        <label htmlFor="compare-split-range" className="muted">
          Split Position: <strong>{splitPct}%</strong>
        </label>
        <input
          id="compare-split-range"
          type="range"
          min={0}
          max={100}
          value={splitPct}
          aria-label="Before and after evidence comparison split percentage"
          className="compare-range-input"
          onChange={(e) => setSplitPct(clampSplitPercentage(Number(e.target.value)))}
        />
      </div>
    </div>
  );
}
