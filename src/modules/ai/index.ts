import type { ModuleBoundaryDescriptor } from "@/types/common";

export type AiSafetyClassification =
  | "NON_CLINICAL_ADMINISTRATIVE"
  | "PATIENT_CLINICAL_RESTRICTED";

export const AI_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "ai",
  name: "AI Services & Clinical Governance",
  boundedContext:
    "Patient-specific clinical AI remains hard-disabled behind CLINICAL_AI_ENABLED=false and platform release gates until regulatory and clinical safety approval.",
  status: "disabled_by_safety_gate",
  ownsTables: ["ai_interaction_logs", "ai_safety_evaluations"],
});
