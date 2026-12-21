import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  DEV_SUBSCRIPTION_CATALOG,
  getPlansByCategory,
} from "@/modules/subscriptions";
import {
  ACTIVE_OPERATIONAL_ORGANIZATION_ROLES,
  ASSIGNABLE_PLATFORM_ROLES,
  CLINICAL_PERMISSIONS,
  ORGANIZATION_PERMISSIONS,
  ORGANIZATION_ROLE_PERMISSIONS,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  RESERVED_INACTIVE_ORGANIZATION_ROLES,
  canAssignOrganizationRole,
  canManageOrganizationMember,
  createPreparedEntitlementEvaluator,
  evaluateClinicalRelationshipAccess,
  hasOrganizationPermission,
  hasPlatformPermission,
  isActiveOperationalOrganizationRole,
  isConsentGrantActive,
  isReservedFutureOrganizationRole,
} from "@/platform/authz";
import {
  POSTGRES_RLS_SESSION_KEYS,
  withSelfInvitationLookupTransaction,
  withSelfMembershipLookupTransaction,
} from "@/platform/db/tenant-context";
import { AuthorizationError } from "@/platform/errors";

const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const PATIENT_ID = "33333333-3333-4333-8333-333333333333";
const RECORD_ID = "44444444-4444-4444-8444-444444444444";

describe("STEP 05 Centralized RBAC, ReBAC, Entitlement Separation & RLS Lookup Units", () => {
  it("enforces least-privilege platform role matrix and denies unrestricted clinical access to SUPER_ADMIN", () => {
    expect(ASSIGNABLE_PLATFORM_ROLES).toEqual([
      "SUPER_ADMIN",
      "COMPLIANCE_ADMIN",
      "FINANCE_ADMIN",
      "SUPPORT_AGENT",
      "CONTENT_MODERATOR",
    ]);

    expect(PLATFORM_ROLE_PERMISSIONS.NONE).toEqual([]);

    // SUPER_ADMIN can manage platform roles, security audit, and operations — NEVER clinical records
    expect(
      hasPlatformPermission(
        ["SUPER_ADMIN"],
        PLATFORM_PERMISSIONS.PLATFORM_ROLES_MANAGE,
      ),
    ).toBe(true);
    expect(
      (PLATFORM_ROLE_PERMISSIONS.SUPER_ADMIN as readonly string[]).some((p) =>
        p.startsWith("clinical:"),
      ),
    ).toBe(false);

    // COMPLIANCE_ADMIN manages org & doctor verification, NOT platform roles or finance writes
    expect(
      hasPlatformPermission(
        ["COMPLIANCE_ADMIN"],
        PLATFORM_PERMISSIONS.ORG_ONBOARDING_REVIEW,
      ),
    ).toBe(true);
    expect(
      hasPlatformPermission(
        ["COMPLIANCE_ADMIN"],
        PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_REVIEW,
      ),
    ).toBe(true);
    expect(
      hasPlatformPermission(
        ["COMPLIANCE_ADMIN"],
        PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_QUEUE_READ,
      ),
    ).toBe(true);
    expect(
      hasPlatformPermission(
        ["COMPLIANCE_ADMIN"],
        PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
      ),
    ).toBe(true);
    expect(
      hasPlatformPermission(
        ["COMPLIANCE_ADMIN"],
        PLATFORM_PERMISSIONS.PLATFORM_ROLES_MANAGE,
      ),
    ).toBe(false);

    // FINANCE_ADMIN / SUPPORT_AGENT / CONTENT_MODERATOR strict boundaries
    expect(
      hasPlatformPermission(
        ["FINANCE_ADMIN"],
        PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
      ),
    ).toBe(true);
    expect(
      hasPlatformPermission(
        ["FINANCE_ADMIN"],
        PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_REVIEW,
      ),
    ).toBe(false);
    expect(
      hasPlatformPermission(
        ["FINANCE_ADMIN"],
        PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_QUEUE_READ,
      ),
    ).toBe(false);
    expect(
      hasPlatformPermission(
        ["SUPPORT_AGENT"],
        PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
      ),
    ).toBe(false);
    expect(
      hasPlatformPermission(
        ["CONTENT_MODERATOR"],
        PLATFORM_PERMISSIONS.PUBLIC_CONTENT_MODERATE,
      ),
    ).toBe(true);
    expect(
      hasPlatformPermission(
        ["CONTENT_MODERATOR"],
        PLATFORM_PERMISSIONS.PLATFORM_SECURITY_AUDIT_READ,
      ),
    ).toBe(false);

    // Multi-role union grants union of explicitly assigned permissions
    expect(
      hasPlatformPermission(
        ["SUPPORT_AGENT", "FINANCE_ADMIN"],
        PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
      ),
    ).toBe(true);
  });

  it("keeps reserved future organization roles strictly inactive with zero permissions", () => {
    expect(ACTIVE_OPERATIONAL_ORGANIZATION_ROLES).toEqual([
      "ORG_OWNER",
      "ORG_ADMIN",
      "CLINIC_MANAGER",
      "DOCTOR_MEMBER",
      "NURSE_STAFF",
      "RECEPTIONIST",
      "BILLING_STAFF",
    ]);
    expect(RESERVED_INACTIVE_ORGANIZATION_ROLES).toEqual([
      "LAB_TECHNICIAN",
      "PHARMACIST",
      "INVENTORY_MANAGER",
      "HR_MANAGER",
    ]);

    for (const reservedRole of RESERVED_INACTIVE_ORGANIZATION_ROLES) {
      expect(isReservedFutureOrganizationRole(reservedRole)).toBe(true);
      expect(isActiveOperationalOrganizationRole(reservedRole)).toBe(false);
      expect(ORGANIZATION_ROLE_PERMISSIONS[reservedRole]).toEqual([]);
      expect(
        hasOrganizationPermission(
          reservedRole,
          ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
        ),
      ).toBe(false);
    }

    // No organization role ever holds clinical:records:read / diagnosis / prescription permissions
    for (const role of Object.keys(ORGANIZATION_ROLE_PERMISSIONS) as Array<
      keyof typeof ORGANIZATION_ROLE_PERMISSIONS
    >) {
      const perms = ORGANIZATION_ROLE_PERMISSIONS[role] as readonly string[];
      expect(perms.some((p) => p.startsWith("clinical:"))).toBe(false);
    }
  });

  it("prevents organization role escalation and blocks generic assignment of ORG_OWNER or reserved roles", () => {
    expect(canAssignOrganizationRole("ORG_OWNER", "ORG_ADMIN")).toBe(true);
    expect(canAssignOrganizationRole("ORG_OWNER", "ORG_OWNER")).toBe(false);
    expect(canAssignOrganizationRole("ORG_OWNER", "PHARMACIST")).toBe(false);

    expect(canAssignOrganizationRole("ORG_ADMIN", "ORG_OWNER")).toBe(false);
    expect(canAssignOrganizationRole("ORG_ADMIN", "ORG_ADMIN")).toBe(false);
    expect(canAssignOrganizationRole("ORG_ADMIN", "CLINIC_MANAGER")).toBe(true);

    expect(canAssignOrganizationRole("CLINIC_MANAGER", "ORG_ADMIN")).toBe(false);
    expect(canAssignOrganizationRole("CLINIC_MANAGER", "DOCTOR_MEMBER")).toBe(true);
    expect(canAssignOrganizationRole("RECEPTIONIST", "RECEPTIONIST")).toBe(false);

    expect(canManageOrganizationMember("ORG_OWNER", "ORG_ADMIN")).toBe(true);
    expect(canManageOrganizationMember("ORG_OWNER", "ORG_OWNER")).toBe(false);
    expect(canManageOrganizationMember("ORG_ADMIN", "ORG_OWNER")).toBe(false);
    expect(canManageOrganizationMember("ORG_ADMIN", "ORG_ADMIN")).toBe(false);
    expect(canManageOrganizationMember("ORG_ADMIN", "CLINIC_MANAGER")).toBe(true);
  });

  it("defaults ReBAC clinical access to DENIED and validates consent expiration/revocation", () => {
    const now = new Date("2026-12-08T12:00:00Z");

    const superAdminAttempt = evaluateClinicalRelationshipAccess({
      actorUserId: ACTOR_ID,
      actorAccountActive: true,
      actorEmailVerified: true,
      actorMfaVerified: true,
      actorPlatformRoles: ["SUPER_ADMIN"],
      actorIsVerifiedDoctor: false,
      liveMedicalServicesEnabled: true,
      clinicalSharingModuleImplemented: true,
      targetPatientProfileId: PATIENT_ID,
      targetRecordId: RECORD_ID,
      requestedPermission: CLINICAL_PERMISSIONS.CLINICAL_RECORDS_READ,
      now,
    });
    expect(superAdminAttempt.allowed).toBe(false);
    expect(superAdminAttempt.reasonCode).toBe("DENIED_ADMIN_NO_CLINICAL_ACCESS");

    const disabledClinicalGate = evaluateClinicalRelationshipAccess({
      actorUserId: ACTOR_ID,
      actorAccountActive: true,
      actorEmailVerified: true,
      actorMfaVerified: true,
      actorPlatformRoles: [],
      actorIsVerifiedDoctor: true,
      liveMedicalServicesEnabled: false,
      clinicalSharingModuleImplemented: false,
      targetPatientProfileId: PATIENT_ID,
      requestedPermission: CLINICAL_PERMISSIONS.CLINICAL_RECORDS_READ,
      now,
    });
    expect(disabledClinicalGate.allowed).toBe(false);
    expect(disabledClinicalGate.reasonCode).toBe(
      "DENIED_LIVE_MEDICAL_SERVICES_DISABLED",
    );

    const activeGrant = {
      consentId: "consent-1",
      patientProfileId: PATIENT_ID,
      granteeUserId: ACTOR_ID,
      scope: [CLINICAL_PERMISSIONS.CLINICAL_RECORDS_READ],
      recordIds: [RECORD_ID],
      grantedAt: new Date("2026-12-01T00:00:00Z"),
      expiresAt: new Date("2026-12-09T00:00:00Z"),
      revokedAt: null,
    } as const;
    expect(
      isConsentGrantActive(
        activeGrant,
        ACTOR_ID,
        PATIENT_ID,
        CLINICAL_PERMISSIONS.CLINICAL_RECORDS_READ,
        now,
        RECORD_ID,
      ),
    ).toBe(true);

    // Expired consent
    expect(
      isConsentGrantActive(
        { ...activeGrant, expiresAt: new Date("2026-12-07T23:59:59Z") },
        ACTOR_ID,
        PATIENT_ID,
        CLINICAL_PERMISSIONS.CLINICAL_RECORDS_READ,
        now,
        RECORD_ID,
      ),
    ).toBe(false);

    // Revoked consent
    expect(
      isConsentGrantActive(
        { ...activeGrant, revokedAt: new Date("2026-12-08T01:00:00Z") },
        ACTOR_ID,
        PATIENT_ID,
        CLINICAL_PERMISSIONS.CLINICAL_RECORDS_READ,
        now,
        RECORD_ID,
      ),
    ).toBe(false);
  });

  it("preserves all 9 commercial subscription identifiers and separates commercial entitlements from security/clinical privileges", async () => {
    expect(DEV_SUBSCRIPTION_CATALOG.length).toBe(9);
    expect(getPlansByCategory("PATIENT").map((p) => p.tier)).toEqual([
      "FREE",
      "PLUS",
      "PREMIUM_FAMILY",
    ]);
    expect(getPlansByCategory("DOCTOR").map((p) => p.tier)).toEqual([
      "FREE",
      "PRO",
      "ELITE",
    ]);
    expect(getPlansByCategory("ENTERPRISE").map((p) => p.tier)).toEqual([
      "STARTER",
      "BUSINESS",
      "ENTERPRISE",
    ]);

    const evaluator = createPreparedEntitlementEvaluator({ maxStaffSeats: 5 });
    expect(evaluator.resolveSubscriptionOwnerType("PATIENT")).toBe(
      "INDIVIDUAL_USER",
    );
    expect(evaluator.resolveSubscriptionOwnerType("DOCTOR")).toBe(
      "INDIVIDUAL_USER",
    );
    expect(evaluator.resolveSubscriptionOwnerType("ENTERPRISE")).toBe(
      "ORGANIZATION_WORKSPACE",
    );

    const seatCheck = await evaluator.evaluateStaffSeatCapacity(
      "22222222-2222-4222-8222-222222222222",
      5,
    );
    expect(seatCheck.allowed).toBe(false);
    expect(seatCheck.remainingSeats).toBe(0);
  });

  it("validates self-membership and self-invitation lookup RLS transactions fail-closed", async () => {
    const executeRaw = vi.fn().mockResolvedValue(1);
    const fakeTx = { $executeRaw: executeRaw };
    const transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn(fakeTx),
    );
    const fakePrisma = { $transaction: transaction } as unknown as PrismaClient;

    await withSelfMembershipLookupTransaction(
      fakePrisma,
      { actorUserId: ACTOR_ID, requestId: "req-mem-1" },
      async () => "ok",
    );

    const memArgs = executeRaw.mock.calls[0] as unknown[];
    expect(memArgs.slice(1)).toEqual([
      POSTGRES_RLS_SESSION_KEYS.actorUserId,
      ACTOR_ID,
      POSTGRES_RLS_SESSION_KEYS.organizationId,
      POSTGRES_RLS_SESSION_KEYS.actorScope,
      POSTGRES_RLS_SESSION_KEYS.actorEmail,
      POSTGRES_RLS_SESSION_KEYS.requestId,
      "req-mem-1",
    ]);

    await withSelfInvitationLookupTransaction(
      fakePrisma,
      {
        actorUserId: ACTOR_ID,
        actorEmail: "Doctor.Example@medisphere.test",
        requestId: "req-inv-1",
      },
      async () => "ok",
    );

    const invArgs = executeRaw.mock.calls[1] as unknown[];
    expect(invArgs.slice(1)).toEqual([
      POSTGRES_RLS_SESSION_KEYS.actorUserId,
      ACTOR_ID,
      POSTGRES_RLS_SESSION_KEYS.organizationId,
      POSTGRES_RLS_SESSION_KEYS.actorScope,
      POSTGRES_RLS_SESSION_KEYS.actorEmail,
      "doctor.example@medisphere.test",
      POSTGRES_RLS_SESSION_KEYS.requestId,
      "req-inv-1",
    ]);

    await expect(
      withSelfInvitationLookupTransaction(
        fakePrisma,
        {
          actorUserId: ACTOR_ID,
          actorEmail: "not-an-email",
          requestId: "req-inv-bad",
        },
        async () => "fail",
      ),
    ).rejects.toThrow(AuthorizationError);
  });
});
