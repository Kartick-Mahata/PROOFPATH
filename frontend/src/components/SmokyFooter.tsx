import { useEffect, useRef, useState } from "react";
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

const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_position;
out vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_resolution;
uniform float u_time;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    value += amp * snoise(p);
    p = rot * p * 2.03;
    amp *= 0.5;
  }
  return value;
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.23);
  return fract(p.x * p.y);
}

float sparkGrid(vec2 p, float t, float scale, float densityCutoff, float speedMul) {
  vec2 sp = p * scale;
  sp.y -= t * speedMul;
  sp.x += sin(sp.y * 0.6 + t * 0.7) * 0.28;
  vec2 id = floor(sp);
  vec2 gv = fract(sp) - 0.5;
  float rnd = hash21(id);
  float spawn = smoothstep(densityCutoff, 0.995, rnd);
  vec2 offset = vec2(rnd - 0.5, fract(rnd * 23.17) - 0.5) * 0.56;
  float dist = length(gv - offset);
  float twinkle = 0.45 + 0.55 * sin(t * 3.8 + rnd * 29.0);
  float dotMask = smoothstep(0.16, 0.02, dist);
  return dotMask * spawn * twinkle;
}

void main() {
  vec2 uv = v_uv;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y);

  // Slow upward drift (~0.25x speed) anchored from bottom-center/right
  float t = u_time * 0.25;
  float anchorGlow = exp(-pow((uv.x - 0.62) * 1.45, 2.0));
  float verticalFade = (1.0 - smoothstep(0.18, 0.96, uv.y)) * smoothstep(0.0, 0.08, uv.y);
  float topEdgeFade = 1.0 - smoothstep(0.75, 1.0, uv.y);

  vec2 smokeCoord = vec2(p.x * 1.85, p.y * 2.15 - t * 1.35);
  float warp = fbm(smokeCoord + vec2(t * 0.35, -t * 0.45));
  float wisps = fbm(smokeCoord * 1.45 + vec2(warp * 0.75, -t * 0.85));
  float smokeDensity = clamp((wisps * 0.55 + 0.45) * (0.45 + 0.75 * anchorGlow) * verticalFade, 0.0, 1.0);

  // Deep base #05070e -> royal blue -> luminous cyan-blue [0.22, 0.44, 0.92]
  vec3 baseColor = vec3(0.0196, 0.0275, 0.0549);
  vec3 deepRoyal = vec3(0.07, 0.16, 0.42);
  vec3 cyanBlue = vec3(0.22, 0.44, 0.92);

  vec3 smokeColor = mix(deepRoyal, cyanBlue, smoothstep(0.22, 0.78, smokeDensity));
  vec3 color = mix(baseColor, smokeColor, smokeDensity * 0.72 * topEdgeFade);

  // 2 procedural hash spark grids (#cbdfff ice-white & #4f8aff blue embers)
  float sparkFade = (1.0 - smoothstep(0.45, 0.98, uv.y)) * (0.35 + 0.65 * anchorGlow);
  float farSparks = sparkGrid(p + vec2(warp * 0.08, 0.0), u_time * 0.25, 18.0, 0.86, 1.05) * sparkFade;
  float nearSparks = sparkGrid(p + vec2(-warp * 0.12, 3.7), u_time * 0.25, 11.5, 0.90, 1.45) * sparkFade;

  vec3 emberBlue = vec3(0.310, 0.541, 1.0);
  vec3 iceWhite = vec3(0.796, 0.875, 1.0);
  color += emberBlue * farSparks * 0.85 + iceWhite * nearSparks * 1.15;

  float alpha = clamp(0.92 * topEdgeFade + smokeDensity * 0.45, 0.0, 1.0);
  outColor = vec4(color, alpha);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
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
  const footerRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [domDark, setDomDark] = useState<boolean>(readDomDarkTheme);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [showPolicyNote, setShowPolicyNote] = useState(false);

  const isDarkMode = theme !== undefined ? theme === "dark" : domDark;
  const apiDocsUrl = getApiDocsUrl();

  useEffect(() => {
    if (theme !== undefined || typeof MutationObserver === "undefined" || typeof document === "undefined") {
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

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!isDarkMode) {
      return;
    }

    const canvas = canvasRef.current;
    const footerEl = footerRef.current;
    if (!canvas || !footerEl) {
      return;
    }

    let rafId: number | null = null;
    let inViewport = true;

    const resizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = footerEl.clientWidth || 1000;
      const height = footerEl.clientHeight || 460;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      return { width, height, dpr };
    };

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
      const program = vs && fs ? gl.createProgram() : null;

      if (vs && fs && program) {
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);

        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
          const vao = gl.createVertexArray();
          const buffer = gl.createBuffer();
          if (vao && buffer) {
            gl.bindVertexArray(vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(
              gl.ARRAY_BUFFER,
              new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
              gl.STATIC_DRAW,
            );
            const posLoc = gl.getAttribLocation(program, "a_position");
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

            const uRes = gl.getUniformLocation(program, "u_resolution");
            const uTime = gl.getUniformLocation(program, "u_time");

            const syncGlViewport = () => {
              resizeCanvas();
              gl.viewport(0, 0, canvas.width, canvas.height);
            };
            syncGlViewport();

            const resizeObserver =
              typeof ResizeObserver !== "undefined"
                ? new ResizeObserver(() => syncGlViewport())
                : null;
            resizeObserver?.observe(footerEl);

            const drawGlFrame = (elapsedSec: number) => {
              gl.clearColor(0.0196, 0.0275, 0.0549, 1.0);
              gl.clear(gl.COLOR_BUFFER_BIT);
              gl.useProgram(program);
              gl.bindVertexArray(vao);
              gl.uniform2f(uRes, footerEl.clientWidth || 1000, footerEl.clientHeight || 460);
              gl.uniform1f(uTime, elapsedSec);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            };

            const startMs = performance.now();
            const tick = (nowMs: number) => {
              rafId = null;
              if (document.hidden || !inViewport || reducedMotion) {
                return;
              }
              drawGlFrame((nowMs - startMs) / 1000);
              rafId = window.requestAnimationFrame(tick);
            };

            const schedule = () => {
              if (rafId === null && !document.hidden && inViewport && !reducedMotion) {
                rafId = window.requestAnimationFrame(tick);
              }
            };

            const io =
              typeof IntersectionObserver !== "undefined"
                ? new IntersectionObserver(
                    (entries) => {
                      inViewport = entries[0]?.isIntersecting ?? true;
                      if (inViewport) schedule();
                    },
                    { threshold: 0.01 },
                  )
                : null;
            io?.observe(footerEl);

            const onVis = () => {
              if (document.hidden && rafId !== null) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
              } else if (!document.hidden) {
                schedule();
              }
            };
            document.addEventListener("visibilitychange", onVis);

            if (reducedMotion) {
              drawGlFrame(2.5);
            } else {
              schedule();
            }

            return () => {
              if (rafId !== null) window.cancelAnimationFrame(rafId);
              document.removeEventListener("visibilitychange", onVis);
              resizeObserver?.disconnect();
              io?.disconnect();
              gl.deleteBuffer(buffer);
              gl.deleteVertexArray(vao);
              gl.deleteProgram(program);
              gl.deleteShader(vs);
              gl.deleteShader(fs);
            };
          }
        }
        gl.deleteProgram(program);
      }
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
    }

    // 2D Canvas atmospheric fallback when WebGL2 is unavailable (Dark mode only)
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const particles = Array.from({ length: 34 }, (_, idx) => ({
      xFrac: ((idx * 37) % 100) / 100,
      yFrac: ((idx * 53) % 100) / 100,
      radius: idx % 3 === 0 ? 1.8 : 1.1,
      speed: 0.04 + (idx % 5) * 0.018,
      color: idx % 2 === 0 ? "#cbdfff" : "#4f8aff",
    }));

    const draw2D = (elapsedSec: number) => {
      const { width, height, dpr } = resizeCanvas();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#05070e";
      ctx.fillRect(0, 0, width, height);

      const smokeGrad = ctx.createRadialGradient(
        width * 0.62,
        height * 0.95,
        24,
        width * 0.62,
        height * 0.78,
        Math.max(width * 0.55, 340),
      );
      smokeGrad.addColorStop(0, "rgba(56, 112, 235, 0.42)");
      smokeGrad.addColorStop(0.55, "rgba(22, 52, 132, 0.18)");
      smokeGrad.addColorStop(1, "rgba(5, 7, 14, 0)");
      ctx.fillStyle = smokeGrad;
      ctx.fillRect(0, 0, width, height);

      for (const p of particles) {
        const y = ((p.yFrac - elapsedSec * p.speed) % 1 + 1) % 1;
        const x = p.xFrac + Math.sin(elapsedSec * 0.6 + p.yFrac * 12) * 0.015;
        ctx.globalAlpha = (1 - y) * 0.7;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(x * width, y * height, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const start2dMs = performance.now();
    const tick2D = (nowMs: number) => {
      rafId = null;
      if (document.hidden || !inViewport || reducedMotion) {
        return;
      }
      draw2D((nowMs - start2dMs) / 1000);
      rafId = window.requestAnimationFrame(tick2D);
    };

    const schedule2D = () => {
      if (rafId === null && !document.hidden && inViewport && !reducedMotion) {
        rafId = window.requestAnimationFrame(tick2D);
      }
    };

    const io2d =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              inViewport = entries[0]?.isIntersecting ?? true;
              if (inViewport) schedule2D();
            },
            { threshold: 0.01 },
          )
        : null;
    io2d?.observe(footerEl);

    const onVis2d = () => {
      if (document.hidden && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      } else if (!document.hidden) {
        schedule2D();
      }
    };
    document.addEventListener("visibilitychange", onVis2d);

    if (reducedMotion) {
      draw2D(2.0);
    } else {
      schedule2D();
    }

    const ro2d =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => draw2D((performance.now() - start2dMs) / 1000))
        : null;
    ro2d?.observe(footerEl);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVis2d);
      io2d?.disconnect();
      ro2d?.disconnect();
    };
  }, [isDarkMode, reducedMotion]);

  return (
    <footer
      ref={footerRef}
      className={`smoky-footer ${isDarkMode ? "smoky-footer-dark" : "smoky-footer-light"}`}
      data-footer-theme={isDarkMode ? "dark" : "light"}
      aria-label="PROOFPATH platform footer"
    >
      {isDarkMode ? (
        <>
          <canvas
            ref={canvasRef}
            className="smoky-footer-canvas"
            aria-hidden="true"
          />
          <div className="smoky-footer-top-blend" aria-hidden="true" />
        </>
      ) : null}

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
          <span>
            &copy; 2026 PROOFPATH. Built for hackathon demonstration with synthetic data only.
          </span>
          <span>Local-First • No External AI Uploads</span>
        </div>
      </div>
    </footer>
  );
}
