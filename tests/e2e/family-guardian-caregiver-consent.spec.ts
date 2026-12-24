import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const RUN_ID = crypto.randomBytes(4).toString("hex");
const E2E_PASSWORD = `MediSphereE3#${RUN_ID}9A`;
const createdEmails: string[] = [];
const SCREENSHOT_DIR = path.resolve(process.cwd(), "test-results/step07e3");

async function queryTestDbAsSystem(sql: string, params: unknown[] = []) {
  const url =
    process.env.TEST_DIRECT_DATABASE_URL || process.env.TEST_DATABASE_URL;
  if (!url || !url.includes("medisphere_test")) {
    throw new Error("E2E DB helper requires medisphere_test.");
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT
         set_config('app.actor_scope', 'SYSTEM', true),
         set_config('app.actor_user_id', '00000000-0000-0000-0000-000000000000', true),
         set_config('app.request_id', 'e2e-07e3-system', true)`,
    );
    const res = await client.query(sql, params);
    await client.query("COMMIT");
    return res;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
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

async function createAuthenticatedContext(
  browser: Browser,
  baseURL: string,
  prefix: string,
): Promise<{
  context: Awaited<ReturnType<Browser["newContext"]>>;
  page: Page;
  email: string;
  userId: string;
}> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  const email = `e2e.07e3.${prefix}.${RUN_ID}@synthetic.medisphere.test`;
  createdEmails.push(email);

  const regRes = await page.request.post(`${baseURL}/api/auth/register`, {
    headers: { origin: baseURL },
    data: {
      intent: "PATIENT",
      name: `Synthetic ${prefix}`,
      email,
      password: E2E_PASSWORD,
      preferredLocale: "EN_BD",
      isAdultConfirmed: true,
    },
  });
  expect(regRes.status()).toBe(202);

  const userRow = await queryTestDbAsSystem(
    `UPDATE public.users SET email_verified = true WHERE email = $1 RETURNING id::text AS id`,
    [email],
  );
  const userId = userRow.rows[0]?.id as string;
  expect(userId).toBeTruthy();

  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(E2E_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/account|\/patient/, { timeout: 20_000 });

  return { context, page, email, userId };
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
}

test.describe("STEP 07E-3 Family, Guardian, Caregiver, Consent, Access History & Admin Guardian E2E", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test.afterAll(async () => {
    if (createdEmails.length > 0) {
      await queryTestDbAsSystem(
        `DELETE FROM public.users WHERE email = ANY($1::text[])`,
        [createdEmails],
      ).catch(() => {});
    }
  });

  test("1. Family workspace creation, seat capacity, invitations, responsive EN/BN & dark mode", async ({
    browser,
    baseURL,
  }) => {
    const { context, page } = await createAuthenticatedContext(
      browser,
      baseURL!,
      "famowner",
    );
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/patient/family");
      await expect(
        page.getByRole("heading", { name: "Family Workspace", exact: true }),
      ).toBeVisible();

      // Create family workspace
      await page.locator("#family-create-name").fill("Synthetic Care Family");
      await page
        .getByRole("button", { name: /Create family workspace/i })
        .click();
      await expect(page.getByText(/Family workspace created/i)).toBeVisible();
      await expect(page.getByText("1 / 1")).toBeVisible();

      await assertNoHorizontalOverflow(page);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, "family-desktop-1440.png"),
        fullPage: false,
      });

      // Dark mode screenshot
      await page.getByTestId("theme-toggle").click();
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, "family-desktop-dark.png"),
        fullPage: false,
      });
      await page.getByTestId("theme-toggle").click();

      // Switch to Bengali and verify multi-viewport (375, 390, 768, 1024, 1440)
      await page.getByTestId("locale-toggle").click();
      await expect(
        page.getByRole("heading", { name: "পরিবার ওয়ার্কস্পেস", exact: true }),
      ).toBeVisible();

      for (const width of [375, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/patient/family");
        await expect(
          page.getByRole("heading", { name: "পরিবার ওয়ার্কস্পেস", exact: true }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);
        if (width === 390) {
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, "family-mobile-390-bn.png"),
            fullPage: true,
          });
        }
      }

      // Invitations page loads cleanly
      await page.setViewportSize({ width: 1280, height: 850 });
      await page.goto("/patient/family/invitations");
      await expect(
        page.getByRole("heading", { name: "পারিবারিক আমন্ত্রণ", exact: true }),
      ).toBeVisible();

      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("2. Guardian minor registration, unauthorized admin rejection, real MFA compliance verification & dispute fail-closed", async ({
    browser,
    baseURL,
  }) => {
    const guardian = await createAuthenticatedContext(
      browser,
      baseURL!,
      "guard",
    );
    const compliance = await createAuthenticatedContext(
      browser,
      baseURL!,
      "compadm",
    );

    try {
      // Guardian is rejected from /admin/guardians
      await guardian.page.goto("/admin/guardians");
      await expect(guardian.page.getByRole("alert")).toBeVisible();

      // Guardian registers a minor via /patient/dependents UI
      await guardian.page.setViewportSize({ width: 1440, height: 900 });
      await guardian.page.goto("/patient/dependents");
      await guardian.page
        .locator("#minor-full-name")
        .fill("Synthetic Dependent Child");
      await guardian.page.locator("#minor-display-name").fill("Little Star");
      await guardian.page.locator("#minor-dob").fill("2018-05-10");
      await guardian.page
        .locator("#minor-evidence")
        .fill("Synthetic guardian birth record note");
      await guardian.page
        .getByRole("button", { name: /Submit minor profile/i })
        .click();
      await expect(
        guardian.page.getByText(/Minor profile created/i),
      ).toBeVisible();
      // Pending guardian sees restricted notice (private details NOT shown)
      await expect(
        guardian.page.getByText(/Guardian authority is pending verification/i),
      ).toBeVisible();
      await expect(
        guardian.page.getByText("Synthetic Dependent Child"),
      ).toHaveCount(0);

      // Setup COMPLIANCE_ADMIN + real TOTP MFA for compliance context
      const enableRes = await compliance.page.request.post(
        `${baseURL}/api/auth/two-factor/enable`,
        {
          headers: { origin: baseURL! },
          data: { password: E2E_PASSWORD },
        },
      );
      expect(enableRes.status()).toBe(200);
      const enableBody = (await enableRes.json()) as { totpURI?: string };
      const secret = new URL(enableBody.totpURI!).searchParams.get("secret")!;
      const totpCode = generateTotpCode(secret);
      const verifyTotpRes = await compliance.page.request.post(
        `${baseURL}/api/auth/two-factor/verify-totp`,
        {
          headers: { origin: baseURL! },
          data: { code: totpCode },
        },
      );
      expect(verifyTotpRes.status()).toBe(200);

      await queryTestDbAsSystem(
        `UPDATE public.users SET platform_role = 'COMPLIANCE_ADMIN', mfa_enforced = true WHERE id = $1::uuid`,
        [compliance.userId],
      );
      await queryTestDbAsSystem(
        `INSERT INTO public.platform_role_assignments (user_id, role, reason) VALUES ($1::uuid, 'COMPLIANCE_ADMIN', 'Synthetic E2E compliance reviewer')`,
        [compliance.userId],
      );

      // Compliance admin reviews & approves via /admin/guardians UI
      await compliance.page.setViewportSize({ width: 1440, height: 900 });
      await compliance.page.goto("/admin/guardians");
      await expect(
        compliance.page.getByRole("heading", {
          name: /Compliance Guardian Verification Queue/i,
        }),
      ).toBeVisible();
      await compliance.page.screenshot({
        path: path.join(SCREENSHOT_DIR, "admin-guardians-1440.png"),
        fullPage: false,
      });

      const targetRow = compliance.page
        .locator("tr")
        .filter({ hasText: "Synthetic guardian birth record note" })
        .first();
      await expect(targetRow).toBeVisible();
      await targetRow.getByRole("button", { name: /Verify Guardian/i }).click();
      await expect(
        compliance.page.getByText(/Guardian review decision recorded/i),
      ).toBeVisible();

      // Guardian now sees verified child profile on /patient/dependents
      await guardian.page.goto("/patient/dependents");
      await expect(
        guardian.page.getByText("Synthetic Dependent Child"),
      ).toBeVisible();

      // Guardian visits /patient/guardians, captures screenshot, and reports dispute
      await guardian.page.goto("/patient/guardians");
      await expect(
        guardian.page.getByRole("heading", {
          name: /Guardian Authority Management/i,
        }),
      ).toBeVisible();
      await guardian.page.screenshot({
        path: path.join(SCREENSHOT_DIR, "guardians-1440.png"),
        fullPage: false,
      });

      await guardian.page
        .getByRole("button", { name: /Report Dispute/i })
        .first()
        .click();
      await guardian.page
        .locator("#dispute-reason-input")
        .fill("Synthetic custody dispute for verification test");
      await guardian.page.getByRole("button", { name: /^Confirm$/i }).click();
      await expect(
        guardian.page.getByText(/Guardian dispute recorded/i),
      ).toBeVisible();

      // Disputed guardian is immediately restricted on /patient/dependents
      await guardian.page.goto("/patient/dependents");
      await expect(
        guardian.page.getByText("Synthetic Dependent Child"),
      ).toHaveCount(0);
    } finally {
      await guardian.context.close();
      await compliance.context.close();
    }
  });

  test("3. Caregiver invite, no-consent denial, opt-in scoped consent, cross-context immediate revocation & access history", async ({
    browser,
    baseURL,
  }) => {
    const patient = await createAuthenticatedContext(
      browser,
      baseURL!,
      "patpriv",
    );
    const caregiver = await createAuthenticatedContext(
      browser,
      baseURL!,
      "cguser",
    );

    try {
      // Patient creates profile & baseline health with 2 categories
      const createPatRes = await patient.page.request.post(
        `${baseURL}/api/patients/me`,
        {
          headers: { origin: baseURL! },
          data: {
            fullName: "Synthetic Privacy Patient",
            dateOfBirth: "1988-09-12",
            biologicalSex: "FEMALE",
            bloodGroup: "B_POS",
          },
        },
      );
      expect(createPatRes.status()).toBe(201);
      const patId = (
        (await createPatRes.json()) as { profile: { id: string } }
      ).profile.id;

      const putBaseRes = await patient.page.request.put(
        `${baseURL}/api/patients/${patId}/baseline-health`,
        {
          headers: { origin: baseURL! },
          data: {
            bloodGroup: "B_POS",
            bloodGroupStatus: "PATIENT_REPORTED",
            allergiesStatus: "PATIENT_REPORTED",
            allergiesSummary: "Synthetic Latex Allergy",
            medicationsStatus: "PATIENT_REPORTED",
            currentMedicationsSummary: "SECRET_MED_HIDDEN_BY_CONSENT",
            conditionsStatus: "NONE_REPORTED",
            notesStatus: "NONE_REPORTED",
          },
        },
      );
      expect(putBaseRes.status()).toBe(200);

      // Patient invites caregiver via /patient/caregivers UI
      await patient.page.setViewportSize({ width: 1440, height: 900 });
      await patient.page.goto("/patient/caregivers");
      await patient.page.locator("#cg-invite-email").fill(caregiver.email);
      await patient.page.locator("#cg-invite-label").fill("Trusted Sibling");
      await patient.page
        .getByRole("button", { name: /Send caregiver invitation/i })
        .click();
      await expect(
        patient.page.getByText(/Caregiver invitation sent/i),
      ).toBeVisible();
      await patient.page.screenshot({
        path: path.join(SCREENSHOT_DIR, "caregivers-1440.png"),
        fullPage: false,
      });

      // Activate caregiver relationship in isolated test DB (since test mailbox is in server memory)
      await queryTestDbAsSystem(
        `INSERT INTO public.caregiver_relationships (patient_id, caregiver_user_id, relationship_label, scope, status, granted_by_user_id, granted_at, updated_at)
         VALUES ($1::uuid, $2::uuid, 'Trusted Sibling', 'CARE_COORDINATION', 'ACTIVE', $3::uuid, NOW(), NOW())`,
        [patId, caregiver.userId, patient.userId],
      );

      // Caregiver WITHOUT consent is DENIED baseline health
      const deniedBefore = await caregiver.page.request.get(
        `${baseURL}/api/patients/${patId}/baseline-health?purpose=EMERGENCY_PROFILE_VIEW`,
      );
      expect(deniedBefore.status()).toBe(403);

      // Patient visits /patient/consents -> ZERO categories preselected!
      await patient.page.goto("/patient/consents");
      await expect(
        patient.page.getByRole("heading", {
          name: /Privacy & Consent Center/i,
        }),
      ).toBeVisible();
      const checkedCount = await patient.page
        .locator('input[type="checkbox"]:checked')
        .count();
      expect(checkedCount).toBe(0);

      // Select recipient and ONLY Allergies
      await patient.page
        .locator("#consent-recipient")
        .selectOption(caregiver.userId);
      await patient.page
        .locator("#consent-purpose")
        .selectOption("EMERGENCY_PROFILE_VIEW");
      await patient.page.getByLabel("Allergies").check();
      await patient.page.screenshot({
        path: path.join(SCREENSHOT_DIR, "consents-1440.png"),
        fullPage: false,
      });

      // Review confirmation dialog
      await patient.page
        .getByRole("button", { name: /Review consent before confirming/i })
        .click();
      await expect(patient.page.getByRole("dialog")).toBeVisible();
      await patient.page.screenshot({
        path: path.join(SCREENSHOT_DIR, "consent-confirm-dialog-1440.png"),
        fullPage: false,
      });
      await patient.page
        .getByRole("button", { name: /Confirm & Grant Consent/i })
        .click();
      await expect(
        patient.page.getByText(/Explicit consent granted/i),
      ).toBeVisible();

      // Caregiver context now reads Allergies ONLY (Medications redacted!)
      const allowedAfter = await caregiver.page.request.get(
        `${baseURL}/api/patients/${patId}/baseline-health?purpose=EMERGENCY_PROFILE_VIEW`,
      );
      expect(allowedAfter.status()).toBe(200);
      const allowedText = await allowedAfter.text();
      expect(allowedText).toContain("Synthetic Latex Allergy");
      expect(allowedText).not.toContain("SECRET_MED_HIDDEN_BY_CONSENT");

      // Patient revokes consent via UI -> caregiver immediately blocked!
      await patient.page
        .getByRole("button", { name: /Revoke grant/i })
        .first()
        .click();
      await patient.page
        .locator("#consent-revoke-reason")
        .fill("Patient revoked caregiver access in E2E test");
      await patient.page.getByRole("button", { name: /^Confirm$/i }).click();
      await expect(
        patient.page.getByText(/Consent grant revoked immediately/i),
      ).toBeVisible();

      const deniedAfterRevoke = await caregiver.page.request.get(
        `${baseURL}/api/patients/${patId}/baseline-health?purpose=EMERGENCY_PROFILE_VIEW`,
      );
      expect(deniedAfterRevoke.status()).toBe(403);

      // Patient views Access History
      await patient.page.goto("/patient/access-history");
      await expect(
        patient.page.getByRole("heading", { name: /Patient Access History/i }),
      ).toBeVisible();
      await patient.page.screenshot({
        path: path.join(SCREENSHOT_DIR, "access-history-1440.png"),
        fullPage: false,
      });
    } finally {
      await patient.context.close();
      await caregiver.context.close();
    }
  });
});
