import type {
  AnyOrganizationRole,
  OrganizationRole,
  PlatformRole,
  ReservedOrganizationRole,
} from "@/types/common";

/**
 * Centralized MediSphere Permission Registry & Role-Permission Matrix (STEP 05).
 *
 * Security Invariants:
 * 1. Deny-by-default: any action not explicitly mapped to a role is DENIED.
 * 2. Platform SUPER_ADMIN manages platform operations, roles, and audit review,
 *    but NEVER automatically receives unrestricted access to private patient clinical records.
 * 3. Organization roles NEVER independently confer medical diagnosis, prescribing,
 *    treatment, or private clinical record access.
 * 4. Reserved future organization roles (`LAB_TECHNICIAN`, `PHARMACIST`,
 *    `INVENTORY_MANAGER`, `HR_MANAGER`) hold ZERO operational permissions in STEP 05.
 * 5. Commercial subscription plans are completely separated from this registry.
 */

export const PLATFORM_PERMISSIONS = Object.freeze({
  PLATFORM_ROLES_READ: "platform:roles:read",
  PLATFORM_ROLES_MANAGE: "platform:roles:manage",
  PLATFORM_SECURITY_AUDIT_READ: "platform:security:audit:read",
  ORG_ONBOARDING_QUEUE_READ: "platform:organizations:queue:read",
  ORG_ONBOARDING_REVIEW: "platform:organizations:review",
  ORG_LIFECYCLE_MANAGE: "platform:organizations:lifecycle:manage",
  DOCTOR_VERIFICATION_QUEUE_READ: "platform:doctors:queue:read",
  DOCTOR_VERIFICATION_REVIEW: "platform:doctors:review",
  GUARDIAN_VERIFICATION_QUEUE_READ: "platform:guardians:queue:read",
  GUARDIAN_VERIFICATION_REVIEW: "platform:guardians:review",
  FINANCE_OPERATIONS_READ: "platform:finance:read",
  FINANCE_OPERATIONS_MANAGE: "platform:finance:manage",
  SUPPORT_ACCOUNT_ASSIST_READ: "platform:support:read",
  PUBLIC_CONTENT_MODERATE: "platform:content:moderate",
} as const);

export type PlatformPermission =
  (typeof PLATFORM_PERMISSIONS)[keyof typeof PLATFORM_PERMISSIONS];

export const ORGANIZATION_PERMISSIONS = Object.freeze({
  // Organization settings
  ORG_SETTINGS_READ: "org:settings:read",
  ORG_SETTINGS_WRITE: "org:settings:write",
  // Branch management
  ORG_BRANCHES_READ: "org:branches:read",
  ORG_BRANCHES_MANAGE: "org:branches:manage",
  // Staff management
  ORG_MEMBERS_READ: "org:members:read",
  ORG_MEMBERS_MANAGE: "org:members:manage",
  ORG_OWNERSHIP_TRANSFER: "org:ownership:transfer",
  // Membership invitations
  ORG_INVITATIONS_READ: "org:invitations:read",
  ORG_INVITATIONS_MANAGE: "org:invitations:manage",
  // Scheduling administration
  ORG_SCHEDULING_READ: "org:scheduling:read",
  ORG_SCHEDULING_MANAGE: "org:scheduling:manage",
  // Billing administration
  ORG_BILLING_READ: "org:billing:read",
  ORG_BILLING_MANAGE: "org:billing:manage",
  // Organization analytics
  ORG_ANALYTICS_READ: "org:analytics:read",
  // Compliance workflows
  ORG_COMPLIANCE_READ: "org:compliance:read",
  ORG_COMPLIANCE_SUBMIT: "org:compliance:submit",
} as const);

export type OrganizationPermission =
  (typeof ORGANIZATION_PERMISSIONS)[keyof typeof ORGANIZATION_PERMISSIONS];

/**
 * Reserved clinical permissions — NEVER mapped to platform or organization roles.
 * Evaluated exclusively via ReBAC + verified doctor credentials + explicit patient
 * consent + `LIVE_MEDICAL_SERVICES_ENABLED` safety gate (deferred to STEP 07/10).
 */
export const CLINICAL_PERMISSIONS = Object.freeze({
  CLINICAL_RECORDS_READ: "clinical:records:read",
  CLINICAL_DIAGNOSIS_WRITE: "clinical:diagnosis:write",
  CLINICAL_PRESCRIPTION_WRITE: "clinical:prescription:write",
} as const);

export type ClinicalPermission =
  (typeof CLINICAL_PERMISSIONS)[keyof typeof CLINICAL_PERMISSIONS];

export type AnyPermission =
  | PlatformPermission
  | OrganizationPermission
  | ClinicalPermission;

export type PlatformRoleCodeWithNone = PlatformRole | "NONE";

export const ASSIGNABLE_PLATFORM_ROLES: readonly PlatformRole[] = Object.freeze([
  "SUPER_ADMIN",
  "COMPLIANCE_ADMIN",
  "FINANCE_ADMIN",
  "SUPPORT_AGENT",
  "CONTENT_MODERATOR",
]);

/**
 * Centralized Platform Role -> Permission Matrix.
 * Note: `PLATFORM_ADMIN` is preserved as a backward-compatible STEP 04 alias
 * equivalent to `SUPER_ADMIN`. Neither receives any `clinical:*` permission.
 */
const SUPER_ADMIN_PERMISSIONS: readonly PlatformPermission[] = Object.freeze([
  PLATFORM_PERMISSIONS.PLATFORM_ROLES_READ,
  PLATFORM_PERMISSIONS.PLATFORM_ROLES_MANAGE,
  PLATFORM_PERMISSIONS.PLATFORM_SECURITY_AUDIT_READ,
  PLATFORM_PERMISSIONS.ORG_ONBOARDING_QUEUE_READ,
  PLATFORM_PERMISSIONS.ORG_ONBOARDING_REVIEW,
  PLATFORM_PERMISSIONS.ORG_LIFECYCLE_MANAGE,
  PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_QUEUE_READ,
  PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_REVIEW,
  PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_QUEUE_READ,
  PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
  PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
  PLATFORM_PERMISSIONS.SUPPORT_ACCOUNT_ASSIST_READ,
  PLATFORM_PERMISSIONS.PUBLIC_CONTENT_MODERATE,
]);

export const PLATFORM_ROLE_PERMISSIONS: Readonly<
  Record<PlatformRoleCodeWithNone, readonly PlatformPermission[]>
> = Object.freeze({
  NONE: Object.freeze([]),
  SUPER_ADMIN: SUPER_ADMIN_PERMISSIONS,
  PLATFORM_ADMIN: SUPER_ADMIN_PERMISSIONS,
  COMPLIANCE_ADMIN: Object.freeze([
    PLATFORM_PERMISSIONS.PLATFORM_SECURITY_AUDIT_READ,
    PLATFORM_PERMISSIONS.ORG_ONBOARDING_QUEUE_READ,
    PLATFORM_PERMISSIONS.ORG_ONBOARDING_REVIEW,
    PLATFORM_PERMISSIONS.ORG_LIFECYCLE_MANAGE,
    PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_QUEUE_READ,
    PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_REVIEW,
    PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_QUEUE_READ,
    PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
  ]),
  FINANCE_ADMIN: Object.freeze([
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    PLATFORM_PERMISSIONS.PLATFORM_SECURITY_AUDIT_READ,
  ]),
  SUPPORT_AGENT: Object.freeze([
    PLATFORM_PERMISSIONS.SUPPORT_ACCOUNT_ASSIST_READ,
    PLATFORM_PERMISSIONS.ORG_ONBOARDING_QUEUE_READ,
  ]),
  CONTENT_MODERATOR: Object.freeze([
    PLATFORM_PERMISSIONS.PUBLIC_CONTENT_MODERATE,
  ]),
});

export const ACTIVE_OPERATIONAL_ORGANIZATION_ROLES: readonly OrganizationRole[] =
  Object.freeze([
    "ORG_OWNER",
    "ORG_ADMIN",
    "CLINIC_MANAGER",
    "DOCTOR_MEMBER",
    "NURSE_STAFF",
    "RECEPTIONIST",
    "BILLING_STAFF",
  ]);

export const RESERVED_INACTIVE_ORGANIZATION_ROLES: readonly ReservedOrganizationRole[] =
  Object.freeze([
    "LAB_TECHNICIAN",
    "PHARMACIST",
    "INVENTORY_MANAGER",
    "HR_MANAGER",
  ]);

/**
 * Centralized Organization Role -> Permission Matrix.
 * Reserved future roles deliberately carry ZERO permissions until their
 * respective domain modules are implemented and security-tested.
 */
export const ORGANIZATION_ROLE_PERMISSIONS: Readonly<
  Record<AnyOrganizationRole, readonly OrganizationPermission[]>
> = Object.freeze({
  ORG_OWNER: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_READ,
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_WRITE,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_READ,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_OWNERSHIP_TRANSFER,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_READ,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_READ,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_ANALYTICS_READ,
    ORGANIZATION_PERMISSIONS.ORG_COMPLIANCE_READ,
    ORGANIZATION_PERMISSIONS.ORG_COMPLIANCE_SUBMIT,
  ]),
  ORG_ADMIN: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_READ,
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_WRITE,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_READ,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_READ,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_READ,
    ORGANIZATION_PERMISSIONS.ORG_ANALYTICS_READ,
    ORGANIZATION_PERMISSIONS.ORG_COMPLIANCE_READ,
    ORGANIZATION_PERMISSIONS.ORG_COMPLIANCE_SUBMIT,
  ]),
  CLINIC_MANAGER: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_READ,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_READ,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_READ,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_MANAGE,
    ORGANIZATION_PERMISSIONS.ORG_ANALYTICS_READ,
    ORGANIZATION_PERMISSIONS.ORG_COMPLIANCE_READ,
  ]),
  DOCTOR_MEMBER: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_READ,
  ]),
  NURSE_STAFF: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_READ,
  ]),
  RECEPTIONIST: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_READ,
    ORGANIZATION_PERMISSIONS.ORG_SCHEDULING_MANAGE,
  ]),
  BILLING_STAFF: Object.freeze([
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_READ,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_MANAGE,
  ]),
  // Reserved future roles — strictly inactive / zero permissions in STEP 05
  LAB_TECHNICIAN: Object.freeze([]),
  PHARMACIST: Object.freeze([]),
  INVENTORY_MANAGER: Object.freeze([]),
  HR_MANAGER: Object.freeze([]),
});

const ORGANIZATION_ROLE_RANK: Readonly<Record<AnyOrganizationRole, number>> =
  Object.freeze({
    ORG_OWNER: 100,
    ORG_ADMIN: 80,
    CLINIC_MANAGER: 60,
    DOCTOR_MEMBER: 40,
    NURSE_STAFF: 30,
    BILLING_STAFF: 30,
    RECEPTIONIST: 20,
    LAB_TECHNICIAN: 0,
    PHARMACIST: 0,
    INVENTORY_MANAGER: 0,
    HR_MANAGER: 0,
  });

export function isActiveOperationalOrganizationRole(
  role: string,
): role is OrganizationRole {
  return (ACTIVE_OPERATIONAL_ORGANIZATION_ROLES as readonly string[]).includes(
    role,
  );
}

export function isReservedFutureOrganizationRole(
  role: string,
): role is ReservedOrganizationRole {
  return (RESERVED_INACTIVE_ORGANIZATION_ROLES as readonly string[]).includes(
    role,
  );
}

export function hasPlatformPermission(
  roles: readonly PlatformRoleCodeWithNone[],
  permission: PlatformPermission,
): boolean {
  return roles.some((role) => {
    const allowed = PLATFORM_ROLE_PERMISSIONS[role];
    return Array.isArray(allowed) && allowed.includes(permission);
  });
}

export function hasOrganizationPermission(
  role: AnyOrganizationRole | null | undefined,
  permission: OrganizationPermission,
): boolean {
  if (!role) return false;
  const allowed = ORGANIZATION_ROLE_PERMISSIONS[role];
  return Array.isArray(allowed) && allowed.includes(permission);
}

/**
 * Prevents privilege escalation when inviting or modifying organization staff:
 * - Reserved inactive future roles can NEVER be assigned in STEP 05.
 * - `ORG_OWNER` can NEVER be assigned via invitation or generic role update
 *   (ownership transfer requires the dedicated transactional MFA workflow).
 * - Only `ORG_OWNER` may assign `ORG_ADMIN`.
 * - `ORG_ADMIN` may assign `CLINIC_MANAGER`, `DOCTOR_MEMBER`, `NURSE_STAFF`,
 *   `RECEPTIONIST`, `BILLING_STAFF`.
 * - `CLINIC_MANAGER` may invite/assign `DOCTOR_MEMBER`, `NURSE_STAFF`,
 *   `RECEPTIONIST`, `BILLING_STAFF` only.
 */
export function canAssignOrganizationRole(
  actorRole: AnyOrganizationRole,
  targetRole: AnyOrganizationRole,
): boolean {
  if (!isActiveOperationalOrganizationRole(actorRole)) return false;
  if (!isActiveOperationalOrganizationRole(targetRole)) return false;
  if (targetRole === "ORG_OWNER") return false;

  if (actorRole === "ORG_OWNER") {
    return true;
  }
  if (actorRole === "ORG_ADMIN") {
    return targetRole !== "ORG_ADMIN";
  }
  if (actorRole === "CLINIC_MANAGER") {
    return (
      targetRole === "DOCTOR_MEMBER" ||
      targetRole === "NURSE_STAFF" ||
      targetRole === "RECEPTIONIST" ||
      targetRole === "BILLING_STAFF"
    );
  }
  return false;
}

/**
 * Determines whether `actorRole` may suspend, remove, or edit an existing member
 * holding `targetCurrentRole`. Actors cannot modify peers of equal or higher rank.
 */
export function canManageOrganizationMember(
  actorRole: AnyOrganizationRole,
  targetCurrentRole: AnyOrganizationRole,
): boolean {
  if (!isActiveOperationalOrganizationRole(actorRole)) return false;
  if (targetCurrentRole === "ORG_OWNER") return false;
  return ORGANIZATION_ROLE_RANK[actorRole] > ORGANIZATION_ROLE_RANK[targetCurrentRole];
}
