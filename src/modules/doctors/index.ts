import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./validation";
export * from "./verification";

/**
 * Professional credential verification lifecycle (e.g., BMDC registration).
 * Strictly isolated from commercial subscription tiers.
 */
export type DoctorVerificationStatus =
  | "UNVERIFIED"
  | "PENDING_REVIEW"
  | "VERIFIED"
  | "REJECTED"
  | "SUSPENDED"
  | "REVOKED";

export const DOCTORS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "doctors",
  name: "Doctors & Credential Verification",
  boundedContext:
    "Clinician credential applications, compliance-reviewed BMDC verification workflow, verification history, and future marketplace/chamber discovery boundaries (decoupled from subscriptions).",
  status: "foundation_boundary",
  ownsTables: ["doctor_applications", "doctor_verification_events"],
});
