import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./branches";
export * from "./invitations";
export * from "./members";
export * from "./onboarding";
export * from "./settings";
export * from "./validation";
export * from "./workspace";

export type OrganizationType =
  | "CLINIC"
  | "HOSPITAL"
  | "DIAGNOSTIC_CENTER"
  | "MEDICAL_PRACTICE"
  | "HEALTHCARE_ORGANIZATION"
  | "CORPORATE_HEALTH"
  | "PHARMACY";

export const ORGANIZATIONS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "organizations",
  name: "Organizations & Multi-Tenant Workspaces",
  boundedContext:
    "Multi-tenant clinic, hospital, diagnostic, medical practice, healthcare organization, and corporate workspaces, branches, seat memberships, invitations, onboarding compliance, and active workspace switching.",
  status: "foundation_boundary",
  ownsTables: [
    "organizations",
    "organization_branches",
    "organization_members",
    "organization_member_roles",
    "organization_invitations",
    "organization_settings",
    "organization_verification_events",
    "organization_onboarding_requests",
  ],
});
