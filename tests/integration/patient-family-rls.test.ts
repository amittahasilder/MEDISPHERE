import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  disconnectRuntimePrismaForTests,
  getPrismaClient,
} from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withUserAccountTransaction,
} from "@/platform/db/tenant-context";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const RUN_ID = crypto.randomBytes(4).toString("hex");
const ORIGINAL_ENV = { ...process.env };

describe("STEP 07A Patient Subject Identity, Family, Guardian, Consent & FORCE RLS (PostgreSQL 19)", () => {
  let prisma: ReturnType<typeof getPrismaClient>;
  let userAId: string;
  let userBId: string;
  let caregiverCId: string;
  let adminUserId: string;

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
        requestId: `setup-07a-${RUN_ID}`,
      },
      async (tx) => {
        const uA = await tx.user.create({
          data: {
            name: `Patient A ${RUN_ID}`,
            email: `p07a.a.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uB = await tx.user.create({
          data: {
            name: `Family B ${RUN_ID}`,
            email: `p07a.b.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uC = await tx.user.create({
          data: {
            name: `Caregiver C ${RUN_ID}`,
            email: `p07a.c.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uAdm = await tx.user.create({
          data: {
            name: `Admin ${RUN_ID}`,
            email: `p07a.adm.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
            platformRole: "SUPER_ADMIN",
          },
        });
        userAId = uA.id;
        userBId = uB.id;
        caregiverCId = uC.id;
        adminUserId = uAdm.id;
      },
    );
  });

  afterAll(async () => {
    process.env = { ...ORIGINAL_ENV };
    resetServerEnvCacheForTests();
    await disconnectRuntimePrismaForTests();
  });

  it("enforces independent minor identity CHECK, missing-context fail-closed, cross-patient, family-membership, and PLATFORM_ADMIN FORCE RLS isolation", async () => {
    // 1. User A creates self-managed adult patient + baseline + emergency contact
    const adultPatient = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-create-a-${RUN_ID}`,
      },
      async (tx) => {
        const p = await tx.patientProfile.create({
          data: {
            userId: userAId,
            subjectType: "SELF_MANAGED_ADULT",
            ageZone: "ADULT",
            fullName: "Synthetic Adult Patient A",
            dateOfBirth: new Date("1992-04-10T00:00:00.000Z"),
            preferredLocale: "EN_BD",
            createdByUserId: userAId,
          },
        });
        await tx.patientEmergencyContact.create({
          data: {
            patientId: p.id,
            contactName: "Emergency Contact A",
            relationship: "Sibling",
            phone: "+8801700000100",
            isPrimary: true,
          },
        });
        await tx.patientBaselineProfile.create({
          data: {
            patientId: p.id,
            allergiesSummary: "Synthetic penicillin allergy",
            emergencyNotes: "Synthetic baseline note",
            updatedByUserId: userAId,
          },
        });
        return p;
      },
    );

    // 2. DB CHECK constraint blocks GUARDIAN_MANAGED_MINOR with auth userId
    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: userAId,
          actorScope: "SYSTEM",
          requestId: `p07a-minor-chk-${RUN_ID}`,
        },
        async (tx) =>
          tx.patientProfile.create({
            data: {
              userId: userBId,
              subjectType: "GUARDIAN_MANAGED_MINOR",
              ageZone: "KIDS",
              fullName: "Illegal Credentialed Minor",
              dateOfBirth: new Date("2017-01-01T00:00:00.000Z"),
              createdByUserId: userAId,
            },
          }),
      ),
    ).rejects.toThrow();

    // 3. Missing RLS session context fails closed (0 rows)
    const noCtxRows = await prisma.patientProfile.findMany({
      where: { id: adultPatient.id },
    });
    expect(noCtxRows).toHaveLength(0);

    // 4. Add User B to User A's FamilyGroup — family membership MUST NOT grant RLS access to User A's medical/baseline records!
    await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-fam-${RUN_ID}`,
      },
      async (tx) => {
        const fg = await tx.familyGroup.create({
          data: {
            name: `Synthetic Family ${RUN_ID}`,
            ownerUserId: userAId,
          },
        });
        await tx.familyMember.create({
          data: {
            familyGroupId: fg.id,
            userId: userAId,
            patientId: adultPatient.id,
            role: "FAMILY_OWNER",
            status: "ACTIVE",
          },
        });
        await tx.familyMember.create({
          data: {
            familyGroupId: fg.id,
            userId: userBId,
            role: "ADULT_MEMBER",
            status: "ACTIVE",
          },
        });
      },
    );

    const familyReadAttempt = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userBId,
        actorScope: "PATIENT",
        requestId: `p07a-fam-read-${RUN_ID}`,
      },
      async (tx) => {
        const [pRows, bRows, eRows] = await Promise.all([
          tx.patientProfile.findMany({ where: { id: adultPatient.id } }),
          tx.patientBaselineProfile.findMany({
            where: { patientId: adultPatient.id },
          }),
          tx.patientEmergencyContact.findMany({
            where: { patientId: adultPatient.id },
          }),
        ]);
        return { pRows, bRows, eRows };
      },
    );
    expect(familyReadAttempt.pRows).toHaveLength(0);
    expect(familyReadAttempt.bRows).toHaveLength(0);
    expect(familyReadAttempt.eRows).toHaveLength(0);

    // 5. PLATFORM_ADMIN CANNOT read private patient or baseline records under FORCE RLS!
    const adminReadAttempt = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: adminUserId,
        actorScope: "PLATFORM_ADMIN",
        requestId: `p07a-adm-read-${RUN_ID}`,
      },
      async (tx) => {
        const [pRows, bRows] = await Promise.all([
          tx.patientProfile.findMany({ where: { id: adultPatient.id } }),
          tx.patientBaselineProfile.findMany({
            where: { patientId: adultPatient.id },
          }),
        ]);
        return { pRows, bRows };
      },
    );
    expect(adminReadAttempt.pRows).toHaveLength(0);
    expect(adminReadAttempt.bRows).toHaveLength(0);
  });

  it("enforces verified guardian authority, explicit consent lifecycle, and append-only patient_access_audit_events immutability", async () => {
    // 1. Create GUARDIAN_MANAGED_MINOR (userId = null) + PENDING_REVIEW guardian link
    const { minorPatient, guardianRel, adultPatient } =
      await withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: userAId,
          actorScope: "SYSTEM",
          requestId: `p07a-minor-setup-${RUN_ID}`,
        },
        async (tx) => {
          const mp = await tx.patientProfile.create({
            data: {
              userId: null,
              subjectType: "GUARDIAN_MANAGED_MINOR",
              ageZone: "KIDS",
              fullName: "Synthetic Minor Child",
              dateOfBirth: new Date("2018-06-15T00:00:00.000Z"),
              createdByUserId: userAId,
            },
          });
          await tx.patientBaselineProfile.create({
            data: {
              patientId: mp.id,
              allergiesSummary: "Synthetic peanut allergy",
              updatedByUserId: userAId,
            },
          });
          const gr = await tx.guardianRelationship.create({
            data: {
              minorPatientId: mp.id,
              guardianUserId: userAId,
              relationshipType: "MOTHER",
              verificationStatus: "PENDING_REVIEW",
              grantedByUserId: userAId,
            },
          });
          const ap = await tx.patientProfile.findFirstOrThrow({
            where: { userId: userAId },
          });
          return { minorPatient: mp, guardianRel: gr, adultPatient: ap };
        },
      );

    // 2. PENDING_REVIEW guardian sees 0 rows of minor
    const pendingGuardianView = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-gr-pend-${RUN_ID}`,
      },
      async (tx) => tx.patientProfile.findMany({ where: { id: minorPatient.id } }),
    );
    expect(pendingGuardianView).toHaveLength(0);

    // 3. Verify guardian -> guardian CAN read minor's profile & baseline
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: adminUserId,
        actorScope: "SYSTEM",
        requestId: `p07a-gr-verify-${RUN_ID}`,
      },
      async (tx) =>
        tx.guardianRelationship.update({
          where: { id: guardianRel.id },
          data: {
            verificationStatus: "VERIFIED",
            verifiedAt: new Date(),
          },
        }),
    );

    const verifiedGuardianView = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-gr-ver-read-${RUN_ID}`,
      },
      async (tx) => {
        const [mp, bp] = await Promise.all([
          tx.patientProfile.findMany({ where: { id: minorPatient.id } }),
          tx.patientBaselineProfile.findMany({
            where: { patientId: minorPatient.id },
          }),
        ]);
        return { mp, bp };
      },
    );
    expect(verifiedGuardianView.mp).toHaveLength(1);
    expect(verifiedGuardianView.bp).toHaveLength(1);

    // 4. Revoke guardian -> guardian immediately loses RLS visibility (0 rows)
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: adminUserId,
        actorScope: "SYSTEM",
        requestId: `p07a-gr-revoke-${RUN_ID}`,
      },
      async (tx) =>
        tx.guardianRelationship.update({
          where: { id: guardianRel.id },
          data: {
            verificationStatus: "REVOKED",
            revokedAt: new Date(),
            revocationReason: "Synthetic revocation test",
          },
        }),
    );

    const revokedGuardianView = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-gr-rev-read-${RUN_ID}`,
      },
      async (tx) => tx.patientProfile.findMany({ where: { id: minorPatient.id } }),
    );
    expect(revokedGuardianView).toHaveLength(0);

    // 5. Explicit consent grant gives Caregiver C read access; revocation removes it immediately
    // 5. Explicit CAREGIVER_USER consent requires BOTH an ACTIVE caregiver_relationship AND ACTIVE consent under FORCE RLS
    const consent = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-consent-grant-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientConsentGrant.create({
          data: {
            patientId: adultPatient.id,
            granteeType: "CAREGIVER_USER",
            granteeUserId: caregiverCId,
            purpose: "CARE_COORDINATION",
            allowedCategories: ["ALLERGIES"],
            status: "ACTIVE",
            grantedByUserId: userAId,
          },
        }),
    );

    // Without ACTIVE caregiver_relationship, CAREGIVER_USER consent alone sees 0 rows
    const caregiverWithoutRel = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: caregiverCId,
        actorScope: "PATIENT",
        requestId: `p07a-cg-norel-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientBaselineProfile.findMany({
          where: { patientId: adultPatient.id },
        }),
    );
    expect(caregiverWithoutRel).toHaveLength(0);

    // Activate caregiver_relationship -> now CAREGIVER_USER + ACTIVE consent sees 1 row
    await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-cg-rel-create-${RUN_ID}`,
      },
      async (tx) =>
        tx.caregiverRelationship.create({
          data: {
            patientId: adultPatient.id,
            caregiverUserId: caregiverCId,
            relationshipLabel: "Designated Caregiver",
            status: "ACTIVE",
            scope: "CARE_COORDINATION",
            grantedByUserId: userAId,
            grantedAt: new Date(),
          },
        }),
    );

    const caregiverAllowed = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: caregiverCId,
        actorScope: "PATIENT",
        requestId: `p07a-cg-read-ok-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientBaselineProfile.findMany({
          where: { patientId: adultPatient.id },
        }),
    );
    expect(caregiverAllowed).toHaveLength(1);

    await withUserAccountTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "PATIENT",
        requestId: `p07a-consent-revoke-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientConsentGrant.update({
          where: { id: consent.id },
          data: {
            status: "REVOKED",
            revokedAt: new Date(),
            revocationReason: "Patient revoked caregiver consent",
          },
        }),
    );

    const caregiverDenied = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: caregiverCId,
        actorScope: "PATIENT",
        requestId: `p07a-cg-read-rev-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientBaselineProfile.findMany({
          where: { patientId: adultPatient.id },
        }),
    );
    expect(caregiverDenied).toHaveLength(0);

    // 6. Append-only patient_access_audit_events blocks UPDATE and DELETE (ERRCODE 42501)
    const auditEvt = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: userAId,
        actorScope: "SYSTEM",
        requestId: `p07a-audit-ins-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientAccessAuditEvent.create({
          data: {
            patientId: adultPatient.id,
            actorUserId: userAId,
            action: "PATIENT_CONSENT_REVOKED",
            outcome: "ALLOWED",
            reasonCode: "ALLOW_SELF_OWNER",
            requestId: `p07a-audit-ins-${RUN_ID}`,
          },
        }),
    );

    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: userAId,
          actorScope: "SYSTEM",
          requestId: `p07a-audit-upd-${RUN_ID}`,
        },
        async (tx) =>
          tx.patientAccessAuditEvent.update({
            where: { id: auditEvt.id },
            data: { outcome: "TAMPERED" },
          }),
      ),
    ).rejects.toThrow();

    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: userAId,
          actorScope: "SYSTEM",
          requestId: `p07a-audit-del-${RUN_ID}`,
        },
        async (tx) =>
          tx.patientAccessAuditEvent.delete({
            where: { id: auditEvt.id },
          }),
      ),
    ).rejects.toThrow();
  });
});
