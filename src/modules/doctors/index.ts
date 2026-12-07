import type { ModuleBoundaryDescriptor } from "@/types/common";

/**
 * Professional credential verification lifecycle (e.g., BMDC registration).
 * Strictly isolated from commercial subscription tiers.
 */
export type DoctorVerificationStatus =
  | "UNVERIFIED"
  | "PENDING_REVIEW"
  | "VERIFIED"
  | "SUSPENDED"
  | "REVOKED";

export const DOCTORS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "doctors",
  name: "Doctors & Credential Verification",
  boundedContext:
    "Clinician profiles, specialties, chamber schedules, and compliance-reviewed BMDC credential verification (decoupled from subscriptions).",
  status: "foundation_boundary",
  ownsTables: ["doctor_profiles", "doctor_credentials", "doctor_chambers"],
});
