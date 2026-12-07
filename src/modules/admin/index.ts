import type { ModuleBoundaryDescriptor } from "@/types/common";

export const ADMIN_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "admin",
  name: "Platform Administration & Compliance",
  boundedContext:
    "Doctor BMDC verification review, commercial plan/coupon administration, settlement reconciliation, and immutable audit inspection.",
  status: "foundation_boundary",
  ownsTables: ["audit_logs", "feature_flags", "admin_actions"],
});
