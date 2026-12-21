import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import {
  GET as betterAuthGet,
  POST as betterAuthPost,
} from "@/app/api/auth/[...all]/route";
import { GET as getAdminGuardians } from "@/app/api/admin/guardians/route";
import { POST as reviewAdminGuardian } from "@/app/api/admin/guardians/[relationshipId]/review/route";
import { POST as statusAdminGuardian } from "@/app/api/admin/guardians/[relationshipId]/status/route";
import { POST as acceptCaregiverInvRoute } from "@/app/api/caregivers/invitations/accept/route";
import { POST as rejectCaregiverInvRoute } from "@/app/api/caregivers/invitations/reject/route";
import {
  GET as getFamiliesRoute,
  POST as postFamiliesRoute,
} from "@/app/api/families/route";
import {
  GET as getFamilyDetailRoute,
  PATCH as patchFamilyDetailRoute,
} from "@/app/api/families/[familyId]/route";
import { POST as archiveFamilyRoute } from "@/app/api/families/[familyId]/archive/route";
import {
  GET as getFamilyInvitationsRoute,
  POST as postFamilyInvitationRoute,
} from "@/app/api/families/[familyId]/invitations/route";
import { POST as resendFamilyInvRoute } from "@/app/api/families/[familyId]/invitations/[invitationId]/resend/route";
import { POST as revokeFamilyInvRoute } from "@/app/api/families/[familyId]/invitations/[invitationId]/revoke/route";
import { POST as leaveFamilyRoute } from "@/app/api/families/[familyId]/leave/route";
import { GET as getFamilyMembersRoute } from "@/app/api/families/[familyId]/members/route";
import { DELETE as deleteFamilyMemberRoute } from "@/app/api/families/[familyId]/members/[memberId]/route";
import { POST as transferFamilyOrganizerRoute } from "@/app/api/families/[familyId]/transfer-organizer/route";
import { POST as acceptFamilyInvRoute } from "@/app/api/families/invitations/accept/route";
import { POST as rejectFamilyInvRoute } from "@/app/api/families/invitations/reject/route";
import {
  GET as getGuardianRelationshipsRoute,
  POST as postGuardianRelationshipRoute,
} from "@/app/api/guardians/relationships/route";
import { GET as getGuardianRelationshipDetailRoute } from "@/app/api/guardians/relationships/[relationshipId]/route";
import { POST as postGuardianDisputeRoute } from "@/app/api/guardians/relationships/[relationshipId]/dispute/route";
import { GET as getGuardianHistoryRoute } from "@/app/api/guardians/relationships/[relationshipId]/history/route";
import { GET as getPatientAccessHistoryRoute } from "@/app/api/patients/[patientId]/access-history/route";
import {
  GET as getBaselineHealthRoute,
  PUT as putBaselineHealthRoute,
} from "@/app/api/patients/[patientId]/baseline-health/route";
import { GET as getBaselineHealthHistoryRoute } from "@/app/api/patients/[patientId]/baseline-health/history/route";
import { GET as getCaregiversRoute } from "@/app/api/patients/[patientId]/caregivers/route";
import { POST as postCaregiverInviteRoute } from "@/app/api/patients/[patientId]/caregivers/invitations/route";
import { POST as revokeCaregiverInvRoute } from "@/app/api/patients/[patientId]/caregivers/invitations/[invitationId]/revoke/route";
import { GET as getCaregiverHistoryRoute } from "@/app/api/patients/[patientId]/caregivers/[relationshipId]/history/route";
import { POST as revokeCaregiverRelRoute } from "@/app/api/patients/[patientId]/caregivers/[relationshipId]/revoke/route";
import { POST as suspendCaregiverRelRoute } from "@/app/api/patients/[patientId]/caregivers/[relationshipId]/suspend/route";
import {
  GET as getConsentsRoute,
  POST as postConsentRoute,
} from "@/app/api/patients/[patientId]/consents/route";
import { GET as getConsentDetailRoute } from "@/app/api/patients/[patientId]/consents/[consentId]/route";
import { POST as revokeConsentRoute } from "@/app/api/patients/[patientId]/consents/[consentId]/revoke/route";
import { POST as revokeRecipientConsentsRoute } from "@/app/api/patients/[patientId]/consents/revoke-recipient/route";
import {
  GET as getEmergencyContactsRoute,
  POST as postEmergencyContactRoute,
} from "@/app/api/patients/[patientId]/emergency-contacts/route";
import {
  DELETE as deleteEmergencyContactRoute,
  PATCH as patchEmergencyContactRoute,
} from "@/app/api/patients/[patientId]/emergency-contacts/[contactId]/route";
import { POST as setPrimaryEmergencyContactRoute } from "@/app/api/patients/[patientId]/emergency-contacts/[contactId]/primary/route";
import {
  GET as getPatientByIdRoute,
  PATCH as patchPatientByIdRoute,
} from "@/app/api/patients/[patientId]/route";
import { GET as getMyAgeZoneRoute } from "@/app/api/patients/me/age-zone/route";
import { GET as getMyCompletionRoute } from "@/app/api/patients/me/completion/route";
import { GET as getMyDependentsRoute } from "@/app/api/patients/me/dependents/route";
import { POST as postIdentityCorrectionRoute } from "@/app/api/patients/me/identity-correction/route";
import {
  GET as getMyPatientRoute,
  PATCH as patchMyPatientRoute,
  POST as postMyPatientRoute,
} from "@/app/api/patients/me/route";
import {
  GET as getMinorsRoute,
  POST as postMinorsRoute,
} from "@/app/api/patients/minors/route";
import {
  GET as getMinorDetailRoute,
  PATCH as patchMinorDetailRoute,
} from "@/app/api/patients/minors/[patientId]/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import { seedSubscriptionCatalog } from "@/modules/subscriptions";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  disconnectRuntimePrismaForTests,
  getPrismaClient,
} from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: true });
}
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const SYSTEM_ACTOR_ID = crypto.randomUUID();
const TEST_PASSWORD = `MediSpherePat#${RUN_ID}9A`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@synthetic.medisphere.test`;
  createdEmails.push(email);
  return email;
}

function extractCookies(response: Response): string {
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const raw = getSetCookie
    ? getSetCookie.call(response.headers)
    : response.headers.get("set-cookie")
      ? [response.headers.get("set-cookie") as string]
      : [];
  return raw.map((c) => c.split(";")[0]).join("; ");
}

function mergeCookies(existing: string, incoming: string): string {
  const jar = new Map<string, string>();
  for (const source of [existing, incoming]) {
    for (const part of source.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf("=");
      if (idx > 0) {
        jar.set(trimmed.slice(0, idx), trimmed.slice(idx + 1));
      }
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function makeRequest(
  urlPath: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    extraHeaders?: Record<string, string>;
  } = {},
): NextRequest {
  const headers = new Headers();
  if (options.cookie) headers.set("cookie", options.cookie);
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? ORIGIN);
  }
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (options.extraHeaders) {
    for (const [k, v] of Object.entries(options.extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new NextRequest(`${ORIGIN}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

let syntheticIpCounter = 10;
async function registerAndLoginVerifiedUser(params: {
  email: string;
  name: string;
}): Promise<{ userId: string; cookie: string; email: string }> {
  const clientIp = `198.51.100.${(syntheticIpCounter++ % 240) + 1}`;
  clearTestMailbox();
  const regRes = await registerRoute(
    makeRequest("/api/auth/register", {
      method: "POST",
      extraHeaders: { "x-forwarded-for": clientIp },
      body: {
        name: params.name,
        email: params.email,
        password: TEST_PASSWORD,
        intent: "PATIENT",
        preferredLocale: "EN_BD",
        isAdultConfirmed: true,
      },
    }),
  );
  expect(regRes.status).toBe(202);

  const mail = getTestMailboxMessages(params.email).find(
    (m) => m.kind === "EMAIL_VERIFICATION",
  );
  const verifyToken = mail?.testMeta?.token;
  expect(verifyToken).toBeTruthy();
  const verifyRes = await betterAuthGet(
    makeRequest(
      `/api/auth/verify-email?token=${encodeURIComponent(verifyToken as string)}`,
      { method: "GET", extraHeaders: { "x-forwarded-for": clientIp } },
    ),
  );
  expect([200, 302]).toContain(verifyRes.status);

  const loginRes = await loginRoute(
    makeRequest("/api/auth/login", {
      method: "POST",
      extraHeaders: { "x-forwarded-for": clientIp },
      body: { email: params.email, password: TEST_PASSWORD },
    }),
  );
  expect(loginRes.status).toBe(200);
  const cookie = mergeCookies("", extractCookies(loginRes));
  expect(cookie).toContain("session_token");

  const prisma = getPrismaClient();
  const userRow = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: SYSTEM_ACTOR_ID,
      actorScope: "SYSTEM",
      requestId: `lookup-${RUN_ID}`,
    },
    async (tx) =>
      tx.user.findUniqueOrThrow({
        where: { email: params.email.toLowerCase() },
        select: { id: true },
      }),
  );
  return { userId: userRow.id, cookie, email: params.email };
}

function generateTotpCode(
  base32Secret: string,
  timestampMs = Date.now(),
): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const ch of cleaned) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const code =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return (code % 1_000_000).toString().padStart(6, "0");
}

async function enableMfaForSession(cookie: string): Promise<string> {
  const enableRes = await betterAuthPost(
    makeRequest("/api/auth/two-factor/enable", {
      method: "POST",
      cookie,
      body: { password: TEST_PASSWORD },
    }),
  );
  expect(enableRes.status).toBe(200);
  const enableBody = (await enableRes.json()) as { totpURI?: string };
  const secret = new URL(enableBody.totpURI as string).searchParams.get(
    "secret",
  ) as string;
  const code = generateTotpCode(secret);
  const verifyRes = await betterAuthPost(
    makeRequest("/api/auth/two-factor/verify-totp", {
      method: "POST",
      cookie,
      body: { code },
    }),
  );
  expect(verifyRes.status).toBe(200);
  return mergeCookies(cookie, extractCookies(verifyRes));
}

function extractTokenFromMailbox(
  email: string,
  templateKind: "FAMILY_INVITATION" | "CAREGIVER_INVITATION",
): string {
  const messages = getTestMailboxMessages(email).filter(
    (m) => m.kind === templateKind,
  );
  const latest = messages[messages.length - 1];
  expect(latest).toBeTruthy();
  const metaToken = latest?.testMeta?.token;
  if (typeof metaToken === "string" && metaToken.length > 0) {
    return metaToken;
  }
  const match = latest?.text.match(/token=([A-Za-z0-9_-]+)/);
  expect(match?.[1]).toBeTruthy();
  return match![1]!;
}

const hasTestDatabase = Boolean(
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL,
);

describe.skipIf(!hasTestDatabase)(
  "STEP 07E-1: Real PostgreSQL Patient, Family, Guardian, Caregiver, Consent & Baseline Health REST APIs",
  () => {
    beforeAll(async () => {
      process.env.AUTH_SECRET =
        process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32
          ? process.env.AUTH_SECRET
          : `synthetic-test-auth-secret-07e1-${RUN_ID}-0123456789abcdef`;
      process.env.BETTER_AUTH_URL = ORIGIN;
      process.env.NEXT_PUBLIC_APP_URL = ORIGIN;
      process.env.TRUST_PROXY_HEADERS = "true";
      process.env.EMAIL_DELIVERY_MODE = "local_test";
      process.env.CLINICAL_AI_ENABLED = "false";
      process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
      process.env.LIVE_PAYMENTS_ENABLED = "false";
      resetServerEnvCacheForTests();
      resetAuthCacheForTests();
      await seedSubscriptionCatalog({
        prisma: getPrismaClient(),
        requestId: `seed-07e1-${RUN_ID}`,
      });
    }, 60_000);

    afterAll(async () => {
      const prisma = getPrismaClient();
      if (createdEmails.length > 0) {
        await withPlatformSystemTransaction(
          prisma,
          {
            actorUserId: SYSTEM_ACTOR_ID,
            actorScope: "SYSTEM",
            requestId: `cleanup-07e1-${RUN_ID}`,
          },
          async (tx) => {
            await tx.user.deleteMany({
              where: { email: { in: createdEmails } },
            });
          },
        ).catch(() => {});
      }
      await disconnectRuntimePrismaForTests();
      process.env = { ...ORIGINAL_ENV };
      resetServerEnvCacheForTests();
      resetAuthCacheForTests();
    }, 30_000);

    it("1. Enforces auth, CSRF, private no-store headers, patient profiles, age-zones, idempotency, cross-patient isolation & emergency contacts", async () => {
      // Unauthenticated rejection
      const unauthRes = await getMyPatientRoute(
        makeRequest("/api/patients/me"),
      );
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers.get("cache-control")).toContain("private");
      expect(unauthRes.headers.get("cache-control")).toContain("no-store");

      const adult = await registerAndLoginVerifiedUser({
        email: syntheticEmail("adult"),
        name: "Synthetic Adult",
      });
      const senior = await registerAndLoginVerifiedUser({
        email: syntheticEmail("senior"),
        name: "Synthetic Senior",
      });

      // CSRF untrusted origin rejected
      const csrfRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: adult.cookie,
          origin: "https://evil.example.test",
          body: {
            fullName: "Synthetic Adult",
            dateOfBirth: "1990-05-15",
          },
        }),
      );
      expect(csrfRes.status).toBe(403);

      // Independent minor self-registration rejected
      const minorSelfRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: adult.cookie,
          body: {
            fullName: "Minor Attempt",
            dateOfBirth: "2018-01-01",
          },
        }),
      );
      expect(minorSelfRes.status).toBe(403);

      // Create adult profile with Idempotency-Key
      const idempKey = `create-adult-${RUN_ID}`;
      const createPayload = {
        fullName: "Synthetic Adult Patient",
        displayName: "Adult",
        dateOfBirth: "1992-06-15",
        biologicalSex: "FEMALE",
        bloodGroup: "O_POS",
        preferredLocale: "EN_BD",
        phone: "+8801711000111",
        district: "Dhaka",
      };
      const createRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: adult.cookie,
          body: createPayload,
          extraHeaders: { "Idempotency-Key": idempKey },
        }),
      );
      expect(createRes.status).toBe(201);
      expect(createRes.headers.get("cache-control")).toContain("private");
      expect(createRes.headers.get("cache-control")).toContain("no-store");
      const created = (await createRes.json()) as {
        profile: { id: string; ageZone: string };
        idempotentReplay: boolean;
      };
      expect(created.profile.ageZone).toBe("ADULT");
      expect(created.idempotentReplay).toBe(false);

      // Idempotent replay returns 200 with same patient id
      const replayRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: adult.cookie,
          body: createPayload,
          extraHeaders: { "Idempotency-Key": idempKey },
        }),
      );
      expect(replayRes.status).toBe(200);
      const replayed = (await replayRes.json()) as {
        profile: { id: string };
        idempotentReplay: boolean;
      };
      expect(replayed.profile.id).toBe(created.profile.id);
      expect(replayed.idempotentReplay).toBe(true);

      // Idempotency key reused with different payload -> 409 Conflict
      const conflictRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: adult.cookie,
          body: { ...createPayload, displayName: "Tampered" },
          extraHeaders: { "Idempotency-Key": idempKey },
        }),
      );
      expect(conflictRes.status).toBe(409);

      // Unauthorized field update rejected (strict schema)
      const badPatchRes = await patchMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "PATCH",
          cookie: adult.cookie,
          body: { userId: senior.userId, displayName: "Hijack" },
        }),
      );
      expect(badPatchRes.status).toBe(400);

      // Permitted update + completion + age-zone + sensitive identity correction
      const okPatchRes = await patchMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "PATCH",
          cookie: adult.cookie,
          body: { displayName: "Adult Updated", addressLine: "House 10, Dhaka" },
        }),
      );
      expect(okPatchRes.status).toBe(200);

      const completionRes = await getMyCompletionRoute(
        makeRequest("/api/patients/me/completion", { cookie: adult.cookie }),
      );
      expect(completionRes.status).toBe(200);
      const completionBody = (await completionRes.json()) as {
        completion: { percent: number };
      };
      expect(completionBody.completion.percent).toBeGreaterThan(50);

      const ageZoneRes = await getMyAgeZoneRoute(
        makeRequest("/api/patients/me/age-zone", { cookie: adult.cookie }),
      );
      expect(ageZoneRes.status).toBe(200);
      const ageZoneBody = (await ageZoneRes.json()) as { ageZone: string };
      expect(ageZoneBody.ageZone).toBe("ADULT");

      const corrRes = await postIdentityCorrectionRoute(
        makeRequest("/api/patients/me/identity-correction", {
          method: "POST",
          cookie: adult.cookie,
          body: {
            fullName: "Synthetic Adult Corrected",
            correctionReason: "Typographical correction verified by user",
          },
        }),
      );
      expect(corrRes.status).toBe(200);

      // Create senior profile (>= 60 -> SENIOR age zone)
      const seniorCreateRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: senior.cookie,
          body: {
            fullName: "Synthetic Senior Patient",
            dateOfBirth: "1955-03-10",
            biologicalSex: "MALE",
          },
        }),
      );
      expect(seniorCreateRes.status).toBe(201);
      const seniorCreated = (await seniorCreateRes.json()) as {
        profile: { id: string; ageZone: string };
      };
      expect(seniorCreated.profile.ageZone).toBe("SENIOR");

      // Cross-patient isolation: senior cannot read or patch adult's patientId
      const crossRead = await getPatientByIdRoute(
        makeRequest(`/api/patients/${created.profile.id}`, {
          cookie: senior.cookie,
        }),
        { params: Promise.resolve({ patientId: created.profile.id }) },
      );
      expect(crossRead.status).toBe(403);

      const crossPatch = await patchPatientByIdRoute(
        makeRequest(`/api/patients/${created.profile.id}`, {
          method: "PATCH",
          cookie: senior.cookie,
          body: { displayName: "CrossTamper" },
        }),
        { params: Promise.resolve({ patientId: created.profile.id }) },
      );
      expect(crossPatch.status).toBe(403);

      // Emergency contacts CRUD + 5-contact limit + atomic primary uniqueness
      const contactIds: string[] = [];
      for (let i = 1; i <= 5; i++) {
        const res = await postEmergencyContactRoute(
          makeRequest(`/api/patients/${created.profile.id}/emergency-contacts`, {
            method: "POST",
            cookie: adult.cookie,
            body: {
              contactName: `Contact ${i}`,
              relationship: "Sibling",
              phone: `+880171100010${i}`,
              isPrimary: i === 1,
            },
          }),
          { params: Promise.resolve({ patientId: created.profile.id }) },
        );
        expect(res.status).toBe(201);
        const body = (await res.json()) as { contact: { id: string } };
        contactIds.push(body.contact.id);
      }

      // 6th contact rejected
      const sixthRes = await postEmergencyContactRoute(
        makeRequest(`/api/patients/${created.profile.id}/emergency-contacts`, {
          method: "POST",
          cookie: adult.cookie,
          body: {
            contactName: "Contact 6",
            relationship: "Friend",
            phone: "+8801711000199",
          },
        }),
        { params: Promise.resolve({ patientId: created.profile.id }) },
      );
      expect(sixthRes.status).toBe(400);

      // Set 2nd contact primary, update, list, remove
      const primaryRes = await setPrimaryEmergencyContactRoute(
        makeRequest(
          `/api/patients/${created.profile.id}/emergency-contacts/${contactIds[1]}/primary`,
          { method: "POST", cookie: adult.cookie },
        ),
        {
          params: Promise.resolve({
            patientId: created.profile.id,
            contactId: contactIds[1]!,
          }),
        },
      );
      expect(primaryRes.status).toBe(200);

      const listContactsRes = await getEmergencyContactsRoute(
        makeRequest(`/api/patients/${created.profile.id}/emergency-contacts`, {
          cookie: adult.cookie,
        }),
        { params: Promise.resolve({ patientId: created.profile.id }) },
      );
      expect(listContactsRes.status).toBe(200);
      const listContactsBody = (await listContactsRes.json()) as {
        contacts: Array<{ id: string; isPrimary: boolean }>;
      };
      expect(listContactsBody.contacts.filter((c) => c.isPrimary)).toHaveLength(
        1,
      );
      expect(
        listContactsBody.contacts.find((c) => c.id === contactIds[1])?.isPrimary,
      ).toBe(true);

      const patchContactRes = await patchEmergencyContactRoute(
        makeRequest(
          `/api/patients/${created.profile.id}/emergency-contacts/${contactIds[0]}`,
          {
            method: "PATCH",
            cookie: adult.cookie,
            body: { relationship: "Spouse" },
          },
        ),
        {
          params: Promise.resolve({
            patientId: created.profile.id,
            contactId: contactIds[0]!,
          }),
        },
      );
      expect(patchContactRes.status).toBe(200);

      const delContactRes = await deleteEmergencyContactRoute(
        makeRequest(
          `/api/patients/${created.profile.id}/emergency-contacts/${contactIds[4]}`,
          { method: "DELETE", cookie: adult.cookie },
        ),
        {
          params: Promise.resolve({
            patientId: created.profile.id,
            contactId: contactIds[4]!,
          }),
        },
      );
      expect(delContactRes.status).toBe(200);

      // Cross-patient emergency contact read rejected
      const crossContacts = await getEmergencyContactsRoute(
        makeRequest(`/api/patients/${created.profile.id}/emergency-contacts`, {
          cookie: senior.cookie,
        }),
        { params: Promise.resolve({ patientId: created.profile.id }) },
      );
      expect(crossContacts.status).toBe(403);
    }, 60_000);

    it("2. Enforces family APIs, commercial capacity limits, invitation replay protection, transfer & archive", async () => {
      const organizer = await registerAndLoginVerifiedUser({
        email: syntheticEmail("famorg"),
        name: "Family Organizer",
      });
      const memberA = await registerAndLoginVerifiedUser({
        email: syntheticEmail("fammema"),
        name: "Family Member A",
      });
      const memberB = await registerAndLoginVerifiedUser({
        email: syntheticEmail("fammemb"),
        name: "Family Member B",
      });

      // Create family group
      const createFamRes = await postFamiliesRoute(
        makeRequest("/api/families", {
          method: "POST",
          cookie: organizer.cookie,
          body: { name: "Synthetic Household" },
        }),
      );
      expect(createFamRes.status).toBe(201);
      const fam = (await createFamRes.json()) as {
        familyGroup: { id: string };
      };
      const familyId = fam.familyGroup.id;

      // On FREE plan, inviting a 2nd member is blocked by commercial capacity
      const freeInviteRes = await postFamilyInvitationRoute(
        makeRequest(`/api/families/${familyId}/invitations`, {
          method: "POST",
          cookie: organizer.cookie,
          body: { invitedEmail: memberA.email, invitedRole: "ADULT_MEMBER" },
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(freeInviteRes.status).toBe(403);

      // Activate PREMIUM_FAMILY subscription in DB for organizer
      const prisma = getPrismaClient();
      await withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: organizer.userId,
          actorScope: "SYSTEM",
          requestId: `sub-fam-${RUN_ID}`,
        },
        async (tx) => {
          const plan = await tx.subscriptionPlan.findUniqueOrThrow({
            where: { code: "PATIENT_PREMIUM_FAMILY" },
            include: { prices: { where: { billingInterval: "MONTHLY" } } },
          });
          await tx.subscription.create({
            data: {
              ownerType: "USER",
              ownerUserId: organizer.userId,
              category: "PATIENT",
              planId: plan.id,
              planPriceId: plan.prices[0]!.id,
              status: "ACTIVE",
              billingInterval: "MONTHLY",
              billingAnchorDay: new Date().getUTCDate(),
              createdByUserId: organizer.userId,
              currentPeriodStart: new Date(),
              currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
            },
          });
        },
      );

      // Invite memberA and memberB
      clearTestMailbox();
      const invARes = await postFamilyInvitationRoute(
        makeRequest(`/api/families/${familyId}/invitations`, {
          method: "POST",
          cookie: organizer.cookie,
          body: { invitedEmail: memberA.email, invitedRole: "ADULT_MEMBER" },
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(invARes.status).toBe(201);
      const tokenA = extractTokenFromMailbox(memberA.email, "FAMILY_INVITATION");

      const invBRes = await postFamilyInvitationRoute(
        makeRequest(`/api/families/${familyId}/invitations`, {
          method: "POST",
          cookie: organizer.cookie,
          body: { invitedEmail: memberB.email, invitedRole: "ADULT_MEMBER" },
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(invBRes.status).toBe(201);
      const invBBody = (await invBRes.json()) as {
        invitation: { id: string };
      };

      // Resend & revoke memberB invitation
      const resendRes = await resendFamilyInvRoute(
        makeRequest(
          `/api/families/${familyId}/invitations/${invBBody.invitation.id}/resend`,
          { method: "POST", cookie: organizer.cookie },
        ),
        {
          params: Promise.resolve({
            familyId,
            invitationId: invBBody.invitation.id,
          }),
        },
      );
      expect(resendRes.status).toBe(200);

      const revokeRes = await revokeFamilyInvRoute(
        makeRequest(
          `/api/families/${familyId}/invitations/${invBBody.invitation.id}/revoke`,
          { method: "POST", cookie: organizer.cookie },
        ),
        {
          params: Promise.resolve({
            familyId,
            invitationId: invBBody.invitation.id,
          }),
        },
      );
      expect(revokeRes.status).toBe(200);

      // Re-invite memberB and reject it
      clearTestMailbox();
      const invB2Res = await postFamilyInvitationRoute(
        makeRequest(`/api/families/${familyId}/invitations`, {
          method: "POST",
          cookie: organizer.cookie,
          body: { invitedEmail: memberB.email, invitedRole: "ADULT_MEMBER" },
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(invB2Res.status).toBe(201);
      const invB2Body = (await invB2Res.json()) as {
        invitation: { id: string };
      };

      const rejectBRes = await rejectFamilyInvRoute(
        makeRequest("/api/families/invitations/reject", {
          method: "POST",
          cookie: memberB.cookie,
          body: { invitationId: invB2Body.invitation.id },
        }),
      );
      expect(rejectBRes.status).toBe(200);

      // Wrong user trying to accept memberA's token -> 403
      const wrongAcceptRes = await acceptFamilyInvRoute(
        makeRequest("/api/families/invitations/accept", {
          method: "POST",
          cookie: memberB.cookie,
          body: { token: tokenA },
        }),
      );
      expect(wrongAcceptRes.status).toBe(403);

      // memberA accepts tokenA -> 200; replay -> 409
      const acceptARes = await acceptFamilyInvRoute(
        makeRequest("/api/families/invitations/accept", {
          method: "POST",
          cookie: memberA.cookie,
          body: { token: tokenA },
        }),
      );
      expect(acceptARes.status).toBe(200);

      const replayARes = await acceptFamilyInvRoute(
        makeRequest("/api/families/invitations/accept", {
          method: "POST",
          cookie: memberA.cookie,
          body: { token: tokenA },
        }),
      );
      expect(replayARes.status).toBe(409);

      // List families, details, update, members (non-medical), invitations
      const listFamRes = await getFamiliesRoute(
        makeRequest("/api/families", { cookie: organizer.cookie }),
      );
      expect(listFamRes.status).toBe(200);

      const detailRes = await getFamilyDetailRoute(
        makeRequest(`/api/families/${familyId}`, { cookie: memberA.cookie }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(detailRes.status).toBe(200);

      const patchFamRes = await patchFamilyDetailRoute(
        makeRequest(`/api/families/${familyId}`, {
          method: "PATCH",
          cookie: organizer.cookie,
          body: { name: "Synthetic Household Renamed" },
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(patchFamRes.status).toBe(200);

      const membersRes = await getFamilyMembersRoute(
        makeRequest(`/api/families/${familyId}/members`, {
          cookie: organizer.cookie,
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(membersRes.status).toBe(200);
      const membersBody = (await membersRes.json()) as {
        members: Array<{
          memberId: string;
          role: string;
          hasAutomaticMedicalAccess: boolean;
        }>;
      };
      expect(
        membersBody.members.every((m) => m.hasAutomaticMedicalAccess === false),
      ).toBe(true);

      const listInvRes = await getFamilyInvitationsRoute(
        makeRequest(`/api/families/${familyId}/invitations`, {
          cookie: organizer.cookie,
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(listInvRes.status).toBe(200);

      // Transfer organizer to memberA, then original organizer leaves, then archive
      const memberARecord = membersBody.members.find(
        (m) => m.role !== "FAMILY_OWNER",
      );
      expect(memberARecord).toBeTruthy();

      const transferRes = await transferFamilyOrganizerRoute(
        makeRequest(`/api/families/${familyId}/transfer-organizer`, {
          method: "POST",
          cookie: organizer.cookie,
          body: { targetMemberId: memberARecord!.memberId },
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(transferRes.status).toBe(200);

      const leaveRes = await leaveFamilyRoute(
        makeRequest(`/api/families/${familyId}/leave`, {
          method: "POST",
          cookie: organizer.cookie,
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(leaveRes.status).toBe(200);

      // Removing a nonexistent member returns 404/400 (exercise DELETE route)
      const delMissingRes = await deleteFamilyMemberRoute(
        makeRequest(
          `/api/families/${familyId}/members/${crypto.randomUUID()}`,
          { method: "DELETE", cookie: memberA.cookie },
        ),
        {
          params: Promise.resolve({
            familyId,
            memberId: crypto.randomUUID(),
          }),
        },
      );
      expect([400, 404]).toContain(delMissingRes.status);

      const archiveRes = await archiveFamilyRoute(
        makeRequest(`/api/families/${familyId}/archive`, {
          method: "POST",
          cookie: memberA.cookie,
        }),
        { params: Promise.resolve({ familyId }) },
      );
      expect(archiveRes.status).toBe(200);
    }, 60_000);

    it("3. Enforces child/guardian APIs, dedicated compliance permissions, MFA, disputes, caregiver/consent/baseline field redaction & subscription-independent revocation", async () => {
      const guardian = await registerAndLoginVerifiedUser({
        email: syntheticEmail("guardian"),
        name: "Guardian User",
      });
      const coGuardian = await registerAndLoginVerifiedUser({
        email: syntheticEmail("coguardian"),
        name: "Co-Guardian User",
      });
      const complianceAdmin = await registerAndLoginVerifiedUser({
        email: syntheticEmail("compliance"),
        name: "Compliance Admin",
      });
      const financeAdmin = await registerAndLoginVerifiedUser({
        email: syntheticEmail("finance"),
        name: "Finance Admin",
      });
      const patientOwner = await registerAndLoginVerifiedUser({
        email: syntheticEmail("patowner"),
        name: "Patient Owner",
      });
      const caregiver = await registerAndLoginVerifiedUser({
        email: syntheticEmail("caregiver"),
        name: "Caregiver User",
      });

      // Elevate complianceAdmin (COMPLIANCE_ADMIN + real TOTP MFA) and financeAdmin (FINANCE_ADMIN + MFA)
      const complianceCookie = await enableMfaForSession(complianceAdmin.cookie);
      const financeCookie = await enableMfaForSession(financeAdmin.cookie);
      const prisma = getPrismaClient();
      await withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: complianceAdmin.userId,
          actorScope: "SYSTEM",
          requestId: `roles-07e1-${RUN_ID}`,
        },
        async (tx) => {
          await tx.user.update({
            where: { id: complianceAdmin.userId },
            data: { platformRole: "COMPLIANCE_ADMIN", mfaEnforced: true },
          });
          await tx.platformRoleAssignment.create({
            data: {
              userId: complianceAdmin.userId,
              role: "COMPLIANCE_ADMIN",
              reason: "Synthetic STEP 07E-1 test compliance admin",
            },
          });
          await tx.user.update({
            where: { id: financeAdmin.userId },
            data: { platformRole: "FINANCE_ADMIN", mfaEnforced: true },
          });
          await tx.platformRoleAssignment.create({
            data: {
              userId: financeAdmin.userId,
              role: "FINANCE_ADMIN",
              reason: "Synthetic STEP 07E-1 test finance admin",
            },
          });
        },
      );
      complianceAdmin.cookie = complianceCookie;
      financeAdmin.cookie = financeCookie;

      // Create guardian-managed minor (starts PENDING_REVIEW)
      const createMinorRes = await postMinorsRoute(
        makeRequest("/api/patients/minors", {
          method: "POST",
          cookie: guardian.cookie,
          body: {
            fullName: "Synthetic Minor Child",
            dateOfBirth: "2018-04-12",
            biologicalSex: "MALE",
            relationshipType: "FATHER",
            authorityScope: "FULL_PARENTAL",
            verificationEvidenceNote: "Synthetic birth certificate reference",
          },
        }),
      );
      expect(createMinorRes.status).toBe(201);
      const minorCreated = (await createMinorRes.json()) as {
        minorPatientId: string;
        guardianRelationshipId: string;
        verificationStatus: string;
        hasPrivateAccessYet: boolean;
      };
      expect(minorCreated.hasPrivateAccessYet).toBe(false);
      expect(minorCreated.verificationStatus).toBe("PENDING_REVIEW");

      const minorId = minorCreated.minorPatientId;
      const relId = minorCreated.guardianRelationshipId;

      // Pending guardian cannot access private minor profile yet
      const pendingMinorRead = await getMinorDetailRoute(
        makeRequest(`/api/patients/minors/${minorId}`, {
          cookie: guardian.cookie,
        }),
        { params: Promise.resolve({ patientId: minorId }) },
      );
      expect(pendingMinorRead.status).toBe(403);

      // Finance admin & regular user denied compliance guardian queue (dedicated permission!)
      const financeQueueRes = await getAdminGuardians(
        makeRequest("/api/admin/guardians", { cookie: financeAdmin.cookie }),
      );
      expect(financeQueueRes.status).toBe(403);

      const userQueueRes = await getAdminGuardians(
        makeRequest("/api/admin/guardians", { cookie: guardian.cookie }),
      );
      expect(userQueueRes.status).toBe(403);

      // Compliance admin reads queue, requests additional info, then verifies
      const compQueueRes = await getAdminGuardians(
        makeRequest("/api/admin/guardians?status=PENDING_REVIEW", {
          cookie: complianceAdmin.cookie,
        }),
      );
      expect(compQueueRes.status).toBe(200);

      const infoReqRes = await reviewAdminGuardian(
        makeRequest(`/api/admin/guardians/${relId}/review`, {
          method: "POST",
          cookie: complianceAdmin.cookie,
          body: {
            decision: "REQUEST_INFO",
            reviewNote: "Please confirm synthetic family record reference.",
          },
        }),
        { params: Promise.resolve({ relationshipId: relId }) },
      );
      expect(infoReqRes.status).toBe(200);

      const approveRes = await reviewAdminGuardian(
        makeRequest(`/api/admin/guardians/${relId}/review`, {
          method: "POST",
          cookie: complianceAdmin.cookie,
          body: {
            decision: "VERIFY",
            reviewNote: "Synthetic guardianship evidence verified.",
          },
        }),
        { params: Promise.resolve({ relationshipId: relId }) },
      );
      expect(approveRes.status).toBe(200);

      // Verified guardian can read & update minor, list dependents/relationships/history
      const verifiedMinorRead = await getMinorDetailRoute(
        makeRequest(`/api/patients/minors/${minorId}`, {
          cookie: guardian.cookie,
        }),
        { params: Promise.resolve({ patientId: minorId }) },
      );
      expect(verifiedMinorRead.status).toBe(200);

      const patchMinorRes = await patchMinorDetailRoute(
        makeRequest(`/api/patients/minors/${minorId}`, {
          method: "PATCH",
          cookie: guardian.cookie,
          body: { displayName: "Kiddo" },
        }),
        { params: Promise.resolve({ patientId: minorId }) },
      );
      expect(patchMinorRes.status).toBe(200);

      const minorsListRes = await getMinorsRoute(
        makeRequest("/api/patients/minors", { cookie: guardian.cookie }),
      );
      expect(minorsListRes.status).toBe(200);

      const depsRes = await getMyDependentsRoute(
        makeRequest("/api/patients/me/dependents", { cookie: guardian.cookie }),
      );
      expect(depsRes.status).toBe(200);

      // Request additional guardian authority
      const addGuardRes = await postGuardianRelationshipRoute(
        makeRequest("/api/guardians/relationships", {
          method: "POST",
          cookie: coGuardian.cookie,
          body: {
            minorPatientId: minorId,
            relationshipType: "MOTHER",
            authorityScope: "EMERGENCY_AND_CARE",
            verificationEvidenceNote: "Co-guardian synthetic application",
          },
        }),
      );
      expect(addGuardRes.status).toBe(201);

      const listGuardRelRes = await getGuardianRelationshipsRoute(
        makeRequest(`/api/guardians/relationships?minorPatientId=${minorId}`, {
          cookie: guardian.cookie,
        }),
      );
      expect(listGuardRelRes.status).toBe(200);

      const statusGuardRes = await getGuardianRelationshipDetailRoute(
        makeRequest(`/api/guardians/relationships/${relId}`, {
          cookie: guardian.cookie,
        }),
        { params: Promise.resolve({ relationshipId: relId }) },
      );
      expect(statusGuardRes.status).toBe(200);

      const histGuardRes = await getGuardianHistoryRoute(
        makeRequest(`/api/guardians/relationships/${relId}/history`, {
          cookie: guardian.cookie,
        }),
        { params: Promise.resolve({ relationshipId: relId }) },
      );
      expect(histGuardRes.status).toBe(200);

      // Report dispute -> immediately fails closed for minor read!
      const disputeRes = await postGuardianDisputeRoute(
        makeRequest(`/api/guardians/relationships/${relId}/dispute`, {
          method: "POST",
          cookie: coGuardian.cookie,
          body: { reason: "Synthetic custody dispute pending review" },
        }),
        { params: Promise.resolve({ relationshipId: relId }) },
      );
      expect(disputeRes.status).toBe(200);

      const disputedRead = await getMinorDetailRoute(
        makeRequest(`/api/patients/minors/${minorId}`, {
          cookie: guardian.cookie,
        }),
        { params: Promise.resolve({ patientId: minorId }) },
      );
      expect(disputedRead.status).toBe(403);

      // Compliance admin suspends authority
      const suspendGuardRes = await statusAdminGuardian(
        makeRequest(`/api/admin/guardians/${relId}/status`, {
          method: "POST",
          cookie: complianceAdmin.cookie,
          body: { action: "SUSPEND", reason: "Suspended during dispute audit" },
        }),
        { params: Promise.resolve({ relationshipId: relId }) },
      );
      expect(suspendGuardRes.status).toBe(200);

      // === CAREGIVER, EXPLICIT CONSENT & FIELD-REDACTED BASELINE HEALTH ===
      const patCreateRes = await postMyPatientRoute(
        makeRequest("/api/patients/me", {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            fullName: "Synthetic Consent Owner",
            dateOfBirth: "1985-08-20",
            biologicalSex: "FEMALE",
            bloodGroup: "A_POS",
          },
        }),
      );
      expect(patCreateRes.status).toBe(201);
      const patId = ((await patCreateRes.json()) as { profile: { id: string } })
        .profile.id;

      // Upsert baseline health summary (UNKNOWN, NONE_REPORTED, PATIENT_REPORTED)
      const putBaselineRes = await putBaselineHealthRoute(
        makeRequest(`/api/patients/${patId}/baseline-health`, {
          method: "PUT",
          cookie: patientOwner.cookie,
          body: {
            bloodGroup: "A_POS",
            bloodGroupStatus: "PATIENT_REPORTED",
            allergiesStatus: "PATIENT_REPORTED",
            allergiesSummary: "Penicillin rash (synthetic)",
            medicationsStatus: "PATIENT_REPORTED",
            currentMedicationsSummary: "SECRET_MEDICATION_ALPHA",
            conditionsStatus: "NONE_REPORTED",
            notesStatus: "PATIENT_REPORTED",
            emergencyNotes: "SECRET_EMERGENCY_NOTE_BETA",
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(putBaselineRes.status).toBe(200);
      const baselineUpserted = (await putBaselineRes.json()) as {
        baseline: { clinicianVerified: boolean; provenanceLabel: string };
      };
      expect(baselineUpserted.baseline.clinicianVerified).toBe(false);
      expect(baselineUpserted.baseline.provenanceLabel).toBe(
        "PATIENT_REPORTED_UNVERIFIED",
      );

      // Platform compliance admin is DENIED reading patient baseline health
      const adminBaselineDenied = await getBaselineHealthRoute(
        makeRequest(`/api/patients/${patId}/baseline-health`, {
          cookie: complianceAdmin.cookie,
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(adminBaselineDenied.status).toBe(403);

      // Invite caregiver, revoke a separate invitation, reject another, accept active one
      clearTestMailbox();
      const cgInvRevoke = await postCaregiverInviteRoute(
        makeRequest(`/api/patients/${patId}/caregivers/invitations`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            invitedEmail: caregiver.email,
            relationshipLabel: "Family Caregiver",
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(cgInvRevoke.status).toBe(201);
      const cgInvId = (
        (await cgInvRevoke.json()) as { invitation: { id: string } }
      ).invitation.id;

      const cgRevokeInvRes = await revokeCaregiverInvRoute(
        makeRequest(
          `/api/patients/${patId}/caregivers/invitations/${cgInvId}/revoke`,
          { method: "POST", cookie: patientOwner.cookie },
        ),
        { params: Promise.resolve({ patientId: patId, invitationId: cgInvId }) },
      );
      expect(cgRevokeInvRes.status).toBe(200);

      // Invite & reject
      clearTestMailbox();
      const cgInvRej = await postCaregiverInviteRoute(
        makeRequest(`/api/patients/${patId}/caregivers/invitations`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            invitedEmail: caregiver.email,
            relationshipLabel: "Family Caregiver",
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(cgInvRej.status).toBe(201);
      const cgInvRejId = (
        (await cgInvRej.json()) as { invitation: { id: string } }
      ).invitation.id;
      const rejCgRes = await rejectCaregiverInvRoute(
        makeRequest("/api/caregivers/invitations/reject", {
          method: "POST",
          cookie: caregiver.cookie,
          body: { invitationId: cgInvRejId },
        }),
      );
      expect(rejCgRes.status).toBe(200);

      // Invite & accept
      clearTestMailbox();
      const cgInvOk = await postCaregiverInviteRoute(
        makeRequest(`/api/patients/${patId}/caregivers/invitations`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            invitedEmail: caregiver.email,
            relationshipLabel: "Primary Caregiver",
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(cgInvOk.status).toBe(201);
      const cgTokenOk = extractTokenFromMailbox(
        caregiver.email,
        "CAREGIVER_INVITATION",
      );
      const acceptCgRes = await acceptCaregiverInvRoute(
        makeRequest("/api/caregivers/invitations/accept", {
          method: "POST",
          cookie: caregiver.cookie,
          body: { token: cgTokenOk },
        }),
      );
      expect(acceptCgRes.status).toBe(200);
      const cgRelId = (
        (await acceptCgRes.json()) as {
          relationshipId: string;
          hasAutomaticMedicalAccess: boolean;
        }
      ).relationshipId;

      // List caregiver relationships
      const listCgRes = await getCaregiversRoute(
        makeRequest(`/api/patients/${patId}/caregivers`, {
          cookie: patientOwner.cookie,
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(listCgRes.status).toBe(200);

      // Caregiver WITHOUT consent is DENIED baseline health
      const cgNoConsentRes = await getBaselineHealthRoute(
        makeRequest(
          `/api/patients/${patId}/baseline-health?purpose=EMERGENCY_PROFILE_VIEW`,
          { cookie: caregiver.cookie },
        ),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(cgNoConsentRes.status).toBe(403);

      // Grant explicit consent for EMERGENCY_PROFILE_VIEW, ONLY BLOOD_GROUP & ALLERGIES
      const grantRes = await postConsentRoute(
        makeRequest(`/api/patients/${patId}/consents`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            granteeType: "CAREGIVER_USER",
            granteeUserId: caregiver.userId,
            purpose: "EMERGENCY_PROFILE_VIEW",
            allowedCategories: ["BLOOD_GROUP", "ALLERGIES"],
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(grantRes.status).toBe(201);
      const consentId = ((await grantRes.json()) as { consent: { id: string } })
        .consent.id;

      // Purpose mismatch -> 403
      const wrongPurposeRes = await getBaselineHealthRoute(
        makeRequest(
          `/api/patients/${patId}/baseline-health?purpose=CARE_COORDINATION`,
          { cookie: caregiver.cookie },
        ),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(wrongPurposeRes.status).toBe(403);

      // Disallowed purpose for baseline -> 403
      const disallowedPurposeRes = await getBaselineHealthRoute(
        makeRequest(
          `/api/patients/${patId}/baseline-health?purpose=PROFILE_VIEW`,
          { cookie: caregiver.cookie },
        ),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(disallowedPurposeRes.status).toBe(403);

      // Matching purpose -> 200 with strict field-level redaction (NO leakage!)
      const allowedBaselineRes = await getBaselineHealthRoute(
        makeRequest(
          `/api/patients/${patId}/baseline-health?purpose=EMERGENCY_PROFILE_VIEW`,
          { cookie: caregiver.cookie },
        ),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(allowedBaselineRes.status).toBe(200);
      const allowedRawText = await allowedBaselineRes.text();
      expect(allowedRawText).toContain("Penicillin rash (synthetic)");
      expect(allowedRawText).not.toContain("SECRET_MEDICATION_ALPHA");
      expect(allowedRawText).not.toContain("SECRET_EMERGENCY_NOTE_BETA");
      const allowedJson = JSON.parse(allowedRawText) as {
        baseline: {
          clinicianVerified: boolean;
          medications: { redactedByConsent?: boolean };
          emergencyNotes: { redactedByConsent?: boolean };
        };
      };
      expect(allowedJson.baseline.clinicianVerified).toBe(false);
      expect(allowedJson.baseline.medications.redactedByConsent).toBe(true);
      expect(allowedJson.baseline.emergencyNotes.redactedByConsent).toBe(true);

      // Owner reads consents, consent detail, baseline history & access history
      const listConsentsRes = await getConsentsRoute(
        makeRequest(`/api/patients/${patId}/consents?status=ACTIVE`, {
          cookie: patientOwner.cookie,
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(listConsentsRes.status).toBe(200);

      const detailConsentRes = await getConsentDetailRoute(
        makeRequest(`/api/patients/${patId}/consents/${consentId}`, {
          cookie: patientOwner.cookie,
        }),
        { params: Promise.resolve({ patientId: patId, consentId }) },
      );
      expect(detailConsentRes.status).toBe(200);

      const baselineHistRes = await getBaselineHealthHistoryRoute(
        makeRequest(`/api/patients/${patId}/baseline-health/history`, {
          cookie: patientOwner.cookie,
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(baselineHistRes.status).toBe(200);

      const accessHistRes = await getPatientAccessHistoryRoute(
        makeRequest(`/api/patients/${patId}/access-history`, {
          cookie: patientOwner.cookie,
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(accessHistRes.status).toBe(200);

      // Immediate revocation on FREE tier (subscription-independent safety floor)
      const revokeGrantRes = await revokeConsentRoute(
        makeRequest(`/api/patients/${patId}/consents/${consentId}/revoke`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: { reason: "Patient revoked emergency consent" },
        }),
        { params: Promise.resolve({ patientId: patId, consentId }) },
      );
      expect(revokeGrantRes.status).toBe(200);

      // Immediately denied on next request
      const afterRevokeRes = await getBaselineHealthRoute(
        makeRequest(
          `/api/patients/${patId}/baseline-health?purpose=EMERGENCY_PROFILE_VIEW`,
          { cookie: caregiver.cookie },
        ),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(afterRevokeRes.status).toBe(403);

      // Grant a new consent then test revoke-recipient bulk revocation + caregiver suspend/revoke/history
      const grant2Res = await postConsentRoute(
        makeRequest(`/api/patients/${patId}/consents`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            granteeType: "CAREGIVER_USER",
            granteeUserId: caregiver.userId,
            purpose: "CARE_COORDINATION",
            allowedCategories: ["BLOOD_GROUP"],
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(grant2Res.status).toBe(201);

      const revokeAllRes = await revokeRecipientConsentsRoute(
        makeRequest(`/api/patients/${patId}/consents/revoke-recipient`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: {
            granteeUserId: caregiver.userId,
            reason: "Revoking all grants for recipient",
          },
        }),
        { params: Promise.resolve({ patientId: patId }) },
      );
      expect(revokeAllRes.status).toBe(200);
      expect(((await revokeAllRes.json()) as { revokedCount: number }).revokedCount).toBe(
        1,
      );

      const suspendCgRes = await suspendCaregiverRelRoute(
        makeRequest(`/api/patients/${patId}/caregivers/${cgRelId}/suspend`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: { reason: "Temporarily paused caregiver access" },
        }),
        { params: Promise.resolve({ patientId: patId, relationshipId: cgRelId }) },
      );
      expect(suspendCgRes.status).toBe(200);

      const revokeCgRes = await revokeCaregiverRelRoute(
        makeRequest(`/api/patients/${patId}/caregivers/${cgRelId}/revoke`, {
          method: "POST",
          cookie: patientOwner.cookie,
          body: { reason: "Ended caregiver delegation" },
        }),
        { params: Promise.resolve({ patientId: patId, relationshipId: cgRelId }) },
      );
      expect(revokeCgRes.status).toBe(200);

      const histCgRes = await getCaregiverHistoryRoute(
        makeRequest(`/api/patients/${patId}/caregivers/${cgRelId}/history`, {
          cookie: patientOwner.cookie,
        }),
        { params: Promise.resolve({ patientId: patId, relationshipId: cgRelId }) },
      );
      expect(histCgRes.status).toBe(200);
    }, 90_000);
  },
);
