import type { ModuleBoundaryDescriptor } from "@/types/common";

export type ConsultationModality = "IN_PERSON" | "TELEHEALTH_VIDEO" | "AUDIO";

export const CONSULTATIONS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "consultations",
  name: "Consultations & Care Encounters",
  boundedContext:
    "Clinical encounter workflows and encounter-linked consultation orders (live medical services disabled by fail-closed safety gate).",
  status: "disabled_by_safety_gate",
  ownsTables: ["consultations", "consultation_notes"],
});
