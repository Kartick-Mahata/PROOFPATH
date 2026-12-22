import { type ReactNode, useEffect, useRef, useState } from "react";

export interface FlameWrapOptions {
  color?: [number, number, number];
  intensity?: number;
  height?: number;
  spread?: number;
  radius?: number;
  speed?: number;
  scale?: number;
  turbulence?: number;
  turbulenceScale?: number;
  turbulenceReach?: number;
  sparks?: number;
  sparkSize?: number;
  sparkDensity?: number;
  sparkSpeed?: number;
  rim?: number;
  melt?: number;
  distortion?: number;
  smoke?: number;
  ember?: number;
  scorch?: number;
}

export interface FlameWrapProps extends FlameWrapOptions {
  children: ReactNode;
  activeIntensity?: number;
  className?: string;
}

export const DEFAULT_FLAME_OPTIONS: Required<FlameWrapOptions> = {
  color: [0.42, 0.54, 0.96],
  intensity: 0.6,
  height: 170,
  spread: 10,
  radius: 40,
  speed: 0.28,
  scale: 0.75,
  turbulence: 0.5,
  turbulenceScale: 0.5,
  turbulenceReach: 25,
  sparks: 1.5,
  sparkSize: 0.35,
  sparkDensity: 1.0,
  sparkSpeed: 1.0,
  rim: 2.2,
  melt: 4.0,
  distortion: 8,
  smoke: 1.2,
  ember: 1.8,
  scorch: 0.0,
};

type RenderMode = "html-in-canvas" | "webgl2-overlay" | "plain-fallback";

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
uniform vec2 u_cardOrigin;
uniform vec2 u_cardSize;
uniform float u_time;
uniform vec3 u_color;
uniform float u_intensity;
uniform float u_height;
uniform float u_spread;
uniform float u_radius;
uniform float u_speed;
uniform float u_scale;
uniform float u_turbulence;
uniform float u_turbulenceScale;
uniform float u_turbulenceReach;
uniform float u_sparks;
uniform float u_sparkSize;
uniform float u_sparkDensity;
uniform float u_sparkSpeed;
uniform float u_rim;
uniform float u_melt;
uniform float u_distortion;
uniform float u_smoke;
uniform float u_ember;
uniform float u_scorch;
uniform float u_hasDomTex;
uniform sampler2D u_domTex;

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
    p = rot * p * 2.05;
    amp *= 0.5;
  }
  return value;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float sparkField(vec2 p, float t) {
  float scale = 0.055 * max(0.35, u_sparkDensity);
  vec2 sp = p * scale;
  sp.y += t * 2.1 * u_sparkSpeed;
  sp.x += sin(sp.y * 0.65 + t) * 0.35;
  vec2 gv = fract(sp) - 0.5;
  vec2 id = floor(sp);
  float rnd = hash21(id);
  float active = smoothstep(0.68, 0.96, rnd);
  vec2 jitter = vec2(rnd - 0.5, fract(rnd * 19.37) - 0.5) * 0.58;
  float dist = length(gv - jitter);
  float sizePx = max(0.05, u_sparkSize * 0.24);
  float dotMask = smoothstep(sizePx, sizePx * 0.12, dist);
  float flicker = 0.55 + 0.45 * sin(t * 7.5 + rnd * 31.4);
  return dotMask * active * flicker;
}

void main() {
  // Top-left origin pixel coordinates for natural layout alignment
  vec2 fragPx = vec2(v_uv.x * u_resolution.x, (1.0 - v_uv.y) * u_resolution.y);
  vec2 cardCenter = u_cardOrigin + u_cardSize * 0.5;
  vec2 rel = fragPx - cardCenter;
  vec2 halfSize = u_cardSize * 0.5;

  float baseSdf = sdRoundedBox(rel, halfSize, u_radius);

  float t = u_time * max(0.05, u_speed);
  vec2 flowUv = rel * (0.013 / max(0.25, u_scale));
  flowUv.y += t * 3.1;

  float turbSample = fbm(flowUv * (0.85 * max(0.2, u_turbulenceScale)) + vec2(0.0, t * 1.4));
  float shimmer = snoise(flowUv * 1.9 + vec2(t * 1.7, t * 2.6)) * u_distortion;

  // Buoyancy weights upward flame growth above top edge and hugs corners smoothly
  float aboveTop = smoothstep(halfSize.y * 0.65, -halfSize.y - u_height, rel.y);
  float topBias = mix(0.22, 1.0, clamp(-rel.y / max(1.0, halfSize.y), 0.0, 1.0));
  float reach = mix(u_spread, u_height, clamp((-rel.y - halfSize.y * 0.1) / max(1.0, halfSize.y * 0.9), 0.0, 1.0));
  reach += max(0.0, u_turbulenceReach) * clamp(turbSample * u_turbulence, -0.45, 1.0);

  float meltEdge = baseSdf + turbSample * u_melt + shimmer * 0.18;

  // Rim & inner ember hug the 40px rounded border
  float rimBand = exp(-abs(meltEdge) / max(1.2, u_rim * 2.2));
  float emberGlow = exp(-max(0.0, abs(baseSdf)) / max(1.5, u_ember * 3.0)) * (0.55 + 0.45 * turbSample);
  float innerBleed = smoothstep(-10.0, 2.0, baseSdf) * smoothstep(8.0, -2.0, baseSdf);

  // Outer flame envelope
  float outerDist = max(0.0, meltEdge);
  float flameNoise = fbm(flowUv + vec2(turbSample * u_turbulence, t * 1.9));
  float flameShape = smoothstep(reach, 0.0, outerDist + (flameNoise * 0.5 + 0.25) * reach * 0.62);
  flameShape *= step(0.0, baseSdf + u_melt * 0.9);
  flameShape *= mix(0.35, 1.15, topBias);

  // Smoke layer extending above flames
  float smokeFade = smoothstep(reach * 1.55, 0.0, max(0.0, baseSdf)) * aboveTop;
  float smokeNoise = smoothstep(0.05, 0.72, fbm(flowUv * 0.65 + vec2(1.7, t * 0.85)));
  float smokeAlpha = smokeFade * smokeNoise * u_smoke * 0.14 * u_intensity;

  // Sparks rising predominantly along and above the top/side rims
  float sparkZone = smoothstep(reach * 1.35 + 32.0, 0.0, outerDist) * step(-2.0, baseSdf) * mix(0.25, 1.0, topBias);
  float sparks = sparkField(rel + vec2(shimmer * 0.4, 0.0), u_time * u_speed * 2.0) * sparkZone * u_sparks;

  // Rich crimson-to-periwinkle flame palette driven by u_color
  vec3 outerTint = mix(vec3(0.48, 0.14, 0.26), u_color, 0.62);
  vec3 midTint = mix(u_color, vec3(0.68, 0.77, 1.0), 0.48);
  vec3 coreTint = vec3(0.92, 0.95, 1.0);

  float heat = clamp(flameShape * 1.15 + rimBand * 0.65, 0.0, 1.0) * u_intensity;
  vec3 flameRgb = mix(outerTint, midTint, smoothstep(0.18, 0.62, heat));
  flameRgb = mix(flameRgb, coreTint, smoothstep(0.65, 0.98, heat));

  vec3 emberRgb = mix(vec3(0.65, 0.22, 0.34), u_color * 1.25, 0.55) * emberGlow * innerBleed * u_intensity;
  vec3 rimRgb = midTint * rimBand * 0.52 * u_intensity;
  vec3 sparkRgb = mix(midTint, coreTint, 0.7) * sparks * u_intensity;
  vec3 smokeRgb = vec3(0.14, 0.13, 0.24) * smokeAlpha;
  vec3 scorchRgb = vec3(0.03, 0.02, 0.05) * innerBleed * u_scorch;

  vec3 totalRgb = flameRgb * flameShape * u_intensity + emberRgb + rimRgb + sparkRgb + smokeRgb - scorchRgb;
  float totalAlpha = clamp(
    flameShape * 0.85 * u_intensity +
      rimBand * 0.45 * u_intensity +
      emberGlow * innerBleed * 0.45 * u_intensity +
      sparks * 0.9 * u_intensity +
      smokeAlpha,
    0.0,
    1.0
  );

  // Keep card interior crystal clean when running as overlay fallback
  if (baseSdf < -2.0 && u_hasDomTex < 0.5) {
    float interiorMask = smoothstep(-8.0, -1.5, baseSdf);
    totalAlpha *= interiorMask * 0.5;
    totalRgb *= interiorMask * 0.5;
  }

  // Experimental html-in-canvas live element texture composite if provided
  if (u_hasDomTex > 0.5 && baseSdf < 0.0) {
    vec2 domUv = (fragPx - u_cardOrigin) / max(u_cardSize, vec2(1.0));
    vec2 shimmerOffset = vec2(shimmer, turbSample * u_melt) * (0.0012 * innerBleed * u_intensity);
    vec4 domSample = texture(u_domTex, clamp(domUv + shimmerOffset, 0.0, 1.0));
    totalRgb = mix(domSample.rgb, domSample.rgb + totalRgb, 0.85);
    totalAlpha = max(domSample.a, totalAlpha);
  }

  outColor = vec4(max(totalRgb, 0.0), totalAlpha);
}
`;

export function supportsExperimentalHtmlInCanvas(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (/android/i.test(navigator.userAgent)) {
    return false;
  }
  const proto = window.HTMLCanvasElement?.prototype as
    | (HTMLCanvasElement & { requestPaint?: unknown })
    | undefined;
  const glProto = window.WebGL2RenderingContext?.prototype as
    | (WebGL2RenderingContext & { texElementImage2D?: unknown })
    | undefined;
  return Boolean(proto?.requestPaint && glProto?.texElementImage2D);
}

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

export function FlameWrap({
  children,
  activeIntensity,
  className,
  ...optionOverrides
}: FlameWrapProps) {
  const options: Required<FlameWrapOptions> = {
    ...DEFAULT_FLAME_OPTIONS,
    ...optionOverrides,
  };

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [renderMode, setRenderMode] = useState<RenderMode>("webgl2-overlay");
  const [reducedMotion, setReducedMotion] = useState(false);

  const targetIntensityRef = useRef<number>(activeIntensity ?? options.intensity);
  const currentIntensityRef = useRef<number>(activeIntensity ?? options.intensity);
  const optionsRef = useRef<Required<FlameWrapOptions>>(options);

  optionsRef.current = options;
  targetIntensityRef.current = activeIntensity ?? options.intensity;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      return;
    }
    const canvas = canvasRef.current;
    const cardEl = cardRef.current;
    const wrapperEl = wrapperRef.current;
    if (!canvas || !cardEl || !wrapperEl) {
      return;
    }

    const useHtmlInCanvas = supportsExperimentalHtmlInCanvas();
    const chosenMode: RenderMode = useHtmlInCanvas
      ? "html-in-canvas"
      : "webgl2-overlay";

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });
    if (!gl) {
      setRenderMode("plain-fallback");
      return;
    }
    setRenderMode(chosenMode);

    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragmentShader = compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      FRAGMENT_SHADER_SOURCE,
    );
    if (!vertexShader || !fragmentShader) {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
      setRenderMode("plain-fallback");
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      setRenderMode("plain-fallback");
      return;
    }
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      setRenderMode("plain-fallback");
      return;
    }

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !buffer) {
      if (vao) gl.deleteVertexArray(vao);
      if (buffer) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      setRenderMode("plain-fallback");
      return;
    }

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

    const domTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, domTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const uniforms = {
      resolution: gl.getUniformLocation(program, "u_resolution"),
      cardOrigin: gl.getUniformLocation(program, "u_cardOrigin"),
      cardSize: gl.getUniformLocation(program, "u_cardSize"),
      time: gl.getUniformLocation(program, "u_time"),
      color: gl.getUniformLocation(program, "u_color"),
      intensity: gl.getUniformLocation(program, "u_intensity"),
      height: gl.getUniformLocation(program, "u_height"),
      spread: gl.getUniformLocation(program, "u_spread"),
      radius: gl.getUniformLocation(program, "u_radius"),
      speed: gl.getUniformLocation(program, "u_speed"),
      scale: gl.getUniformLocation(program, "u_scale"),
      turbulence: gl.getUniformLocation(program, "u_turbulence"),
      turbulenceScale: gl.getUniformLocation(program, "u_turbulenceScale"),
      turbulenceReach: gl.getUniformLocation(program, "u_turbulenceReach"),
      sparks: gl.getUniformLocation(program, "u_sparks"),
      sparkSize: gl.getUniformLocation(program, "u_sparkSize"),
      sparkDensity: gl.getUniformLocation(program, "u_sparkDensity"),
      sparkSpeed: gl.getUniformLocation(program, "u_sparkSpeed"),
      rim: gl.getUniformLocation(program, "u_rim"),
      melt: gl.getUniformLocation(program, "u_melt"),
      distortion: gl.getUniformLocation(program, "u_distortion"),
      smoke: gl.getUniformLocation(program, "u_smoke"),
      ember: gl.getUniformLocation(program, "u_ember"),
      scorch: gl.getUniformLocation(program, "u_scorch"),
      hasDomTex: gl.getUniformLocation(program, "u_hasDomTex"),
      domTex: gl.getUniformLocation(program, "u_domTex"),
    };

    const padX = Math.max(76, optionsRef.current.spread + 68);
    const padTop = Math.max(210, optionsRef.current.height + 50);
    const padBottom = 64;

    let cardWidth = cardEl.offsetWidth || 360;
    let cardHeight = cardEl.offsetHeight || 460;

    const syncCanvasGeometry = () => {
      cardWidth = cardEl.offsetWidth || 360;
      cardHeight = cardEl.offsetHeight || 460;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = cardWidth + padX * 2;
      const cssH = cardHeight + padTop + padBottom;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      canvas.style.left = `${-padX}px`;
      canvas.style.top = `${-padTop}px`;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    syncCanvasGeometry();

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            syncCanvasGeometry();
          })
        : null;
    resizeObserver?.observe(cardEl);

    let inViewport = true;
    const intersectionObserver =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              inViewport = entries[0]?.isIntersecting ?? true;
              if (inViewport && !document.hidden) {
                scheduleNextFrame();
              }
            },
            { threshold: 0.01 },
          )
        : null;
    intersectionObserver?.observe(wrapperEl);

    let rafId: number | null = null;
    let startMs = performance.now();
    let lastMs = startMs;

    const renderFrame = (nowMs: number) => {
      rafId = null;
      if (document.hidden || !inViewport) {
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const elapsed = (nowMs - startMs) / 1000;

      // Smoothly ease flame intensity toward interactive target (0.6 <-> 1.05)
      const target = targetIntensityRef.current;
      const current = currentIntensityRef.current;
      const easeFactor = 1 - Math.exp(-dt * 6.5);
      currentIntensityRef.current = current + (target - current) * easeFactor;

      const opts = optionsRef.current;
      const cssW = cardWidth + padX * 2;
      const cssH = cardHeight + padTop + padBottom;

      let hasDomTex = 0.0;
      if (useHtmlInCanvas && domTexture) {
        try {
          const glWithDom = gl as WebGL2RenderingContext & {
            texElementImage2D?: (
              target: number,
              level: number,
              internalformat: number,
              format: number,
              type: number,
              element: Element,
            ) => void;
          };
          if (glWithDom.texElementImage2D) {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, domTexture);
            glWithDom.texElementImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              cardEl,
            );
            hasDomTex = 1.0;
          }
        } catch {
          hasDomTex = 0.0;
        }
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(program);
      gl.bindVertexArray(vao);

      gl.uniform2f(uniforms.resolution, cssW, cssH);
      gl.uniform2f(uniforms.cardOrigin, padX, padTop);
      gl.uniform2f(uniforms.cardSize, cardWidth, cardHeight);
      gl.uniform1f(uniforms.time, elapsed);
      gl.uniform3f(uniforms.color, opts.color[0], opts.color[1], opts.color[2]);
      gl.uniform1f(uniforms.intensity, currentIntensityRef.current);
      gl.uniform1f(uniforms.height, opts.height);
      gl.uniform1f(uniforms.spread, opts.spread);
      gl.uniform1f(uniforms.radius, opts.radius);
      gl.uniform1f(uniforms.speed, opts.speed);
      gl.uniform1f(uniforms.scale, opts.scale);
      gl.uniform1f(uniforms.turbulence, opts.turbulence);
      gl.uniform1f(uniforms.turbulenceScale, opts.turbulenceScale);
      gl.uniform1f(uniforms.turbulenceReach, opts.turbulenceReach);
      gl.uniform1f(uniforms.sparks, opts.sparks);
      gl.uniform1f(uniforms.sparkSize, opts.sparkSize);
      gl.uniform1f(uniforms.sparkDensity, opts.sparkDensity);
      gl.uniform1f(uniforms.sparkSpeed, opts.sparkSpeed);
      gl.uniform1f(uniforms.rim, opts.rim);
      gl.uniform1f(uniforms.melt, opts.melt);
      gl.uniform1f(uniforms.distortion, opts.distortion);
      gl.uniform1f(uniforms.smoke, opts.smoke);
      gl.uniform1f(uniforms.ember, opts.ember);
      gl.uniform1f(uniforms.scorch, opts.scorch);
      gl.uniform1f(uniforms.hasDomTex, hasDomTex);
      gl.uniform1i(uniforms.domTex, 0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      scheduleNextFrame();
    };

    const scheduleNextFrame = () => {
      if (rafId === null && !document.hidden && inViewport) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        lastMs = performance.now();
        scheduleNextFrame();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    scheduleNextFrame();

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      document.removeEventListener("visibilitychange", handleVisibility);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      if (domTexture) {
        gl.deleteTexture(domTexture);
      }
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
    };
  }, [reducedMotion]);

  const showCanvas = !reducedMotion && renderMode !== "plain-fallback";

  return (
    <div
      ref={wrapperRef}
      className={`flame-wrap ${className ?? ""}`.trim()}
      data-flame-mode={reducedMotion ? "reduced-motion" : renderMode}
    >
      {showCanvas ? (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="flame-wrap-canvas"
          style={{
            position: "absolute",
            pointerEvents: "none",
            zIndex: renderMode === "html-in-canvas" ? 2 : 0,
          }}
        />
      ) : null}

      <div
        ref={cardRef}
        className="flame-wrap-content"
        style={{ position: "relative", zIndex: 1 }}
      >
        {children}
      </div>
    </div>
  );
}
