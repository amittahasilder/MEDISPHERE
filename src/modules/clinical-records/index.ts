import type { ModuleBoundaryDescriptor } from "@/types/common";

export type ClinicalRecordAccessBasis =
  | "PATIENT_SELF"
  | "LEGAL_GUARDIAN"
  | "ACTIVE_CARE_RELATIONSHIP"
  | "EXPLICIT_PATIENT_CONSENT"
  | "AUDITED_BREAK_GLASS";

export const CLINICAL_RECORDS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "clinical-records",
  name: "Clinical Records & Consent",
  boundedContext:
    "Consent-gated synthetic clinical records, lawful patient self-access/export (never blocked by subscription expiry), and care relationships.",
  status: "foundation_boundary",
  ownsTables: [
    "clinical_records",
    "prescriptions",
    "care_relationships",
    "record_access_grants",
  ],
});
