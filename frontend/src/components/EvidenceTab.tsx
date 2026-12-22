import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type {
  DialectDecodeRequest,
  DialectDecodeResponse,
  EvidenceExtractionResponse,
  EvidenceItem,
  EvidenceVerifyResponse,
  LanguageProfile,
  RequirementItem,
} from "../types/api";
import { createWavFileFromChunks } from "../utils/audioWav";
import {
  enqueueOfflineEvidence,
  listQueuedEvidence,
  type QueuedEvidenceItem,
  queuedItemToFile,
  removeQueuedEvidence,
  updateQueuedEvidenceStatus,
} from "../utils/offlineQueue";
import { EvidenceCompareSlider } from "./EvidenceCompareSlider";

export const DEFAULT_CAMERA_SOURCE_URI = "field-camera://live-capture";

export const LANGUAGE_PROFILE_OPTIONS: ReadonlyArray<{
  value: LanguageProfile;
  label: string;
}> = [
  { value: "bn-rarh", label: "Purulia / Bankura বাংলা (রাঢ়ি)" },
  { value: "bn-IN", label: "Standard বাংলা (bn-IN)" },
  { value: "hi-IN", label: "हिन्दी (hi-IN)" },
  { value: "en-IN", label: "English (en-IN)" },
];

export const DIALECT_SAMPLE_PHRASES: ReadonlyArray<{
  label: string;
  profile: LanguageProfile;
  text: string;
}> = [
  {
    label: "Purulia: Heat 89°C + Oil Leak",
    profile: "bn-rarh",
    text: "হামার ট্রান্সফরমারটা খুব গরম হইছে, ৮৯ ডিগ্রি সেলসিয়াস, আর তেল চুঁইছে",
  },
  {
    label: "Purulia: Smoke + Power Cutoff",
    profile: "bn-rarh",
    text: "মেশিন থেকে ধোঁয়া বাইর হইছে, বিপদ আছে, এখনই কারেন্ট কাটো",
  },
  {
    label: "Purulia: Work Completed",
    profile: "bn-rarh",
    text: "হামাদের কাজ সারা হই গেছে, এখন কোনো গড়বড় নাই",
  },
];

export function speechLangForProfile(profile: LanguageProfile): string {
  if (profile === "bn-rarh") {
    return "bn-IN";
  }
  return profile;
}

export function supportsLiveCameraCapture(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices !== "undefined" &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

interface BrowserSpeechAlternative {
  transcript: string;
}

interface BrowserSpeechResult {
  isFinal: boolean;
  0?: BrowserSpeechAlternative;
}

interface BrowserSpeechEvent {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechResult>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

interface EvidenceTabProps {
  caseId?: string;
  evidence: EvidenceItem[];
  requirements: RequirementItem[];
  canUploadEvidence: boolean;
  canVerifyIntegrity: boolean;
  canExtractClaims: boolean;
  busy: boolean;
  lastVerifyResult: EvidenceVerifyResponse | null;
  lastExtractResult: EvidenceExtractionResponse | null;
  onUploadEvidence: (params: {
    file: File;
    sourceUri?: string;
    requirementId?: string;
  }) => Promise<boolean>;
  onVerifyEvidence: (evidenceId: string) => Promise<void>;
  onExtractEvidence: (evidenceId: string) => Promise<void>;
  onDecodeDialect?: (payload: DialectDecodeRequest) => Promise<DialectDecodeResponse>;
}

function statusPillClass(status: EvidenceItem["upload_status"]): string {
  if (status === "quarantined" || status === "failed") {
    return "pill-danger";
  }
  if (status === "processed" || status === "verified") {
    return "pill-success";
  }
  return "pill-warning";
}

function urgencyPillClass(urgency: DialectDecodeResponse["signals"]["urgency"]): string {
  if (urgency === "critical") {
    return "pill-danger";
  }
  if (urgency === "warning") {
    return "pill-warning";
  }
  return "pill-success";
}

export function EvidenceTab({
  caseId = "default-case",
  evidence,
  requirements,
  canUploadEvidence,
  canVerifyIntegrity,
  canExtractClaims,
  busy,
  lastVerifyResult,
  lastExtractResult,
  onUploadEvidence,
  onVerifyEvidence,
  onExtractEvidence,
  onDecodeDialect,
}: EvidenceTabProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceUri, setSourceUri] = useState("");
  const [requirementId, setRequirementId] = useState("");

  // Online / Offline & Offline Evidence Queue state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
      ? navigator.onLine
      : true,
  );
  const [queuedItems, setQueuedItems] = useState<QueuedEvidenceItem[]>([]);
  const [queueBusy, setQueueBusy] = useState(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);

  // Before/After Compare collapsible & local image preview map
  const [compareOpen, setCompareOpen] = useState(false);
  const [localPreviews, setLocalPreviews] = useState<Record<string, string>>({});
  const objectUrlsRef = useRef<string[]>([]);

  // Live Camera state
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraStreaming, setCameraStreaming] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);

  // Voice Mic & Dialect Decoder state
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [languageProfile, setLanguageProfile] = useState<LanguageProfile>("bn-rarh");
  const [recordingMic, setRecordingMic] = useState(false);
  const [micStatus, setMicStatus] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [recordedWavFile, setRecordedWavFile] = useState<File | null>(null);
  const [decodeBusy, setDecodeBusy] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodeResult, setDecodeResult] = useState<DialectDecodeResponse | null>(null);

  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const audioChunksRef = useRef<Float32Array[]>([]);
  const sampleRateRef = useRef<number>(16000);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraStreaming(false);
  }, []);

  const stopMicCapture = useCallback((finalizeWav: boolean) => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // Ignore stop errors if already ended.
      }
      speechRecRef.current = null;
    }
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    setRecordingMic(false);

    if (finalizeWav && audioChunksRef.current.length > 0) {
      const wavFile = createWavFileFromChunks(
        audioChunksRef.current,
        sampleRateRef.current,
        `field_voice_${languageProfile}_${Date.now()}.wav`,
      );
      setRecordedWavFile(wavFile);
      setMicStatus(`Captured 16kHz mono WAV (${wavFile.size} bytes).`);
    }
  }, [languageProfile]);

  const refreshQueue = useCallback(async () => {
    const items = await listQueuedEvidence(caseId);
    setQueuedItems(items);
  }, [caseId]);

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      stopCameraStream();
      stopMicCapture(false);
      urls.forEach((u) => {
        if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(u);
        }
      });
    };
  }, [stopCameraStream, stopMicCapture]);

  const registerLocalImagePreview = useCallback((file: File) => {
    if (
      file.type.startsWith("image/") &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      const previewUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(previewUrl);
      setLocalPreviews((prev) => ({ ...prev, [file.name]: previewUrl }));
    }
  }, []);

  async function handleOpenCamera(): Promise<void> {
    setCameraError(null);
    setCameraModalOpen(true);

    if (!supportsLiveCameraCapture()) {
      setCameraError(
        "Live getUserMedia camera is unavailable in this browser. Use device capture fallback below.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setCameraStreaming(true);
    } catch (err) {
      stopCameraStream();
      setCameraError(
        err instanceof Error
          ? `Camera access blocked (${err.message}). Use device capture fallback below.`
          : "Camera unavailable. Use device capture fallback below.",
      );
    }
  }

  function handleCapturePhoto(): void {
    const video = videoRef.current;
    if (!video || !cameraStreaming) {
      return;
    }
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setCameraError("Canvas rendering context is unavailable.");
      return;
    }
    ctx.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError("Could not encode JPEG snapshot.");
          return;
        }
        const photoFile = new File([blob], `field_camera_${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        setSelectedFile(photoFile);
        setSourceUri(DEFAULT_CAMERA_SOURCE_URI);
        stopCameraStream();
        setCameraModalOpen(false);
      },
      "image/jpeg",
      0.9,
    );
  }

  function handleCameraFallbackChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setSelectedFile(file);
    setSourceUri(DEFAULT_CAMERA_SOURCE_URI);
    stopCameraStream();
    setCameraModalOpen(false);
    event.target.value = "";
  }

  async function handleStartMic(): Promise<void> {
    setDecodeError(null);
    setRecordedWavFile(null);
    audioChunksRef.current = [];

    if (!supportsLiveCameraCapture()) {
      setMicStatus(
        "Live microphone getUserMedia is unavailable; use quick dialect samples or type field notes below.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;

      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        const audioCtx = new AudioCtxCtor();
        audioContextRef.current = audioCtx;
        sampleRateRef.current = audioCtx.sampleRate;
        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        processor.onaudioprocess = (ev) => {
          const channel = ev.inputBuffer.getChannelData(0);
          audioChunksRef.current.push(new Float32Array(channel));
        };
        source.connect(processor);
        processor.connect(audioCtx.destination);
      }

      const SpeechRec = getSpeechRecognitionCtor();
      if (SpeechRec) {
        const rec = new SpeechRec();
        rec.lang = speechLangForProfile(languageProfile);
        rec.continuous = true;
        rec.interimResults = false;
        rec.onresult = (ev) => {
          const added: string[] = [];
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const res = ev.results[i];
            if (res?.isFinal && res[0]?.transcript) {
              added.push(res[0].transcript.trim());
            }
          }
          if (added.length > 0) {
            setTranscript((prev) => `${prev ? `${prev} ` : ""}${added.join(" ")}`);
          }
        };
        rec.onerror = () => {
          setMicStatus("Recording WAV audio (browser speech recognition unavailable offline).");
        };
        speechRecRef.current = rec;
        rec.start();
      }

      setRecordingMic(true);
      setMicStatus("Recording live mic (16kHz mono PCM WAV ready on stop)...");
    } catch (err) {
      stopMicCapture(false);
      setMicStatus(
        err instanceof Error
          ? `Microphone permission blocked (${err.message}). Type text or tap a sample phrase below.`
          : "Microphone unavailable. Use quick sample phrases below.",
      );
    }
  }

  async function handleDecodeDialect(): Promise<void> {
    if (!transcript.trim()) {
      setDecodeError("Enter, speak, or pick a sample field phrase before decoding.");
      return;
    }
    if (!onDecodeDialect) {
      setDecodeError("Dialect decoder service is unavailable.");
      return;
    }
    setDecodeBusy(true);
    setDecodeError(null);
    try {
      const result = await onDecodeDialect({
        text: transcript,
        language_profile: languageProfile,
      });
      setDecodeResult(result);
    } catch (err) {
      setDecodeError(
        err instanceof Error ? err.message : "Failed to decode local language statement.",
      );
    } finally {
      setDecodeBusy(false);
    }
  }

  async function handleAttachVoiceOrTranscriptUpload(): Promise<void> {
    let uploadFile = recordedWavFile;
    if (!uploadFile) {
      if (!transcript.trim()) {
        setDecodeError("Record voice audio or enter/decode a field transcript before uploading.");
        return;
      }
      const payload = {
        language_profile: languageProfile,
        transcript: transcript.trim(),
        decoded: decodeResult,
      };
      uploadFile = new File(
        [JSON.stringify(payload, null, 2)],
        `field_transcript_${languageProfile}_${Date.now()}.json`,
        { type: "application/json" },
      );
    }

    const ok = await onUploadEvidence({
      file: uploadFile,
      sourceUri: `field-mic://${languageProfile}`,
      requirementId: requirementId || undefined,
    });
    if (ok) {
      setRecordedWavFile(null);
      setTranscript("");
      setDecodeResult(null);
      setMicStatus("Uploaded captured voice/transcript into immutable SHA-256 registry.");
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!selectedFile) {
      return;
    }
        const ok = await onUploadEvidence({
          file: selectedFile,
          sourceUri: sourceUri.trim() || undefined,
          requirementId: requirementId || undefined,
        });
        if (ok) {
          registerLocalImagePreview(selectedFile);
          setSelectedFile(null);
          setSourceUri("");
          setRequirementId("");
          event.currentTarget.reset();
        }
      }

  async function handleSaveToOfflineQueue(): Promise<void> {
    if (!selectedFile) {
      return;
    }
    setQueueBusy(true);
    setQueueNotice(null);
    try {
      const queued = await enqueueOfflineEvidence({
        caseId,
        file: selectedFile,
        sourceUri: sourceUri.trim() || undefined,
        requirementId: requirementId || undefined,
      });
      registerLocalImagePreview(selectedFile);
      await refreshQueue();
      setQueueNotice(
        `Saved "${queued.filename}" to offline queue (SHA-256: ${queued.sha256Hex.slice(0, 12)}...).`,
      );
      setSelectedFile(null);
      setSourceUri("");
      setRequirementId("");
    } catch (err) {
      setQueueNotice(
        err instanceof Error ? err.message : "Failed to save item to offline queue.",
      );
    } finally {
      setQueueBusy(false);
    }
  }

  async function handleSyncPendingQueue(): Promise<void> {
    const pending = queuedItems.filter((q) => q.status === "pending" || q.status === "failed");
    if (pending.length === 0) {
      return;
    }
    setQueueBusy(true);
    setQueueNotice(null);
    let syncedCount = 0;
    let failedCount = 0;
    for (const item of pending) {
      try {
        const file = queuedItemToFile(item);
        const ok = await onUploadEvidence({
          file,
          sourceUri: item.sourceUri ?? undefined,
          requirementId: item.requirementId ?? undefined,
        });
        if (ok) {
          await updateQueuedEvidenceStatus(item.id, "synced", null);
          syncedCount += 1;
        } else {
          await updateQueuedEvidenceStatus(item.id, "failed", "Upload rejected by server.");
          failedCount += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sync failed.";
        await updateQueuedEvidenceStatus(item.id, "failed", msg);
        failedCount += 1;
      }
    }
    await refreshQueue();
    setQueueNotice(`Sync finished: ${syncedCount} uploaded, ${failedCount} failed.`);
    setQueueBusy(false);
  }

  async function handleRemoveQueuedItem(id: string): Promise<void> {
    await removeQueuedEvidence(id);
    await refreshQueue();
  }

  return (
    <div className="stack">
      {canUploadEvidence ? (
        <section className="card">
          <div className="row-between" style={{ marginBottom: "0.75rem" }}>
            <div className="row-actions">
              <h3 className="card-title" style={{ margin: 0 }}>
                Upload Immutable Evidence
              </h3>
              <span
                className={`pill ${isOnline ? "pill-success" : "pill-warning"}`}
                aria-label="Network connectivity status"
              >
                {isOnline ? "Online" : "Offline Mode"}
              </span>
            </div>

            <div className="field-capture-bar" role="group" aria-label="Field Capture (Camera & Voice)">
              <span className="field-capture-label">Field Capture (Camera &amp; Voice):</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleOpenCamera()}
              >
                Open Camera
              </button>
              <button
                type="button"
                className={`btn btn-sm ${voicePanelOpen ? "btn-primary" : ""}`.trim()}
                aria-expanded={voicePanelOpen}
                onClick={() => setVoicePanelOpen((prev) => !prev)}
              >
                Voice Mic &amp; Dialect
              </button>
              <input
                ref={cameraFallbackInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only-input"
                aria-label="Fallback environment camera capture"
                onChange={handleCameraFallbackChange}
              />
            </div>
          </div>

          {selectedFile ? (
            <div className="alert alert-info" style={{ marginBottom: "0.85rem" }} role="status">
              <strong>Attached File Ready:</strong> <span className="mono">{selectedFile.name}</span>{" "}
              ({selectedFile.size} bytes)
            </div>
          ) : null}

          <form onSubmit={(e) => void handleUpload(e)}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="ev-file">
                  Evidence File (PDF, PNG/JPG/WEBP, TXT/JSON, WAV/MP3/OGG/M4A)
                </label>
                <input
                  id="ev-file"
                  className="input"
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  required={!selectedFile}
                />
              </div>
              <div className="field">
                <label htmlFor="ev-req">Link to Requirement (optional)</label>
                <select
                  id="ev-req"
                  className="select"
                  value={requirementId}
                  onChange={(e) => setRequirementId(e.target.value)}
                >
                  <option value="">None</option>
                  {requirements.map((req) => (
                    <option key={req.id} value={req.id}>
                      {req.requirement_code} — {req.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="ev-source">Source URI / Reference (optional)</label>
                <input
                  id="ev-source"
                  className="input"
                  value={sourceUri}
                  onChange={(e) => setSourceUri(e.target.value)}
                  placeholder="field-device://sensor-04"
                />
              </div>
            </div>
            <div className="row-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !selectedFile}
              >
                Upload &amp; Compute SHA-256
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy || queueBusy || !selectedFile}
                onClick={() => void handleSaveToOfflineQueue()}
              >
                Save to Offline Queue
              </button>
            </div>
          </form>

          {queueNotice ? (
            <div className="alert alert-info" style={{ marginTop: "0.8rem" }} role="status">
              {queueNotice}
            </div>
          ) : null}

          {voicePanelOpen ? (
            <div className="voice-dialect-panel" role="region" aria-label="Live Voice Mic and Regional Dialect Decoder">
              <div className="row-between" style={{ marginBottom: "0.75rem" }}>
                <div>
                  <strong>Live Voice Mic &amp; Local Language Engine</strong>
                  <div className="muted">
                    16kHz mono PCM WAV recorder + offline Purulia / Bankura Rarh Bengali decoder
                  </div>
                </div>
                <span className="pill pill-mock">Zero-Network Decoder</span>
              </div>

              <div className="form-grid" style={{ marginBottom: "0.75rem" }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="voice-lang-profile">Language / Dialect Profile</label>
                  <select
                    id="voice-lang-profile"
                    className="select"
                    value={languageProfile}
                    onChange={(e) => setLanguageProfile(e.target.value as LanguageProfile)}
                  >
                    {LANGUAGE_PROFILE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field" style={{ marginBottom: 0, justifyContent: "flex-end" }}>
                  <div className="row-actions">
                    <button
                      type="button"
                      className={`btn ${recordingMic ? "pill-danger" : "btn-primary"}`.trim()}
                      onClick={() => {
                        if (recordingMic) {
                          stopMicCapture(true);
                        } else {
                          void handleStartMic();
                        }
                      }}
                    >
                      {recordingMic ? "Stop Mic" : "Start Mic"}
                    </button>
                    {recordedWavFile ? (
                      <span className="pill pill-success">
                        WAV Ready ({recordedWavFile.size} bytes)
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {micStatus ? (
                <p className="muted" style={{ margin: "0 0 0.65rem" }} role="status">
                  {micStatus}
                </p>
              ) : null}

              <div style={{ marginBottom: "0.65rem" }}>
                <div className="muted" style={{ marginBottom: "0.35rem" }}>
                  Quick Purulia / Bankura &amp; Bengali sample phrases:
                </div>
                <div className="row-actions">
                  {DIALECT_SAMPLE_PHRASES.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setLanguageProfile(sample.profile);
                        setTranscript(sample.text);
                        setDecodeError(null);
                      }}
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="voice-transcript-box">Field Transcript (spoken or typed)</label>
                <textarea
                  id="voice-transcript-box"
                  className="textarea"
                  placeholder="Speak in Purulia / Bankura Bengali, Standard Bengali, Hindi, or English — or tap a sample phrase above..."
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                />
              </div>

              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={decodeBusy || !transcript.trim()}
                  onClick={() => void handleDecodeDialect()}
                >
                  {decodeBusy ? "Decoding..." : "Decode Local Language"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || (!recordedWavFile && !transcript.trim())}
                  onClick={() => void handleAttachVoiceOrTranscriptUpload()}
                >
                  Attach Voice WAV &amp; Upload
                </button>
              </div>

              {decodeError ? (
                <div className="alert alert-error" style={{ marginTop: "0.75rem" }} role="alert">
                  {decodeError}
                </div>
              ) : null}

              {decodeResult ? (
                <div className="dialect-result-card" role="region" aria-label="Dialect decode result">
                  <div className="row-between" style={{ marginBottom: "0.65rem" }}>
                    <strong>Detected Dialect: {decodeResult.detected_dialect}</strong>
                    <span className={`pill ${urgencyPillClass(decodeResult.signals.urgency)}`}>
                      Urgency: {decodeResult.signals.urgency}
                    </span>
                  </div>

                  <div className="dialect-grid">
                    <div>
                      <div className="dialect-label">Matched Purulia / Bankura Terms</div>
                      {decodeResult.matched_dialect_terms.length === 0 ? (
                        <div className="muted">None (already standard phrasing)</div>
                      ) : (
                        <div className="row-actions">
                          {decodeResult.matched_dialect_terms.map((m) => (
                            <span
                              key={`${m.source_term}-${m.standard_term}`}
                              className="pill pill-info"
                            >
                              {m.source_term} &rarr; {m.standard_term}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="dialect-label">Standard Bengali</div>
                      <div>{decodeResult.normalized_standard_text}</div>
                    </div>

                    <div>
                      <div className="dialect-label">English Translation</div>
                      <div>{decodeResult.english_summary}</div>
                    </div>

                    <div>
                      <div className="dialect-label">Extracted Safety Signals</div>
                      <div className="row-actions">
                        <span className="pill">
                          Temp:{" "}
                          {decodeResult.signals.detected_temperature_celsius !== null
                            ? `${decodeResult.signals.detected_temperature_celsius} °C`
                            : "N/A"}
                        </span>
                        <span
                          className={`pill ${
                            decodeResult.signals.oil_leak_detected ? "pill-warning" : ""
                          }`}
                        >
                          Oil Leak: {decodeResult.signals.oil_leak_detected ? "Yes" : "No"}
                        </span>
                        <span
                          className={`pill ${
                            decodeResult.signals.smoke_detected ? "pill-danger" : ""
                          }`}
                        >
                          Smoke: {decodeResult.signals.smoke_detected ? "Yes" : "No"}
                        </span>
                        <span
                          className={`pill ${
                            decodeResult.signals.work_completed ? "pill-success" : ""
                          }`}
                        >
                          Work Completed: {decodeResult.signals.work_completed ? "Yes" : "No"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {cameraModalOpen ? (
        <div
          className="profile-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Live Field Camera Capture"
        >
          <div className="card camera-modal">
            <div className="row-between" style={{ marginBottom: "0.75rem" }}>
              <h3 className="card-title" style={{ margin: 0 }}>
                Live Camera Capture
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  stopCameraStream();
                  setCameraModalOpen(false);
                }}
              >
                Cancel
              </button>
            </div>

            {cameraError ? (
              <div className="alert alert-warning" style={{ marginBottom: "0.75rem" }} role="alert">
                {cameraError}
              </div>
            ) : null}

            <div className="camera-preview-frame">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="camera-video-preview"
              />
            </div>

            <div className="row-between" style={{ marginTop: "0.9rem" }}>
              <button
                type="button"
                className="btn"
                onClick={() => cameraFallbackInputRef.current?.click()}
              >
                Device Camera / File Fallback
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!cameraStreaming}
                onClick={handleCapturePhoto}
              >
                Capture Photo
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {lastVerifyResult ? (
        <div
          className={`alert ${lastVerifyResult.integrity_valid ? "alert-info" : "alert-error"}`}
          role="status"
        >
          <strong>Integrity Verification:</strong> {lastVerifyResult.message}{" "}
          <span className="mono">({lastVerifyResult.upload_status})</span>
        </div>
      ) : null}

      {lastExtractResult ? (
        <div className="alert alert-info" role="status">
          <strong>Extraction Complete:</strong> {lastExtractResult.claims_created} claim(s) extracted via{" "}
          <span className="mono">{lastExtractResult.extractor_name}</span> ({lastExtractResult.extractor_mode}).
        </div>
      ) : null}

      <section className="card" aria-label="Offline Field Evidence Queue">
        <div className="row-between" style={{ marginBottom: "0.65rem" }}>
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              Offline Field Evidence Queue ({queuedItems.length})
            </h3>
            <div className="muted">
              Stores local Web Crypto SHA-256 digests and payloads for weak-network sync
            </div>
          </div>
          {queuedItems.some((q) => q.status !== "synced") ? (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busy || queueBusy || !isOnline || !canUploadEvidence}
              onClick={() => void handleSyncPendingQueue()}
            >
              {queueBusy ? "Syncing..." : "Sync Pending Evidence"}
            </button>
          ) : null}
        </div>

        {queuedItems.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No pending offline captures for this case. Use &ldquo;Save to Offline Queue&rdquo; when
            signal is weak.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="data-table data-table-compact">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Local SHA-256</th>
                  <th>Queued At</th>
                  <th>Queue Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {queuedItems.map((q) => (
                  <tr key={q.id}>
                    <td>
                      <strong>{q.filename}</strong>
                      {q.sourceUri ? <div className="muted">{q.sourceUri}</div> : null}
                    </td>
                    <td className="mono" title={q.sha256Hex}>
                      {q.sha256Hex.slice(0, 16)}…
                    </td>
                    <td className="mono muted">{q.queuedAt.slice(0, 19).replace("T", " ")}</td>
                    <td>
                      <span
                        className={`pill ${
                          q.status === "synced"
                            ? "pill-success"
                            : q.status === "failed"
                              ? "pill-danger"
                              : "pill-warning"
                        }`}
                      >
                        {q.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleRemoveQueuedItem(q.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-label="Before and After Evidence Comparison">
        <div className="row-between">
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              Compare Evidence (Before vs After Split Slider)
            </h3>
            <div className="muted">
              Drag, touch, or use keyboard arrows to compare two inspection frames side-by-side
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            aria-expanded={compareOpen}
            onClick={() => setCompareOpen((prev) => !prev)}
          >
            {compareOpen ? "Hide Comparison" : "Compare Evidence"}
          </button>
        </div>

        {compareOpen ? (
          <div style={{ marginTop: "0.9rem" }}>
            <EvidenceCompareSlider evidence={evidence} localPreviews={localPreviews} />
          </div>
        ) : null}
      </section>

      <section className="card">
        <h3 className="card-title">Evidence Registry &amp; SHA-256 Provenance ({evidence.length})</h3>
        {evidence.length === 0 ? (
          <p className="muted">No evidence uploaded for this case yet.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Filename</th>
                  <th>Modality / Size</th>
                  <th>SHA-256 Provenance</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {evidence.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.original_filename}</strong>
                      {item.source_uri ? <div className="muted">{item.source_uri}</div> : null}
                    </td>
                    <td>
                      <div>{item.modality}</div>
                      <div className="muted">{item.file_size_bytes} bytes</div>
                    </td>
                    <td className="mono" title={item.sha256_hash}>
                      {item.sha256_hash.slice(0, 16)}…
                    </td>
                    <td>
                      <span className={`pill ${statusPillClass(item.upload_status)}`}>
                        {item.upload_status}
                      </span>
                    </td>
                    <td>
                      <div className="row-actions">
                        {canVerifyIntegrity ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void onVerifyEvidence(item.id)}
                          >
                            Verify Integrity
                          </button>
                        ) : null}
                        {canExtractClaims ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={
                              busy ||
                              item.upload_status === "processed" ||
                              item.upload_status === "quarantined" ||
                              item.upload_status === "failed"
                            }
                            onClick={() => void onExtractEvidence(item.id)}
                          >
                            Extract Claims
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
