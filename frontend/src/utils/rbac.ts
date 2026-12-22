import type { UserRole } from "../types/api";

export interface RolePermissions {
  canCreateCase: boolean;
  canCreateRequirement: boolean;
  canUploadEvidence: boolean;
  canExtractClaims: boolean;
  canVerifyIntegrity: boolean;
  canAnalyzeCase: boolean;
  canSubmitReview: boolean;
}

export function getRolePermissions(role: UserRole | null | undefined): RolePermissions {
  if (!role) {
    return {
      canCreateCase: false,
      canCreateRequirement: false,
      canUploadEvidence: false,
      canExtractClaims: false,
      canVerifyIntegrity: false,
      canAnalyzeCase: false,
      canSubmitReview: false,
    };
  }

  return {
    canCreateCase: role === "investigator" || role === "admin",
    canCreateRequirement: role === "investigator" || role === "admin",
    canUploadEvidence: role === "investigator" || role === "admin",
    canExtractClaims: role === "investigator" || role === "admin",
    canVerifyIntegrity:
      role === "investigator" || role === "reviewer" || role === "admin",
    canAnalyzeCase:
      role === "investigator" || role === "reviewer" || role === "admin",
    canSubmitReview: role === "reviewer" || role === "admin",
  };
}
