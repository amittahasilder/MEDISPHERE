import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptCaregiverInvitation,
  createAdultPatientProfile,
  getPatientBaselineHealth,
  grantPatientConsent,
  inviteCaregiver,
  listBaselineHealthHistory,
  listCaregiverRelationshipHistory,
  listPatientConsents,
  revokeCaregiverRelationship,
  revokePatientConsent,
  suspendCaregiverRelationship,
  upsertPatientBaselineHealth,
} from "@/modules/patients";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  disconnectRuntimePrismaForTests,
  getPrismaClient,
} from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";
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
  platformRoles?: readonly ("NONE" | "SUPER_ADMIN")[];
}): VerifiedAuthActor {
  const now = new Date();
  return {
    userId: params.id as UserId,
    sessionId: crypto.randomUUID(),
    email: params.email,
    name: params.name,
    emailVerified: true,
    accountStatus: "ACTIVE",
    twoFactorEnabled: false,
    mfaEnforced: false,
    platformRole: params.platformRoles?.[0] ?? "NONE",
    platformRoles: params.platformRoles ?? ["NONE"],
    doctorVerificationStatus: null,
    activeOrganizationId: null,
    activeBranchId: null,
    sessionCreatedAt: now,
    sessionExpiresAt: new Date(now.getTime() + 86_400_000),
    sessionMfaVerifiedAt: null,
  };
}

describe("STEP 07D Caregiver Delegation, Explicit Consent & Baseline Health Summaries (PostgreSQL 19)", () => {
  let prisma: ReturnType<typeof getPrismaClient>;
  let seniorPatientActor: VerifiedAuthActor;
  let caregiverActor: VerifiedAuthActor;
  let outsiderActor: VerifiedAuthActor;
  let adminActor: VerifiedAuthActor;
  let seniorPatientId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
    process.env.APP_URL = "http://localhost:3000";
    resetServerEnvCacheForTests();
    clearTestMailbox();
    prisma = getPrismaClient();

    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: "00000000-0000-0000-0000-000000000000",
        actorScope: "SYSTEM",
        requestId: `setup-07d-${RUN_ID}`,
      },
      async (tx) => {
        const uS = await tx.user.create({
          data: {
            name: `Senior Patient ${RUN_ID}`,
            email: `p07d.senior.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uC = await tx.user.create({
          data: {
            name: `Caregiver ${RUN_ID}`,
            email: `p07d.caregiver.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uO = await tx.user.create({
          data: {
            name: `Outsider ${RUN_ID}`,
            email: `p07d.outsider.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uAdm = await tx.user.create({
          data: {
            name: `SuperAdmin ${RUN_ID}`,
            email: `p07d.adm.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
            platformRole: "SUPER_ADMIN",
          },
        });

        seniorPatientActor = makeActor({
          id: uS.id,
          email: uS.email,
          name: uS.name,
        });
        caregiverActor = makeActor({
          id: uC.id,
          email: uC.email,
          name: uC.name,
        });
        outsiderActor = makeActor({
          id: uO.id,
          email: uO.email,
          name: uO.name,
        });
        adminActor = makeActor({
          id: uAdm.id,
          email: uAdm.email,
          name: uAdm.name,
          platformRoles: ["SUPER_ADMIN"],
        });
      },
    );

    const created = await createAdultPatientProfile({
      actor: seniorPatientActor,
      input: {
        fullName: "Synthetic Senior Patient",
        dateOfBirth: "1958-02-10",
        bloodGroup: "A_POS",
      },
      requestId: `07d-create-senior-${RUN_ID}`,
      prisma,
    });
    seniorPatientId = created.profile.id;
  });

  afterAll(async () => {
    process.env = { ...ORIGINAL_ENV };
    resetServerEnvCacheForTests();
    await disconnectRuntimePrismaForTests();
  });

  it("1. Baseline Health Summary CRUD: provenance (UNKNOWN/NONE_REPORTED/PATIENT_REPORTED), never clinician-verified, subscription-independent, and admin/outsider denial", async () => {
    // PATIENT_REPORTED without text rejected
    await expect(
      upsertPatientBaselineHealth({
        actor: seniorPatientActor,
        patientId: seniorPatientId,
        input: {
          allergiesStatus: "PATIENT_REPORTED",
          allergiesSummary: "   ",
        },
        requestId: `07d-base-invalid-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    // Valid upsert distinguishing UNKNOWN, NONE_REPORTED, and PATIENT_REPORTED (works with NO subscription!)
    const saved = await upsertPatientBaselineHealth({
      actor: seniorPatientActor,
      patientId: seniorPatientId,
      input: {
        bloodGroup: "B_POS",
        allergiesStatus: "PATIENT_REPORTED",
        allergiesSummary: "Synthetic penicillin allergy",
        conditionsStatus: "NONE_REPORTED",
        medicationsStatus: "PATIENT_REPORTED",
        currentMedicationsSummary: "Synthetic vitamin D supplement",
        notesStatus: "UNKNOWN",
      },
      requestId: `07d-base-save-${RUN_ID}`,
      prisma,
    });

    expect(saved.provenanceLabel).toBe("PATIENT_REPORTED_UNVERIFIED");
    expect(saved.clinicianVerified).toBe(false);
    expect(saved.allergiesStatus).toBe("PATIENT_REPORTED");
    expect(saved.conditionsStatus).toBe("NONE_REPORTED");
    expect(saved.chronicConditionsSummary).toBeNull();
    expect(saved.notesStatus).toBe("UNKNOWN");

    const history = await listBaselineHealthHistory({
      actor: seniorPatientActor,
      patientId: seniorPatientId,
      requestId: `07d-base-hist-${RUN_ID}`,
      prisma,
    });
    expect(history.length).toBeGreaterThanOrEqual(1);
    expect(history[0]?.changedCategories).toContain("ALLERGIES");

    // Platform SUPER_ADMIN & outsider CANNOT read baseline health summary
    await expect(
      getPatientBaselineHealth({
        actor: adminActor,
        patientId: seniorPatientId,
        requestId: `07d-base-adm-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      getPatientBaselineHealth({
        actor: outsiderActor,
        patientId: seniorPatientId,
        requestId: `07d-base-out-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);
  });

  it("2. Caregiver invitation, concurrent acceptance, relationship-without-consent denial, field-level consent filtering, suspension, revocation & append-only history", async () => {
    clearTestMailbox();

    // Invite caregiver (raw token never returned)
    const inv = await inviteCaregiver({
      actor: seniorPatientActor,
      input: {
        patientId: seniorPatientId,
        invitedEmail: caregiverActor.email,
        relationshipLabel: "Adult Daughter",
        proposedScope: "CARE_COORDINATION",
      },
      requestId: `07d-cg-inv-${RUN_ID}`,
      prisma,
    });
    expect("token" in inv).toBe(false);

    const rawToken = getTestMailboxMessages(caregiverActor.email).find(
      (m) => m.kind === "CAREGIVER_INVITATION",
    )?.testMeta?.token;
    expect(rawToken).toBeTruthy();

    // Wrong email cannot accept
    await expect(
      acceptCaregiverInvitation({
        actor: outsiderActor,
        input: { token: rawToken! },
        requestId: `07d-cg-wrong-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Concurrent acceptance race: exactly 1 succeeds, 1 conflicts
    const [r1, r2] = await Promise.allSettled([
      acceptCaregiverInvitation({
        actor: caregiverActor,
        input: { token: rawToken! },
        requestId: `07d-cg-acc1-${RUN_ID}`,
        prisma,
      }),
      acceptCaregiverInvitation({
        actor: caregiverActor,
        input: { token: rawToken! },
        requestId: `07d-cg-acc2-${RUN_ID}`,
        prisma,
      }),
    ]);
    const accepted =
      r1.status === "fulfilled"
        ? r1.value
        : r2.status === "fulfilled"
          ? r2.value
          : null;
    expect(accepted).not.toBeNull();
    expect(accepted!.hasAutomaticMedicalAccess).toBe(false);
    expect([r1, r2].filter((r) => r.status === "rejected")).toHaveLength(1);

    // Active caregiver WITHOUT consent is DENIED baseline access!
    await expect(
      getPatientBaselineHealth({
        actor: caregiverActor,
        patientId: seniorPatientId,
        requestId: `07d-cg-no-consent-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Caregiver cannot self-issue or onward-delegate consent!
    await expect(
      grantPatientConsent({
        actor: caregiverActor,
        input: {
          patientId: seniorPatientId,
          granteeType: "USER",
          granteeUserId: outsiderActor.userId,
          purpose: "CARE_COORDINATION",
          allowedCategories: ["ALLERGIES"],
        },
        requestId: `07d-cg-onward-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Patient grants explicit category-limited consent: ONLY BLOOD_GROUP and ALLERGIES (NOT MEDICATIONS!)
    const consent = await grantPatientConsent({
      actor: seniorPatientActor,
      input: {
        patientId: seniorPatientId,
        granteeType: "CAREGIVER_USER",
        granteeUserId: caregiverActor.userId,
        purpose: "CARE_COORDINATION",
        allowedCategories: ["BLOOD_GROUP", "ALLERGIES"],
        expiresAt: new Date(Date.now() + 86_400_000),
      },
      requestId: `07d-consent-grant-${RUN_ID}`,
      prisma,
    });

    // Caregiver sees ONLY permitted categories; MEDICATIONS & CONDITIONS are REDACTED at app layer!
    const filteredView = await getPatientBaselineHealth({
      actor: caregiverActor,
      patientId: seniorPatientId,
      requestId: `07d-cg-filtered-read-${RUN_ID}`,
      prisma,
    });
    expect(filteredView.allergies).toEqual({
      status: "PATIENT_REPORTED",
      summary: "Synthetic penicillin allergy",
    });
    expect(filteredView.medications).toEqual({ redactedByConsent: true });
    expect(filteredView.conditions).toEqual({ redactedByConsent: true });

    // Expired consent check (evaluated at +2 days -> DENIED)
    await expect(
      getPatientBaselineHealth({
        actor: caregiverActor,
        patientId: seniorPatientId,
        now: new Date(Date.now() + 2 * 86_400_000),
        requestId: `07d-cg-expired-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Suspending caregiver IMMEDIATELY denies access even while consent is still ACTIVE!
    await suspendCaregiverRelationship({
      actor: seniorPatientActor,
      relationshipId: accepted!.relationshipId,
      input: { reason: "Temporary caregiver pause" },
      requestId: `07d-cg-suspend-${RUN_ID}`,
      prisma,
    });
    await expect(
      getPatientBaselineHealth({
        actor: caregiverActor,
        patientId: seniorPatientId,
        requestId: `07d-cg-susp-deny-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Revoking consent concurrently: exactly 1 succeeds, 1 conflicts
    const [rev1, rev2] = await Promise.allSettled([
      revokePatientConsent({
        actor: seniorPatientActor,
        consentGrantId: consent.id,
        input: { reason: "Patient withdrew consent" },
        requestId: `07d-consent-rev1-${RUN_ID}`,
        prisma,
      }),
      revokePatientConsent({
        actor: seniorPatientActor,
        consentGrantId: consent.id,
        input: { reason: "Patient withdrew consent" },
        requestId: `07d-consent-rev2-${RUN_ID}`,
        prisma,
      }),
    ]);
    expect([rev1, rev2].filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect([rev1, rev2].filter((r) => r.status === "rejected")).toHaveLength(1);

    // Revoke caregiver relationship & verify append-only history
    await revokeCaregiverRelationship({
      actor: seniorPatientActor,
      relationshipId: accepted!.relationshipId,
      input: { reason: "Completed care coordination" },
      requestId: `07d-cg-revoke-${RUN_ID}`,
      prisma,
    });
    await expect(
      revokeCaregiverRelationship({
        actor: seniorPatientActor,
        relationshipId: accepted!.relationshipId,
        input: { reason: "Double revoke" },
        requestId: `07d-cg-rev-dup-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    const relHistory = await listCaregiverRelationshipHistory({
      actor: seniorPatientActor,
      relationshipId: accepted!.relationshipId,
      requestId: `07d-cg-hist-${RUN_ID}`,
      prisma,
    });
    expect(relHistory.map((e) => e.eventType)).toEqual([
      "ACTIVATED",
      "SUSPENDED",
      "REVOKED",
    ]);

    const consents = await listPatientConsents({
      actor: seniorPatientActor,
      patientId: seniorPatientId,
      requestId: `07d-consent-list-${RUN_ID}`,
      prisma,
    });
    expect(consents[0]?.events.map((e) => e.eventType)).toEqual([
      "GRANTED",
      "REVOKED",
    ]);
  });
});
