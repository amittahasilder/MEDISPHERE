import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./baseline-health-service";
export * from "./caregiver-service";
export * from "./consent-service";
export * from "./domain/age-zones";
export * from "./domain/rebac-policy";
export * from "./emergency-contact-service";
export * from "./family-invitation-service";
export * from "./family-service";
export * from "./guardian-service";
export * from "./patient-api-helpers";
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
  name: "Patients, Family, Guardians, Caregivers & Consent",
  boundedContext:
    "Independent patient subject identities, Kids/Adult/Senior age zones, emergency contacts, non-diagnostic baseline health summaries with provenance, family groups, verified guardian authority, caregiver delegation, explicit category-scoped ReBAC consent grants, and append-only patient access audits.",
  status: "foundation_boundary",
  ownsTables: [
    "patients",
    "patient_emergency_contacts",
    "patient_baseline_profiles",
    "patient_baseline_history_events",
    "family_groups",
    "family_members",
    "family_invitations",
    "guardian_relationships",
    "guardian_verification_events",
    "caregiver_relationships",
    "caregiver_invitations",
    "caregiver_relationship_events",
    "patient_consent_grants",
    "patient_consent_events",
    "patient_access_audit_events",
  ],
});
