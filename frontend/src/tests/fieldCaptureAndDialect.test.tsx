import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CAMERA_SOURCE_URI,
  DIALECT_SAMPLE_PHRASES,
  EvidenceTab,
  LANGUAGE_PROFILE_OPTIONS,
  speechLangForProfile,
  supportsLiveCameraCapture,
} from "../components/EvidenceTab";
import {
  createWavFileFromChunks,
  downsampleTo16kHz,
  encodePcm16MonoWav,
} from "../utils/audioWav";

describe("Pure TypeScript 16kHz mono PCM WAV audio encoder", () => {
  it("writes valid RIFF/WAVE PCM 16kHz mono header and resamples from 48kHz", () => {
    const input48k = new Float32Array(4800).fill(0.25);
    const downsampled = downsampleTo16kHz(input48k, 48000, 16000);
    expect(downsampled.length).toBe(1600);

    const wavBytes = encodePcm16MonoWav(downsampled, 16000);
    const view = new DataView(wavBytes.buffer);
    const ascii = (offset: number, length: number) =>
      String.fromCharCode(...wavBytes.slice(offset, offset + length));

    expect(ascii(0, 4)).toBe("RIFF");
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // 16kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(1600 * 2);

    const file = createWavFileFromChunks([input48k], 48000, "test_voice.wav");
    expect(file.name).toBe("test_voice.wav");
    expect(file.type).toBe("audio/wav");
    expect(file.size).toBe(44 + 1600 * 2);
  });
});

describe("EvidenceTab Field Capture (Camera & Voice) and Dialect profiles", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders Field Capture bar with Open Camera, Voice Mic & Dialect, and fallback capture input", () => {
    const html = renderToStaticMarkup(
      <EvidenceTab
        evidence={[]}
        requirements={[]}
        canUploadEvidence={true}
        canVerifyIntegrity={true}
        canExtractClaims={true}
        busy={false}
        lastVerifyResult={null}
        lastExtractResult={null}
        onUploadEvidence={vi.fn(async () => true)}
        onVerifyEvidence={vi.fn(async () => undefined)}
        onExtractEvidence={vi.fn(async () => undefined)}
        onDecodeDialect={vi.fn()}
      />,
    );

    expect(html).toContain("Field Capture (Camera &amp; Voice):");
    expect(html).toContain(">Open Camera<");
    expect(html).toContain(">Voice Mic &amp; Dialect<");
    expect(html).toContain('accept="image/*"');
    expect(html).toContain('capture="environment"');
    expect(DEFAULT_CAMERA_SOURCE_URI).toBe("field-camera://live-capture");
  });

  it("exposes Purulia / Bankura Rarh Bengali, Standard Bengali, Hindi, and English profiles and sample phrases", () => {
    const values = LANGUAGE_PROFILE_OPTIONS.map((o) => o.value);
    expect(values).toEqual(["bn-rarh", "bn-IN", "hi-IN", "en-IN"]);
    expect(LANGUAGE_PROFILE_OPTIONS[0].label).toContain("Purulia / Bankura");
    expect(speechLangForProfile("bn-rarh")).toBe("bn-IN");
    expect(speechLangForProfile("hi-IN")).toBe("hi-IN");
    expect(DIALECT_SAMPLE_PHRASES.length).toBeGreaterThanOrEqual(2);
    expect(DIALECT_SAMPLE_PHRASES[0].text).toContain("গরম হইছে");
  });

  it("detects navigator.mediaDevices.getUserMedia availability cleanly for camera fallback", () => {
    expect(supportsLiveCameraCapture()).toBe(false);
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: vi.fn() },
    });
    expect(supportsLiveCameraCapture()).toBe(true);
  });
});
