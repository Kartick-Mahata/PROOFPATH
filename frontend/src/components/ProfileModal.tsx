import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import type { UserPublic } from "../types/api";
import {
  getInitials,
  normalizeAvatarKey,
  useUserAvatars,
} from "../utils/avatarStore";

interface ProfileModalProps {
  open: boolean;
  activeUser: UserPublic;
  onClose: () => void;
}

const PRESET_ROLES = ["Admin", "User", "Reviewer", "Investigator"] as const;

export function ProfileModal({ open, activeUser, onClose }: ProfileModalProps) {
  const { profiles, getProfile, saveProfileInfo, saveProfilePhoto, removePhoto } =
    useUserAvatars();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedEmail, setSelectedEmail] = useState(activeUser.email);
  const [nameInput, setNameInput] = useState(activeUser.full_name);
  const [roleChoice, setRoleChoice] = useState<string>(activeUser.role);
  const [customRole, setCustomRole] = useState("");
  const [emailInput, setEmailInput] = useState(activeUser.email);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    const existing = getProfile(activeUser.email);
    setSelectedEmail(activeUser.email);
    setEmailInput(existing?.email ?? activeUser.email);
    setNameInput(existing?.name ?? activeUser.full_name);
    const resolvedRole = existing?.role ?? activeUser.role;
    const matchedPreset = PRESET_ROLES.find(
      (r) => r.toLowerCase() === resolvedRole.toLowerCase(),
    );
    if (matchedPreset) {
      setRoleChoice(matchedPreset);
      setCustomRole("");
    } else {
      setRoleChoice("Custom");
      setCustomRole(resolvedRole);
    }
    setErrorMsg(null);
    setStatusMsg(null);
  }, [open, activeUser.email, activeUser.full_name, activeUser.role, getProfile]);

  if (!open) {
    return null;
  }

  const currentProfile = getProfile(selectedEmail);
  const effectiveRole =
    roleChoice === "Custom" ? customRole.trim() || "Custom" : roleChoice;

  const savedPeople = Object.values(profiles).sort((a, b) =>
    a.email.localeCompare(b.email),
  );

  function loadPersonIntoEditor(email: string, defaultName?: string, defaultRole?: string): void {
    const profile = getProfile(email);
    setSelectedEmail(email);
    setEmailInput(profile?.email ?? email);
    setNameInput(profile?.name ?? defaultName ?? email);
    const roleVal = profile?.role ?? defaultRole ?? "User";
    const matched = PRESET_ROLES.find(
      (r) => r.toLowerCase() === roleVal.toLowerCase(),
    );
    if (matched) {
      setRoleChoice(matched);
      setCustomRole("");
    } else {
      setRoleChoice("Custom");
      setCustomRole(roleVal);
    }
    setErrorMsg(null);
    setStatusMsg(null);
  }

  function handleAddNewPerson(): void {
    setSelectedEmail("");
    setEmailInput("");
    setNameInput("");
    setRoleChoice("User");
    setCustomRole("");
    setErrorMsg(null);
    setStatusMsg("Enter details for a new local profile and upload a photo.");
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    const targetEmail = emailInput.trim() || selectedEmail.trim();
    if (!targetEmail) {
      setErrorMsg("Enter an Email ID before uploading a profile photo.");
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const saved = await saveProfilePhoto({
        email: targetEmail,
        name: nameInput.trim() || targetEmail,
        role: effectiveRole,
        file,
      });
      setSelectedEmail(saved.email);
      setStatusMsg(`Saved compressed 256×256 avatar for ${saved.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save profile photo.");
    } finally {
      setBusy(false);
    }
  }

  function handleRemovePhoto(): void {
    const targetEmail = emailInput.trim() || selectedEmail.trim();
    if (!targetEmail) {
      return;
    }
    setErrorMsg(null);
    try {
      removePhoto(targetEmail);
      setStatusMsg(`Removed saved photo for ${targetEmail}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not remove photo.");
    }
  }

  function handleSaveDetails(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail) {
      setErrorMsg("Email ID is required.");
      return;
    }
    try {
      const saved = saveProfileInfo({
        email: trimmedEmail,
        name: nameInput.trim() || trimmedEmail,
        role: effectiveRole,
      });
      setSelectedEmail(saved.email);
      setStatusMsg(`Updated local profile for ${saved.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save local profile.");
    }
  }

  const previewAvatar = currentProfile?.avatarDataUrl ?? null;
  const previewName = nameInput.trim() || activeUser.full_name;

  return (
    <div
      className="profile-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={onClose}
    >
      <div className="profile-modal card" onClick={(e) => e.stopPropagation()}>
        <div className="row-between" style={{ marginBottom: "1rem" }}>
          <div>
            <h2 id="profile-modal-title" className="card-title" style={{ margin: 0 }}>
              Profile &amp; Local Avatars
            </h2>
            <p className="muted" style={{ margin: "0.2rem 0 0" }}>
              Photos are cropped to 256×256px and saved locally in browser storage.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Close profile modal"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {errorMsg ? (
          <div className="alert alert-error" role="alert" style={{ marginBottom: "0.9rem" }}>
            {errorMsg}
          </div>
        ) : null}

        {statusMsg ? (
          <div className="alert alert-info" role="status" style={{ marginBottom: "0.9rem" }}>
            {statusMsg}
          </div>
        ) : null}

        <div className="profile-preview-header">
          <div className="profile-avatar-lg">
            {previewAvatar ? (
              <img
                src={previewAvatar}
                alt={`${previewName} avatar`}
                className="profile-avatar-img"
              />
            ) : (
              <span className="profile-avatar-initials">
                {getInitials(previewName || emailInput)}
              </span>
            )}
          </div>

          <div className="profile-preview-meta">
            <div className="row-actions">
              <strong style={{ fontSize: "1.05rem" }}>{previewName || "New Person"}</strong>
              <span className="pill pill-role">{effectiveRole}</span>
            </div>
            <div className="muted mono">{emailInput || "No email selected"}</div>

            <div className="row-actions" style={{ marginTop: "0.65rem" }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only-input"
                aria-label="Choose profile photo file"
                onChange={(e) => void handleFileChange(e)}
              />
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                {busy ? "Processing..." : previewAvatar ? "Change Photo" : "Upload Photo"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || !previewAvatar}
                onClick={handleRemovePhoto}
              >
                Remove Photo
              </button>
            </div>
          </div>
        </div>

        <form onSubmit={handleSaveDetails} style={{ marginTop: "1rem" }}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="profile-name">Display Name</label>
              <input
                id="profile-name"
                className="input"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Demo Admin"
              />
            </div>

            <div className="field">
              <label htmlFor="profile-email">Email ID</label>
              <input
                id="profile-email"
                className="input mono"
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="admin@proofpath.local"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="profile-role">Role</label>
              <select
                id="profile-role"
                className="select"
                value={roleChoice}
                onChange={(e) => setRoleChoice(e.target.value)}
              >
                {PRESET_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
                <option value="Custom">Custom</option>
              </select>
            </div>

            {roleChoice === "Custom" ? (
              <div className="field">
                <label htmlFor="profile-custom-role">Custom Role Label</label>
                <input
                  id="profile-custom-role"
                  className="input"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  placeholder="Field Auditor"
                />
              </div>
            ) : null}
          </div>

          <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>
            Save Local Profile Info
          </button>
        </form>

        <div className="profile-people-section">
          <div className="row-between" style={{ marginBottom: "0.6rem" }}>
            <h3 className="card-title" style={{ margin: 0, fontSize: "0.9rem" }}>
              Manage People / Saved Local Profiles
            </h3>
            <button type="button" className="btn btn-sm" onClick={handleAddNewPerson}>
              + New Person
            </button>
          </div>

          <div className="profile-people-grid">
            <button
              type="button"
              className={`profile-person-chip ${
                normalizeAvatarKey(selectedEmail) === normalizeAvatarKey(activeUser.email)
                  ? "active"
                  : ""
              }`}
              onClick={() =>
                loadPersonIntoEditor(
                  activeUser.email,
                  activeUser.full_name,
                  activeUser.role,
                )
              }
            >
              <span className="avatar-thumb-sm">
                {getProfile(activeUser.email)?.avatarDataUrl ? (
                  <img
                    src={getProfile(activeUser.email)!.avatarDataUrl!}
                    alt={activeUser.full_name}
                    className="avatar-thumb-img"
                  />
                ) : (
                  <span>{getInitials(activeUser.full_name)}</span>
                )}
              </span>
              <span className="profile-person-text">
                <strong>{getProfile(activeUser.email)?.name ?? activeUser.full_name}</strong>
                <span className="muted">Active ({activeUser.role})</span>
              </span>
            </button>

            {savedPeople
              .filter(
                (p) => normalizeAvatarKey(p.email) !== normalizeAvatarKey(activeUser.email),
              )
              .map((person) => (
                <button
                  key={person.key}
                  type="button"
                  className={`profile-person-chip ${
                    normalizeAvatarKey(selectedEmail) === person.key ? "active" : ""
                  }`}
                  onClick={() => loadPersonIntoEditor(person.email)}
                >
                  <span className="avatar-thumb-sm">
                    {person.avatarDataUrl ? (
                      <img
                        src={person.avatarDataUrl}
                        alt={person.name}
                        className="avatar-thumb-img"
                      />
                    ) : (
                      <span>{getInitials(person.name || person.email)}</span>
                    )}
                  </span>
                  <span className="profile-person-text">
                    <strong>{person.name || person.email}</strong>
                    <span className="muted">{person.role}</span>
                  </span>
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
