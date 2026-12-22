import { useCallback, useEffect, useState } from "react";

export const AVATAR_STORAGE_KEY = "proofpath_user_avatars";
export const AVATAR_UPDATED_EVENT = "proofpath:avatars-updated";
export const AVATAR_TARGET_SIZE = 256;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export interface StoredUserProfile {
  key: string;
  email: string;
  name: string;
  role: string;
  avatarDataUrl: string | null;
  updatedAt: string;
}

export type AvatarProfileMap = Record<string, StoredUserProfile>;

export function normalizeAvatarKey(identifier: string): string {
  return identifier.trim().toLowerCase();
}

export function getInitials(nameOrEmail: string): string {
  const cleaned = nameOrEmail.trim();
  if (!cleaned) {
    return "PP";
  }
  const base = cleaned.includes("@") ? cleaned.split("@")[0] : cleaned;
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) {
    return "PP";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function validateAvatarFile(file: File): string | null {
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
    return "Please choose a PNG, JPEG, or WebP image file.";
  }
  if (file.size <= 0) {
    return "Selected image file is empty.";
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return "Image exceeds the 5 MB raw upload limit.";
  }
  return null;
}

export function computeCenterCropRect(
  naturalWidth: number,
  naturalHeight: number,
): { sx: number; sy: number; size: number } {
  const size = Math.max(1, Math.min(naturalWidth, naturalHeight));
  const sx = Math.max(0, Math.round((naturalWidth - size) / 2));
  const sy = Math.max(0, Math.round((naturalHeight - size) / 2));
  return { sx, sy, size };
}

export async function processAvatarImage(file: File): Promise<string> {
  const validationError = validateAvatarFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  if (typeof document === "undefined" || typeof URL === "undefined") {
    throw new Error("Browser Canvas API is unavailable in this environment.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imageEl = new Image();
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = () => reject(new Error("Could not decode the selected image."));
      imageEl.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error("Image dimensions are invalid.");
    }

    const { sx, sy, size } = computeCenterCropRect(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_TARGET_SIZE;
    canvas.height = AVATAR_TARGET_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Offscreen 2D canvas context could not be initialized.");
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      img,
      sx,
      sy,
      size,
      size,
      0,
      0,
      AVATAR_TARGET_SIZE,
      AVATAR_TARGET_SIZE,
    );

    const webpUrl = canvas.toDataURL("image/webp", 0.82);
    if (webpUrl.startsWith("data:image/webp")) {
      return webpUrl;
    }
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function readAvatarMap(): AvatarProfileMap {
  try {
    if (typeof localStorage === "undefined") {
      return {};
    }
    const raw = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as AvatarProfileMap;
  } catch {
    return {};
  }
}

function writeAvatarMap(map: AvatarProfileMap): void {
  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify(map));
  } catch {
    throw new Error(
      "Browser localStorage limit reached. Remove an unused local avatar and try again.",
    );
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AVATAR_UPDATED_EVENT));
  }
}

export function getStoredProfile(
  map: AvatarProfileMap,
  identifier: string | null | undefined,
): StoredUserProfile | null {
  if (!identifier) {
    return null;
  }
  const key = normalizeAvatarKey(identifier);
  if (!key) {
    return null;
  }
  return map[key] ?? null;
}

export function upsertStoredProfile(input: {
  email: string;
  name?: string;
  role?: string;
  avatarDataUrl?: string | null;
}): StoredUserProfile {
  const key = normalizeAvatarKey(input.email);
  if (!key) {
    throw new Error("A valid email or identifier is required.");
  }

  const current = readAvatarMap();
  const prev = current[key];
  const next: StoredUserProfile = {
    key,
    email: input.email.trim(),
    name: input.name !== undefined ? input.name.trim() : prev?.name ?? input.email.trim(),
    role: input.role !== undefined ? input.role.trim() : prev?.role ?? "User",
    avatarDataUrl:
      input.avatarDataUrl !== undefined
        ? input.avatarDataUrl
        : prev?.avatarDataUrl ?? null,
    updatedAt: new Date().toISOString(),
  };

  current[key] = next;
  writeAvatarMap(current);
  return next;
}

export function removeStoredAvatar(identifier: string): StoredUserProfile | null {
  const key = normalizeAvatarKey(identifier);
  if (!key) {
    return null;
  }
  const current = readAvatarMap();
  const existing = current[key];
  if (!existing) {
    return null;
  }
  const updated: StoredUserProfile = {
    ...existing,
    avatarDataUrl: null,
    updatedAt: new Date().toISOString(),
  };
  current[key] = updated;
  writeAvatarMap(current);
  return updated;
}

export function useUserAvatars() {
  const [profiles, setProfiles] = useState<AvatarProfileMap>(readAvatarMap);

  useEffect(() => {
    const refresh = () => {
      setProfiles(readAvatarMap());
    };

    if (typeof window === "undefined") {
      return;
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === AVATAR_STORAGE_KEY) {
        refresh();
      }
    };

    window.addEventListener(AVATAR_UPDATED_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(AVATAR_UPDATED_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const getProfile = useCallback(
    (identifier: string | null | undefined) => getStoredProfile(profiles, identifier),
    [profiles],
  );

  const saveProfileInfo = useCallback(
    (input: { email: string; name?: string; role?: string }) =>
      upsertStoredProfile(input),
    [],
  );

  const saveProfilePhoto = useCallback(
    async (input: { email: string; name?: string; role?: string; file: File }) => {
      const dataUrl = await processAvatarImage(input.file);
      return upsertStoredProfile({
        email: input.email,
        name: input.name,
        role: input.role,
        avatarDataUrl: dataUrl,
      });
    },
    [],
  );

  const removePhoto = useCallback((identifier: string) => removeStoredAvatar(identifier), []);

  return {
    profiles,
    getProfile,
    saveProfileInfo,
    saveProfilePhoto,
    removePhoto,
  };
}
