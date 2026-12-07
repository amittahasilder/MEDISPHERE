import type { ModuleBoundaryDescriptor } from "@/types/common";

export type HealthcareIntegrationKind =
  | "HL7_FHIR"
  | "DIAGNOSTIC_LAB"
  | "PHARMACY_NETWORK"
  | "DGHS_SHR";

export const INTEGRATIONS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "integrations",
  name: "Healthcare Integrations",
  boundedContext:
    "Future standards-based adapters for HL7 FHIR, diagnostic laboratories, pharmacy networks, and Bangladesh DGHS/SHR interoperability.",
  status: "foundation_boundary",
  ownsTables: ["integration_connections", "integration_sync_jobs"],
});
