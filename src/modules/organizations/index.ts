import type { ModuleBoundaryDescriptor } from "@/types/common";

export type OrganizationType =
  | "CLINIC"
  | "HOSPITAL"
  | "DIAGNOSTIC_CENTER"
  | "CORPORATE_HEALTH";

export const ORGANIZATIONS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "organizations",
  name: "Organizations & Multi-Tenant Workspaces",
  boundedContext:
    "Multi-tenant clinic, hospital, diagnostic, and corporate workspaces, branches, seat memberships, and invitations.",
  status: "foundation_boundary",
  ownsTables: [
    "organizations",
    "organization_branches",
    "organization_members",
    "organization_invitations",
  ],
});
