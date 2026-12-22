export type OfflineQueueStatus = "pending" | "synced" | "failed";

export interface QueuedEvidenceItem {
  id: string;
  caseId: string;
  filename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hex: string;
  base64Data: string;
  sourceUri: string | null;
  requirementId: string | null;
  queuedAt: string;
  status: OfflineQueueStatus;
  errorMessage?: string | null;
}

const IDB_NAME = "proofpath_offline_db";
const IDB_VERSION = 1;
const IDB_STORE = "queued_evidence";
const LS_FALLBACK_KEY = "proofpath.offline_evidence_queue";

const memoryFallbackStore = new Map<string, QueuedEvidenceItem>();

// Pure TypeScript FIPS 180-4 SHA-256 fallback for environments without crypto.subtle.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256FallbackHex(bytes: Uint8Array): string {
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    if (
      typeof globalThis.crypto !== "undefined" &&
      globalThis.crypto.subtle &&
      typeof globalThis.crypto.subtle.digest === "function"
    ) {
      const copyBuffer = new Uint8Array(bytes).buffer as ArrayBuffer;
      const digest = await globalThis.crypto.subtle.digest("SHA-256", copyBuffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // Fall back to deterministic pure-TS SHA-256 below.
  }
  return sha256FallbackHex(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function queuedItemToFile(item: QueuedEvidenceItem): File {
  const bytes = base64ToBytes(item.base64Data);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  return new File([buffer], item.filename, {
    type: item.mimeType || "application/octet-stream",
  });
}

function readLocalStorageQueue(): QueuedEvidenceItem[] {
  try {
    if (typeof localStorage === "undefined") {
      return Array.from(memoryFallbackStore.values());
    }
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedEvidenceItem[]) : [];
  } catch {
    return Array.from(memoryFallbackStore.values());
  }
}

function writeLocalStorageQueue(items: QueuedEvidenceItem[]): void {
  memoryFallbackStore.clear();
  for (const item of items) {
    memoryFallbackStore.set(item.id, item);
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(items));
    }
  } catch {
    // Keep memory store active if localStorage quota fails.
  }
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listQueuedEvidence(caseId: string): Promise<QueuedEvidenceItem[]> {
  const db = await openOfflineDb();
  if (!db) {
    return readLocalStorageQueue()
      .filter((item) => item.caseId === caseId)
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const all = (req.result as QueuedEvidenceItem[]) ?? [];
        db.close();
        resolve(
          all
            .filter((item) => item.caseId === caseId)
            .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt)),
        );
      };
      req.onerror = () => {
        db.close();
        resolve(
          readLocalStorageQueue().filter((item) => item.caseId === caseId),
        );
      };
    } catch {
      db.close();
      resolve(readLocalStorageQueue().filter((item) => item.caseId === caseId));
    }
  });
}

export async function enqueueOfflineEvidence(params: {
  caseId: string;
  file: File;
  sourceUri?: string;
  requirementId?: string;
}): Promise<QueuedEvidenceItem> {
  const arrayBuffer = await params.file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const sha256Hex = await computeSha256Hex(bytes);

  const item: QueuedEvidenceItem = {
    id: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    caseId: params.caseId,
    filename: params.file.name,
    mimeType: params.file.type || "application/octet-stream",
    fileSizeBytes: bytes.byteLength,
    sha256Hex,
    base64Data: bytesToBase64(bytes),
    sourceUri: params.sourceUri?.trim() || null,
    requirementId: params.requirementId?.trim() || null,
    queuedAt: new Date().toISOString(),
    status: "pending",
    errorMessage: null,
  };

  const db = await openOfflineDb();
  if (!db) {
    const existing = readLocalStorageQueue();
    writeLocalStorageQueue([...existing, item]);
    return item;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve(item);
      };
      tx.onerror = () => {
        db.close();
        const existing = readLocalStorageQueue();
        writeLocalStorageQueue([...existing, item]);
        resolve(item);
      };
    } catch {
      db.close();
      const existing = readLocalStorageQueue();
      writeLocalStorageQueue([...existing, item]);
      resolve(item);
    }
  });
}

export async function updateQueuedEvidenceStatus(
  id: string,
  status: OfflineQueueStatus,
  errorMessage?: string | null,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    const updated = readLocalStorageQueue().map((item) =>
      item.id === id
        ? { ...item, status, errorMessage: errorMessage ?? null }
        : item,
    );
    writeLocalStorageQueue(updated);
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as QueuedEvidenceItem | undefined;
        if (existing) {
          store.put({
            ...existing,
            status,
            errorMessage: errorMessage ?? null,
          });
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function removeQueuedEvidence(id: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) {
    writeLocalStorageQueue(readLocalStorageQueue().filter((item) => item.id !== id));
    return;
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function clearMemoryOfflineQueue(): void {
  memoryFallbackStore.clear();
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(LS_FALLBACK_KEY);
    }
  } catch {
    // Ignore storage restriction errors.
  }
}
