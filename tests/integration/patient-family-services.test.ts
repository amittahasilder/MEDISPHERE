import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptFamilyInvitation,
  addEmergencyContact,
  archiveFamilyGroup,
  correctPatientSensitiveIdentity,
  createAdultPatientProfile,
  createFamilyGroup,
  createFamilyInvitation,
  getAuthorizedFamilyGroup,
  getMyPatientProfile,
  getPatientProfileById,
  leaveFamilyGroup,
  listEmergencyContacts,
  removeEmergencyContact,
  resendFamilyInvitation,
  revokeFamilyInvitation,
  setPrimaryEmergencyContact,
  transferFamilyOrganizer,
  updateEmergencyContact,
  updatePatientProfile,
} from "@/modules/patients";
import {
  seedSubscriptionCatalog,
  startTrialSubscription,
} from "@/modules/subscriptions";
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
  recentAuth?: boolean;
}): VerifiedAuthActor {
  const now = new Date();
  const isRecent = params.recentAuth ?? true;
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
    sessionCreatedAt: isRecent
      ? now
      : new Date(now.getTime() - 2 * 3_600_000),
    sessionExpiresAt: new Date(now.getTime() + 86_400_000),
    sessionMfaVerifiedAt: null,
  };
}

describe("STEP 07B Patient Profile, Emergency Contacts, Family & Invitation Services (PostgreSQL 19)", () => {
  let prisma: ReturnType<typeof getPrismaClient>;
  let actorA: VerifiedAuthActor;
  let actorB: VerifiedAuthActor;
  let actorSenior: VerifiedAuthActor;
  let actorOutsider: VerifiedAuthActor;
  let actorAdmin: VerifiedAuthActor;

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
    process.env.APP_URL = "http://localhost:3000";
    resetServerEnvCacheForTests();
    clearTestMailbox();
    prisma = getPrismaClient();
    await seedSubscriptionCatalog({
      prisma,
      requestId: `seed-07b-${RUN_ID}`,
    });

    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: "00000000-0000-0000-0000-000000000000",
        actorScope: "SYSTEM",
        requestId: `setup-07b-${RUN_ID}`,
      },
      async (tx) => {
        const uA = await tx.user.create({
          data: {
            name: `Adult A ${RUN_ID}`,
            email: `p07b.a.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uB = await tx.user.create({
          data: {
            name: `Adult B ${RUN_ID}`,
            email: `p07b.b.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uS = await tx.user.create({
          data: {
            name: `Senior S ${RUN_ID}`,
            email: `p07b.s.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uO = await tx.user.create({
          data: {
            name: `Outsider O ${RUN_ID}`,
            email: `p07b.o.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
          },
        });
        const uAdm = await tx.user.create({
          data: {
            name: `Admin ${RUN_ID}`,
            email: `p07b.adm.${RUN_ID}@synthetic.medisphere.test`,
            emailVerified: true,
            platformRole: "SUPER_ADMIN",
          },
        });
        actorA = makeActor({ id: uA.id, email: uA.email, name: uA.name });
        actorB = makeActor({ id: uB.id, email: uB.email, name: uB.name });
        actorSenior = makeActor({ id: uS.id, email: uS.email, name: uS.name });
        actorOutsider = makeActor({ id: uO.id, email: uO.email, name: uO.name });
        actorAdmin = makeActor({
          id: uAdm.id,
          email: uAdm.email,
          name: uAdm.name,
          platformRoles: ["SUPER_ADMIN"],
        });
      },
    );
  });

  afterAll(async () => {
    process.env = { ...ORIGINAL_ENV };
    resetServerEnvCacheForTests();
    await disconnectRuntimePrismaForTests();
  });

  it("1. Patient Profiles & Emergency Contacts: adult/senior creation, minor block, allowlist tampering block, cross-patient denial + durable audit, and subscription-independent emergency contacts", async () => {
    // Minor self-registration rejected
    await expect(
      createAdultPatientProfile({
        actor: actorA,
        input: {
          fullName: "Minor Attempt",
          dateOfBirth: "2015-05-01",
        },
        requestId: `p07b-minor-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Adult profile created cleanly
    const createdA = await createAdultPatientProfile({
      actor: actorA,
      input: {
        fullName: "Synthetic Adult A",
        dateOfBirth: "1992-05-10",
        bloodGroup: "O_POS",
        preferredLocale: "BN_BD",
      },
      requestId: `p07b-create-a-${RUN_ID}`,
      prisma,
    });
    expect(createdA.profile.ageZone).toBe("ADULT");
    expect(createdA.timezone).toBe("Asia/Dhaka");

    // Senior profile created cleanly
    const createdSenior = await createAdultPatientProfile({
      actor: actorSenior,
      input: {
        fullName: "Synthetic Senior S",
        dateOfBirth: "1958-03-15",
      },
      requestId: `p07b-create-s-${RUN_ID}`,
      prisma,
    });
    expect(createdSenior.profile.ageZone).toBe("SENIOR");

    // Duplicate profile prevented
    await expect(
      createAdultPatientProfile({
        actor: actorA,
        input: {
          fullName: "Duplicate A",
          dateOfBirth: "1992-05-10",
        },
        requestId: `p07b-dup-a-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Generic update rejects ownership / DOB tampering via strict allowlist
    await expect(
      updatePatientProfile({
        actor: actorA,
        patientId: createdA.profile.id,
        input: { userId: actorB.userId, displayName: "Tamper" },
        requestId: `p07b-tamper-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    // Authorized update + sensitive identity correction
    const updated = await updatePatientProfile({
      actor: actorA,
      patientId: createdA.profile.id,
      input: { displayName: "Adult A Dhaka", district: "Dhaka" },
      requestId: `p07b-upd-a-${RUN_ID}`,
      prisma,
    });
    expect(updated.profile.district).toBe("Dhaka");

    const corrected = await correctPatientSensitiveIdentity({
      actor: actorA,
      patientId: createdA.profile.id,
      input: {
        fullName: "Synthetic Adult A Corrected",
        correctionReason: "Typo fix in legal name",
      },
      requestId: `p07b-corr-a-${RUN_ID}`,
      prisma,
    });
    expect(corrected.fullName).toBe("Synthetic Adult A Corrected");

    // Cross-patient read & admin read DENIED + durable DENIED audit persisted
    await expect(
      getPatientProfileById({
        actor: actorB,
        patientId: createdA.profile.id,
        requestId: `p07b-cross-b-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      getPatientProfileById({
        actor: actorAdmin,
        patientId: createdA.profile.id,
        requestId: `p07b-cross-adm-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    const deniedAudits = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: actorAdmin.userId,
        actorScope: "SYSTEM",
        requestId: `p07b-chk-audit-${RUN_ID}`,
      },
      async (tx) =>
        tx.patientAccessAuditEvent.findMany({
          where: { patientId: createdA.profile.id, outcome: "DENIED" },
        }),
    );
    expect(deniedAudits.length).toBeGreaterThanOrEqual(2);

    // Emergency contacts CRUD (works without any paid subscription!)
    const ec1 = await addEmergencyContact({
      actor: actorA,
      patientId: createdA.profile.id,
      input: {
        contactName: "Emergency Contact One",
        relationship: "Spouse",
        phone: "+8801700000111",
        isPrimary: true,
      },
      requestId: `p07b-ec1-${RUN_ID}`,
      prisma,
    });
    const ec2 = await addEmergencyContact({
      actor: actorA,
      patientId: createdA.profile.id,
      input: {
        contactName: "Emergency Contact Two",
        relationship: "Sibling",
        phone: "+8801700000222",
        isPrimary: false,
      },
      requestId: `p07b-ec2-${RUN_ID}`,
      prisma,
    });
    await setPrimaryEmergencyContact({
      actor: actorA,
      patientId: createdA.profile.id,
      contactId: ec2.id,
      requestId: `p07b-ec-prim-${RUN_ID}`,
      prisma,
    });
    const contacts = await listEmergencyContacts({
      actor: actorA,
      patientId: createdA.profile.id,
      requestId: `p07b-ec-list-${RUN_ID}`,
      prisma,
    });
    expect(contacts.filter((c) => c.isPrimary)).toHaveLength(1);
    expect(contacts.find((c) => c.id === ec2.id)?.isPrimary).toBe(true);

    await updateEmergencyContact({
      actor: actorA,
      patientId: createdA.profile.id,
      contactId: ec1.id,
      input: { relationship: "Partner" },
      requestId: `p07b-ec-upd-${RUN_ID}`,
      prisma,
    });
    await removeEmergencyContact({
      actor: actorA,
      patientId: createdA.profile.id,
      contactId: ec1.id,
      requestId: `p07b-ec-del-${RUN_ID}`,
      prisma,
    });

    // Unauthorized access to User A's emergency contacts denied
    await expect(
      listEmergencyContacts({
        actor: actorB,
        patientId: createdA.profile.id,
        requestId: `p07b-ec-unauth-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);
  });

  it("2. Family Groups & Invitations: commercial capacity gate, verified-email binding, replay/concurrency protection, organizer transfer, archive safety, and zero automatic medical access", async () => {
    const profileA = await getMyPatientProfile({
      actor: actorA,
      requestId: `p07b-mya-${RUN_ID}`,
      prisma,
    });
    expect(profileA).not.toBeNull();

    // Create family group on FREE tier -> maxMembers = 1, inviting fails closed!
    const createdGroup = await createFamilyGroup({
      actor: actorA,
      input: { name: `Synthetic Family ${RUN_ID}` },
      requestId: `p07b-fg-create-${RUN_ID}`,
      prisma,
    });
    expect(createdGroup.capacity.allowedMultiMember).toBe(false);

    await expect(
      createFamilyInvitation({
        actor: actorA,
        input: {
          familyGroupId: createdGroup.familyGroup.id,
          invitedEmail: actorB.email,
          invitedRole: "ADULT_MEMBER",
        },
        requestId: `p07b-inv-free-block-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Activate PATIENT_PREMIUM_FAMILY trial -> unlocks 6-seat commercial capacity!
    await startTrialSubscription({
      actor: actorA,
      input: {
        category: "PATIENT",
        planCode: "PATIENT_PREMIUM_FAMILY",
        billingInterval: "MONTHLY",
        idempotencyKey: `p07b-fam-trial-${RUN_ID}`,
      },
      requestId: `p07b-fam-trial-req-${RUN_ID}`,
      prisma,
    });

    // Create invitation for User B & capture raw token from isolated test mailbox
    clearTestMailbox();
    const invB = await createFamilyInvitation({
      actor: actorA,
      input: {
        familyGroupId: createdGroup.familyGroup.id,
        invitedEmail: actorB.email,
        invitedRole: "ADULT_MEMBER",
      },
      requestId: `p07b-inv-b-${RUN_ID}`,
      prisma,
    });
    // Raw token is NEVER returned
    expect("token" in invB).toBe(false);
    expect("tokenHash" in invB).toBe(false);

    const mailB = getTestMailboxMessages(actorB.email).find(
      (m) => m.kind === "FAMILY_INVITATION",
    );
    const rawTokenB = mailB?.testMeta?.token;
    expect(rawTokenB).toBeTruthy();

    // Wrong verified email cannot accept User B's invitation
    await expect(
      acceptFamilyInvitation({
        actor: actorOutsider,
        input: { token: rawTokenB! },
        requestId: `p07b-inv-wrong-email-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Concurrent acceptance race: exactly 1 succeeds, 1 fails cleanly!
    const [race1, race2] = await Promise.allSettled([
      acceptFamilyInvitation({
        actor: actorB,
        input: { token: rawTokenB! },
        requestId: `p07b-inv-race1-${RUN_ID}`,
        prisma,
      }),
      acceptFamilyInvitation({
        actor: actorB,
        input: { token: rawTokenB! },
        requestId: `p07b-inv-race2-${RUN_ID}`,
        prisma,
      }),
    ]);
    const fulfilled = [race1, race2].filter((r) => r.status === "fulfilled");
    const rejected = [race1, race2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    // Replay rejected
    await expect(
      acceptFamilyInvitation({
        actor: actorB,
        input: { token: rawTokenB! },
        requestId: `p07b-inv-replay-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // CRITICAL PRIVACY PROOF: User B is now in User A's FamilyGroup,
    // yet STILL CANNOT access User A's patient profile!
    await expect(
      getPatientProfileById({
        actor: actorB,
        patientId: profileA!.profile.id,
        requestId: `p07b-fam-no-med-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Outsider cannot read family group (cross-family isolation)
    await expect(
      getAuthorizedFamilyGroup({
        actor: actorOutsider,
        familyGroupId: createdGroup.familyGroup.id,
        requestId: `p07b-fg-cross-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Revoked & resend invitation lifecycle
    const invO = await createFamilyInvitation({
      actor: actorA,
      input: {
        familyGroupId: createdGroup.familyGroup.id,
        invitedEmail: actorOutsider.email,
      },
      requestId: `p07b-inv-o-${RUN_ID}`,
      prisma,
    });
    await resendFamilyInvitation({
      actor: actorA,
      invitationId: invO.id,
      requestId: `p07b-inv-o-res-${RUN_ID}`,
      prisma,
    });
    const resentTokenO = getTestMailboxMessages(actorOutsider.email)
      .filter((m) => m.kind === "FAMILY_INVITATION")
      .pop()?.testMeta?.token;
    await revokeFamilyInvitation({
      actor: actorA,
      invitationId: invO.id,
      requestId: `p07b-inv-o-rev-${RUN_ID}`,
      prisma,
    });
    await expect(
      acceptFamilyInvitation({
        actor: actorOutsider,
        input: { token: resentTokenO! },
        requestId: `p07b-inv-o-acc-rev-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Final organizer cannot leave without transferring ownership
    await expect(
      leaveFamilyGroup({
        actor: actorA,
        familyGroupId: createdGroup.familyGroup.id,
        requestId: `p07b-org-leave-block-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Transfer organizer authority to User B -> User A can now leave; User B archives safely
    const groupDetails = await getAuthorizedFamilyGroup({
      actor: actorA,
      familyGroupId: createdGroup.familyGroup.id,
      requestId: `p07b-fg-read-${RUN_ID}`,
      prisma,
    });
    const memberB = groupDetails.members.find((m) => m.role === "ADULT_MEMBER");
    expect(memberB).toBeTruthy();

    await transferFamilyOrganizer({
      actor: actorA,
      familyGroupId: createdGroup.familyGroup.id,
      input: { targetMemberId: memberB!.memberId },
      requestId: `p07b-fg-xfer-${RUN_ID}`,
      prisma,
    });

    await leaveFamilyGroup({
      actor: actorA,
      familyGroupId: createdGroup.familyGroup.id,
      requestId: `p07b-a-leave-${RUN_ID}`,
      prisma,
    });

    await archiveFamilyGroup({
      actor: actorB,
      familyGroupId: createdGroup.familyGroup.id,
      requestId: `p07b-b-archive-${RUN_ID}`,
      prisma,
    });

    // Archiving family MUST NOT delete User A's independent patient profile!
    const profileAAfterArchive = await getMyPatientProfile({
      actor: actorA,
      requestId: `p07b-a-still-exists-${RUN_ID}`,
      prisma,
    });
    expect(profileAAfterArchive?.profile.id).toBe(profileA!.profile.id);
  });
});
