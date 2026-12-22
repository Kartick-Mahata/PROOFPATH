import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthView } from "../components/AuthView";
import { CaseSidebar } from "../components/CaseSidebar";
import { ProfileModal } from "../components/ProfileModal";
import { TopStatusBar } from "../components/TopStatusBar";
import {
  AVATAR_MAX_BYTES,
  AVATAR_STORAGE_KEY,
  AVATAR_UPDATED_EVENT,
  computeCenterCropRect,
  getInitials,
  getStoredProfile,
  readAvatarMap,
  removeStoredAvatar,
  upsertStoredProfile,
  validateAvatarFile,
} from "../utils/avatarStore";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe("Local avatar store, validation, and crop geometry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validates PNG/JPEG/WEBP files up to 5MB and rejects unsafe or oversized inputs", () => {
    expect(
      validateAvatarFile(new File(["png"], "pic.png", { type: "image/png" })),
    ).toBeNull();
    expect(
      validateAvatarFile(new File(["jpg"], "pic.jpg", { type: "image/jpeg" })),
    ).toBeNull();
    expect(
      validateAvatarFile(new File(["webp"], "pic.webp", { type: "image/webp" })),
    ).toBeNull();

    expect(
      validateAvatarFile(new File(["<svg/>"], "bad.svg", { type: "image/svg+xml" })),
    ).toContain("PNG, JPEG, or WebP");
    expect(
      validateAvatarFile(new File([], "empty.png", { type: "image/png" })),
    ).toContain("empty");

    const hugeFile = {
      type: "image/png",
      size: AVATAR_MAX_BYTES + 1,
    } as unknown as File;
    expect(validateAvatarFile(hugeFile)).toContain("5 MB");
  });

  it("computes square center crop coordinates for landscape and portrait images", () => {
    expect(computeCenterCropRect(400, 200)).toEqual({
      sx: 100,
      sy: 0,
      size: 200,
    });
    expect(computeCenterCropRect(200, 400)).toEqual({
      sx: 0,
      sy: 100,
      size: 200,
    });
  });

  it("saves, retrieves case-insensitively, broadcasts updates, and removes avatars", () => {
    const storage = createMemoryStorage();
    const dispatchEvent = vi.fn();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", { dispatchEvent });

    const saved = upsertStoredProfile({
      email: "Admin@PROOFPATH.local",
      name: "Demo Admin",
      role: "Admin",
      avatarDataUrl: "data:image/webp;base64,AAA",
    });
    expect(saved.key).toBe("admin@proofpath.local");
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect(dispatchEvent.mock.calls[0][0].type).toBe(AVATAR_UPDATED_EVENT);

    const parsed = JSON.parse(storage.getItem(AVATAR_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    expect(parsed["admin@proofpath.local"]).toBeDefined();

    const loaded = getStoredProfile(readAvatarMap(), "admin@proofpath.local");
    expect(loaded?.avatarDataUrl).toBe("data:image/webp;base64,AAA");
    expect(loaded?.role).toBe("Admin");

    const cleared = removeStoredAvatar("ADMIN@proofpath.local");
    expect(cleared?.avatarDataUrl).toBeNull();
    expect(getStoredProfile(readAvatarMap(), "admin@proofpath.local")?.avatarDataUrl).toBeNull();
  });

  it("extracts initials cleanly for names and emails", () => {
    expect(getInitials("Demo Admin")).toBe("DA");
    expect(getInitials("investigator@proofpath.local")).toBe("IN");
  });
});

describe("Synced avatar rendering across AuthView, Sidebar, TopStatusBar, and ProfileModal", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("displays saved avatar image in AuthView for remembered email, Sidebar, TopStatusBar, and ProfileModal", () => {
    const storage = createMemoryStorage();
    storage.setItem("proofpath.remembered_email", "admin@proofpath.local");
    vi.stubGlobal("localStorage", storage);

    upsertStoredProfile({
      email: "admin@proofpath.local",
      name: "Demo Admin",
      role: "Admin",
      avatarDataUrl: "data:image/jpeg;base64,SAVEDPHOTO",
    });

    const authHtml = renderToStaticMarkup(<AuthView />);
    expect(authHtml).toContain('class="glass-avatar-img"');
    expect(authHtml).toContain("data:image/jpeg;base64,SAVEDPHOTO");
    expect(authHtml).toContain('aria-label="Set profile photo"');

    const adminUser = {
      id: "u-admin",
      email: "admin@proofpath.local",
      full_name: "Demo Admin",
      role: "admin" as const,
      is_active: true,
      created_at: "2026-12-22T00:00:00Z",
    };

    const sidebarHtml = renderToStaticMarkup(
      <CaseSidebar
        cases={[]}
        selectedCaseId={null}
        user={adminUser}
        canCreateCase={true}
        busy={false}
        onSelectCase={vi.fn()}
        onCreateCase={vi.fn(async () => true)}
      />,
    );
    expect(sidebarHtml).toContain("sidebar-profile-trigger");
    expect(sidebarHtml).toContain("data:image/jpeg;base64,SAVEDPHOTO");

    const topbarHtml = renderToStaticMarkup(
      <TopStatusBar
        appName="PROOFPATH"
        health={null}
        healthError={null}
        user={adminUser}
        onLogout={vi.fn()}
      />,
    );
    expect(topbarHtml).toContain("data:image/jpeg;base64,SAVEDPHOTO");

    const modalHtml = renderToStaticMarkup(
      <ProfileModal open={true} activeUser={adminUser} onClose={vi.fn()} />,
    );
    expect(modalHtml).toContain("Profile &amp; Local Avatars");
    expect(modalHtml).toContain("Change Photo");
    expect(modalHtml).toContain("Remove Photo");
    expect(modalHtml).toContain("Manage People / Saved Local Profiles");
  });
});
