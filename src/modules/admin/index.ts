import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./roles";

export const ADMIN_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "admin",
  name: "Platform Administration & Compliance",
  boundedContext:
    "Platform role assignments, compliance review queues, doctor BMDC verification review, organization onboarding & lifecycle supervision, and immutable audit inspection.",
  status: "foundation_boundary",
  ownsTables: [
    "platform_role_assignments",
    "audit_events",
    "security_events",
  ],
});
