import type { ModuleBoundaryDescriptor } from "@/types/common";

export type FamilyMemberRelationship =
  | "PRIMARY_OWNER"
  | "SPOUSE"
  | "CHILD"
  | "PARENT"
  | "LEGAL_GUARDIAN"
  | "DEPENDENT";

export const PATIENTS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "patients",
  name: "Patients & Family Groups",
  boundedContext:
    "Patient profiles, synthetic development demographics, emergency contacts, and Premium Family workspace memberships.",
  status: "foundation_boundary",
  ownsTables: ["patient_profiles", "family_groups", "family_members"],
});
