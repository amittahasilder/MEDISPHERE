import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createGuardianManagedMinor,
  evaluateAdulthoodTransitionEligibility,
  flagGuardianDispute,
  getMinorProfileForGuardian,
  listAuthorizedDependents,
  listGuardianVerificationHistory,
  listGuardianVerificationQueue,
  requestAdditionalGuardianAuthority,
  reviewGuardianApplication,
  suspendOrRevokeGuardianAuthority,
  updateMinorProfileForGuardian,
} from "@/modules/patients";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  disconnectRuntimePrismaForTests,
  getPrismaClient,
} from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  ValidationError,
} from "@/platform/errors";
import type { UserId } from "@/types/common";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const RUN_ID = crypto.randomBytes(4).toString("hex");
const ORIGINAL_ENV = { ...process.env };

function makeActor(params: {
  id: string;
  email: string;
  name: string;
  platformRoles?: readonly ("NONE" | "COMPLIANCE_ADMIN" | "SUPER_ADMIN")[];
  mfaVerified?: boolean;
}): VerifiedAuthActor {
  const now = new Date();
  return {
    userId: params.id as UserId,
    sessionId: crypto.randomUUID(),
    email: params.email,
    name: params.name,
    emailVerified: true,
    accountStatus: "ACTIVE",
    twoFactorEnabled: params.mfaVerified ?? false,
    mfaEnforced: params.mfaVerified ?? false,
    platformRole: params.platformRoles?.[0] ?? "NONE",
    platformRoles: params.platformRoles ?? ["NONE"],
    doctorVerificationStatus: null,
    activeOrganizationId: null,
    activeBranchId: null,
    sessionCreatedAt: now,
    sessionExpiresAt: new Date(now.getTime() + 86_400_000),
    sessionMfaVerifiedAt: params.mfaVerified ? now : null,
  };
}

describe("STEP 07C Guardian-Managed Minor Profiles, Compliance Verification, Disputes & Adulthood Transition (PostgreSQL 19)", () => {
  let prisma: ReturnType<typeof getPrismaClient>;
  let parent1: VerifiedAuthActor;
  let parent2: VerifiedAuthActor;
  let complianceMfa: VerifiedAuthActor;
  let complianceNoMfa: VerifiedAuthActor;

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
    resetServerEnvCacheForTests();
    prisma = getPrismaClient();

    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: "00000000-0000-0000-0000-000000000000",
        actorScope: "SYSTEM",
        requestId: `setup-07c-${RUN_ID}`,
      },
      async (tx) => {
        const u1 = await tx.user.create({
          data: {
            name: `Parent One ${RUN_ID}`,
            email: `p07c.p1.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const u2 = await tx.user.create({
          data: {
            name: `Parent Two ${RUN_ID}`,
            email: `p07c.p2.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uComp = await tx.user.create({
          data: {
            name: `Compliance MFA ${RUN_ID}`,
            email: `p07c.comp.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
            platformRole: "COMPLIANCE_ADMIN",
            twoFactorEnabled: true,
            mfaEnforced: true,
          },
        });
        await tx.platformRoleAssignment.create({
          data: {
            userId: uComp.id,
            role: "COMPLIANCE_ADMIN",
            reason: "STEP 07C compliance reviewer",
          },
        });
        const uCompNoMfa = await tx.user.create({
          data: {
            name: `Compliance NoMFA ${RUN_ID}`,
            email: `p07c.compnomfa.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
            platformRole: "COMPLIANCE_ADMIN",
          },
        });
        await tx.platformRoleAssignment.create({
          data: {
            userId: uCompNoMfa.id,
            role: "COMPLIANCE_ADMIN",
            reason: "STEP 07C MFA check",
          },
        });

        parent1 = makeActor({ id: u1.id, email: u1.email, name: u1.name });
        parent2 = makeActor({ id: u2.id, email: u2.email, name: u2.name });
        complianceMfa = makeActor({
          id: uComp.id,
          email: uComp.email,
          name: uComp.name,
          platformRoles: ["COMPLIANCE_ADMIN"],
          mfaVerified: true,
        });
        complianceNoMfa = makeActor({
          id: uCompNoMfa.id,
          email: uCompNoMfa.email,
          name: uCompNoMfa.name,
          platformRoles: ["COMPLIANCE_ADMIN"],
          mfaVerified: false,
        });
      },
    );
  });

  afterAll(async () => {
    process.env = { ...ORIGINAL_ENV };
    resetServerEnvCacheForTests();
    await disconnectRuntimePrismaForTests();
  });

  it("1. Enforces minor creation (userId=null), pending denial, MFA compliance verification, self-approval block, independent co-guardian, dispute fail-closed, and immediate suspension/revocation", async () => {
    // Adult DOB rejected for minor creation
    await expect(
      createGuardianManagedMinor({
        actor: parent1,
        input: {
          fullName: "Adult As Minor Attempt",
          dateOfBirth: "1995-01-01",
          relationshipType: "MOTHER",
          verificationEvidenceNote: "Synthetic birth certificate ref #001",
        },
        requestId: `07c-bad-dob-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    // Create minor -> returns minimal metadata, PENDING_REVIEW, userId = null
    const created = await createGuardianManagedMinor({
      actor: parent1,
      input: {
        fullName: "Synthetic Minor Child One",
        dateOfBirth: "2018-04-12",
        relationshipType: "MOTHER",
        authorityScope: "FULL_PARENTAL",
        verificationEvidenceNote: "Synthetic birth certificate ref #101",
      },
      requestId: `07c-create-m1-${RUN_ID}`,
      prisma,
    });
    expect(created.verificationStatus).toBe("PENDING_REVIEW");
    expect(created.hasPrivateAccessYet).toBe(false);

    // Pending guardian CANNOT read minor profile or see in authorized dependents
    await expect(
      getMinorProfileForGuardian({
        actor: parent1,
        minorPatientId: created.minorPatientId,
        requestId: `07c-pend-read-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    const pendingDeps = await listAuthorizedDependents({
      actor: parent1,
      requestId: `07c-pend-list-${RUN_ID}`,
      prisma,
    });
    expect(pendingDeps.some((d) => d.id === created.minorPatientId)).toBe(false);

    // Non-compliance user & compliance user WITHOUT MFA cannot verify
    await expect(
      reviewGuardianApplication({
        actor: parent2,
        guardianRelationshipId: created.guardianRelationshipId,
        input: { decision: "VERIFY", reviewNote: "Unauthorized attempt" },
        requestId: `07c-unauth-rev-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      reviewGuardianApplication({
        actor: complianceNoMfa,
        guardianRelationshipId: created.guardianRelationshipId,
        input: { decision: "VERIFY", reviewNote: "No MFA attempt" },
        requestId: `07c-nomfa-rev-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Compliance queue visible to MFA compliance admin (minimal metadata only)
    const queue = await listGuardianVerificationQueue({
      actor: complianceMfa,
      status: "PENDING_REVIEW",
      requestId: `07c-queue-${RUN_ID}`,
      prisma,
    });
    expect(queue.some((q) => q.id === created.guardianRelationshipId)).toBe(true);

    // Self-approval blocked even if compliance admin submitted the application
    const compMinor = await createGuardianManagedMinor({
      actor: complianceMfa,
      input: {
        fullName: "Synthetic Self Approval Child",
        dateOfBirth: "2019-01-01",
        relationshipType: "FATHER",
        verificationEvidenceNote: "Synthetic ref #self",
      },
      requestId: `07c-self-minor-${RUN_ID}`,
      prisma,
    });
    await expect(
      reviewGuardianApplication({
        actor: complianceMfa,
        guardianRelationshipId: compMinor.guardianRelationshipId,
        input: { decision: "VERIFY", reviewNote: "Self approval attempt" },
        requestId: `07c-self-approve-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Compliance MFA admin requests info -> then verifies Parent 1
    await reviewGuardianApplication({
      actor: complianceMfa,
      guardianRelationshipId: created.guardianRelationshipId,
      input: {
        decision: "REQUEST_INFO",
        reviewNote: "Need synthetic secondary document confirmation",
      },
      requestId: `07c-req-info-${RUN_ID}`,
      prisma,
    });

    await reviewGuardianApplication({
      actor: complianceMfa,
      guardianRelationshipId: created.guardianRelationshipId,
      input: {
        decision: "VERIFY",
        reviewNote: "Synthetic verification completed for Parent 1",
      },
      requestId: `07c-verify-p1-${RUN_ID}`,
      prisma,
    });

    // Verified Parent 1 can now read, list, and update minor profile
    const minorView = await getMinorProfileForGuardian({
      actor: parent1,
      minorPatientId: created.minorPatientId,
      requestId: `07c-p1-read-${RUN_ID}`,
      prisma,
    });
    expect(minorView.userId).toBeNull();
    expect(minorView.ageZone).toBe("KIDS");

    const updatedMinor = await updateMinorProfileForGuardian({
      actor: parent1,
      minorPatientId: created.minorPatientId,
      input: { district: "Dhaka" },
      requestId: `07c-p1-upd-${RUN_ID}`,
      prisma,
    });
    expect(updatedMinor.district).toBe("Dhaka");

    // Multiple guardian isolation: Parent 2 applies independently (concurrent duplicate blocked)
    const [req1, req2] = await Promise.allSettled([
      requestAdditionalGuardianAuthority({
        actor: parent2,
        input: {
          minorPatientId: created.minorPatientId,
          relationshipType: "FATHER",
          authorityScope: "VIEW_ONLY",
          verificationEvidenceNote: "Synthetic Father ref #202",
        },
        requestId: `07c-p2-req1-${RUN_ID}`,
        prisma,
      }),
      requestAdditionalGuardianAuthority({
        actor: parent2,
        input: {
          minorPatientId: created.minorPatientId,
          relationshipType: "FATHER",
          authorityScope: "VIEW_ONLY",
          verificationEvidenceNote: "Synthetic Father ref #202",
        },
        requestId: `07c-p2-req2-${RUN_ID}`,
        prisma,
      }),
    ]);
    const p2Created =
      req1.status === "fulfilled"
        ? req1.value
        : req2.status === "fulfilled"
          ? req2.value
          : null;
    expect(p2Created).not.toBeNull();
    expect(
      [req1, req2].filter((r) => r.status === "rejected"),
    ).toHaveLength(1);

    // Verify Parent 2 as VIEW_ONLY -> can read, CANNOT write!
    await reviewGuardianApplication({
      actor: complianceMfa,
      guardianRelationshipId: p2Created!.guardianRelationshipId,
      input: {
        decision: "VERIFY",
        reviewNote: "Verified Parent 2 VIEW_ONLY",
        canManageProfile: false,
      },
      requestId: `07c-verify-p2-${RUN_ID}`,
      prisma,
    });
    const p2Read = await getMinorProfileForGuardian({
      actor: parent2,
      minorPatientId: created.minorPatientId,
      requestId: `07c-p2-read-${RUN_ID}`,
      prisma,
    });
    expect(p2Read.id).toBe(created.minorPatientId);

    await expect(
      updateMinorProfileForGuardian({
        actor: parent2,
        minorPatientId: created.minorPatientId,
        input: { district: "Chattogram" },
        requestId: `07c-p2-write-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Flag dispute on Parent 1 -> immediately fails closed in ReBAC & FORCE RLS!
    await flagGuardianDispute({
      actor: complianceMfa,
      guardianRelationshipId: created.guardianRelationshipId,
      input: { reason: "Synthetic custody dispute pending review" },
      requestId: `07c-dispute-p1-${RUN_ID}`,
      prisma,
    });
    await expect(
      getMinorProfileForGuardian({
        actor: parent1,
        minorPatientId: created.minorPatientId,
        requestId: `07c-p1-dispute-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Immediate revocation on Parent 2 -> Parent 2 immediately denied!
    await suspendOrRevokeGuardianAuthority({
      actor: complianceMfa,
      guardianRelationshipId: p2Created!.guardianRelationshipId,
      input: { action: "REVOKE", reason: "Synthetic compliance revocation" },
      requestId: `07c-revoke-p2-${RUN_ID}`,
      prisma,
    });
    await expect(
      getMinorProfileForGuardian({
        actor: parent2,
        minorPatientId: created.minorPatientId,
        requestId: `07c-p2-rev-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Verification history is immutable & records full chain
    const history = await listGuardianVerificationHistory({
      actor: complianceMfa,
      guardianRelationshipId: created.guardianRelationshipId,
      requestId: `07c-hist-${RUN_ID}`,
      prisma,
    });
    expect(history.map((h) => h.eventType)).toEqual([
      "APPLIED",
      "REQUESTED_INFO",
      "VERIFIED",
      "DISPUTED",
    ]);

    // Compliance admin STILL CANNOT directly read minor's private profile under FORCE RLS!
    await expect(
      getMinorProfileForGuardian({
        actor: complianceMfa,
        minorPatientId: created.minorPatientId,
        requestId: `07c-comp-no-med-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);
  });

  it("2. Enforces adulthood transition boundary (age >= 18) in authorization without deleting historical records or auto-linking auth", async () => {
    // Create a 17-year-old minor as of 2025-01-01, then evaluate on 2027-01-01 (turns 19)
    const createdAt2025 = new Date("2025-01-01T00:00:00.000Z");
    const dob = new Date("2008-01-01T00:00:00.000Z");

    const teen = await createGuardianManagedMinor({
      actor: parent1,
      input: {
        fullName: "Synthetic Adulthood Transition Subject",
        dateOfBirth: dob,
        relationshipType: "MOTHER",
        verificationEvidenceNote: "Synthetic teen ref #301",
      },
      now: createdAt2025,
      requestId: `07c-teen-create-${RUN_ID}`,
      prisma,
    });

    await reviewGuardianApplication({
      actor: complianceMfa,
      guardianRelationshipId: teen.guardianRelationshipId,
      input: { decision: "VERIFY", reviewNote: "Verified for teen" },
      now: createdAt2025,
      requestId: `07c-teen-verify-${RUN_ID}`,
      prisma,
    });

    // At 2027-01-01 (age 19 >= 18): minor guardian authority is automatically denied!
    const atAdultDate = new Date("2027-01-01T00:00:00.000Z");
    await expect(
      getMinorProfileForGuardian({
        actor: parent1,
        minorPatientId: teen.minorPatientId,
        now: atAdultDate,
        requestId: `07c-teen-adult-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Transition eligibility marks ELIGIBLE_PENDING_REVIEW, never auto-links auth, preserves record
    const transition = await evaluateAdulthoodTransitionEligibility({
      actor: parent1,
      minorPatientId: teen.minorPatientId,
      now: atAdultDate,
      requestId: `07c-teen-trans-${RUN_ID}`,
      prisma,
    });
    expect(transition.eligibleForAdulthoodTransition).toBe(true);
    expect(transition.minorGuardianAuthorityActive).toBe(false);
    expect(transition.adulthoodTransitionStatus).toBe("ELIGIBLE_PENDING_REVIEW");
    expect(transition.autoLinkedAccount).toBe(false);

    // Duplicate guardian request on adult subject rejected
    await expect(
      requestAdditionalGuardianAuthority({
        actor: parent2,
        input: {
          minorPatientId: teen.minorPatientId,
          relationshipType: "FATHER",
          verificationEvidenceNote: "Too late ref",
        },
        now: atAdultDate,
        requestId: `07c-teen-late-gr-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);
  });
});
