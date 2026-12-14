import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./domain/age-zones";
export * from "./domain/rebac-policy";
export * from "./emergency-contact-service";
export * from "./family-invitation-service";
export * from "./family-service";
export * from "./guardian-service";
export * from "./patient-audit-service";
export * from "./patient-authorization";
export * from "./patient-profile-service";

export type FamilyMemberRelationship =
  | "PRIMARY_OWNER"
  | "SPOUSE"
  | "CHILD"
  | "PARENT"
  | "LEGAL_GUARDIAN"
  | "DEPENDENT";

export const PATIENTS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "patients",
  name: "Patients, Family, Guardians & Consent",
  boundedContext:
    "Independent patient subject identities, Kids/Adult/Senior age zones, emergency contacts, baseline safety summaries, family groups, verified guardian authority, caregiver relationships, explicit ReBAC consent grants, and append-only patient access audits.",
  status: "foundation_boundary",
  ownsTables: [
    "patients",
    "patient_emergency_contacts",
    "patient_baseline_profiles",
    "family_groups",
    "family_members",
    "family_invitations",
    "guardian_relationships",
    "caregiver_relationships",
    "patient_consent_grants",
    "patient_access_audit_events",
  ],
});
