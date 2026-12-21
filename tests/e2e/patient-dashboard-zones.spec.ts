import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { expect, test } from "@playwright/test";
import pg from "pg";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const RUN_ID = crypto.randomBytes(4).toString("hex");
const E2E_PASSWORD = `MediSpherePatE2E#${RUN_ID}9A`;
const createdEmails: string[] = [];
const SCREENSHOT_DIR = path.resolve(process.cwd(), "test-results/step07e2");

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
         set_config('app.request_id', 'e2e-system-helper', true)`,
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

async function registerVerifyAndLogin(
  page: import("@playwright/test").Page,
  baseURL: string,
  prefix: string,
): Promise<{ email: string; userId: string }> {
  const email = `e2e.pat.${prefix}.${RUN_ID}@synthetic.medisphere.test`;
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

  return { email, userId };
}

async function assertNoHorizontalOverflow(
  page: import("@playwright/test").Page,
) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
}

test.describe("STEP 07E-2 Patient Dashboard, Profile, Health Summary, Emergency Contacts & Age Zones E2E", () => {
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

  test("1. Unauthenticated redirect, profile creation/edit, health summary CRUD, emergency contacts CRUD, EN/BN & light/dark modes, responsive viewports", async ({
    page,
    baseURL,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // Unauthenticated access redirects to /login
    await page.goto("/patient/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fpatient%2Fdashboard/);

    // Register & login synthetic user
    await registerVerifyAndLogin(page, baseURL!, "adult");

    // Empty state on dashboard before profile exists
    await page.goto("/patient/dashboard");
    await expect(
      page.getByRole("heading", { name: /Patient Dashboard/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Create patient profile/i }),
    ).toBeVisible();

    // Create patient profile via /patient/profile
    await page.goto("/patient/profile");
    await page.locator("#patient-full-name").fill("Synthetic Adult User");
    await page.locator("#patient-display-name").fill("Synthetic");
    await page.locator("#patient-dob").fill("1992-05-15");
    await page.locator("#patient-sex").selectOption("FEMALE");
    await page.locator("#patient-blood-group").selectOption("O_POS");
    await page.locator("#patient-phone").fill("+8801711000222");
    await page.locator("#patient-district").fill("Dhaka");
    await page.getByRole("button", { name: /Create patient profile/i }).click();
    await expect(page.getByText(/Patient profile created/i)).toBeVisible();

    // Edit permitted field
    await page.locator("#patient-display-name").fill("Synthetic Updated");
    await page.getByRole("button", { name: /Save profile changes/i }).click();
    await expect(page.getByText(/Patient profile updated/i)).toBeVisible();

    // Health Summary Center CRUD with confirmation dialog
    await page.goto("/patient/health-summary");
    await expect(
      page.getByText(/Patient-Reported · Not Clinician-Verified/i),
    ).toBeVisible();
    await page.locator("#hs-allergies-status").selectOption("PATIENT_REPORTED");
    await page.locator("#hs-allergies-text").fill("Synthetic Peanut Allergy");
    await page
      .locator("#hs-medications-status")
      .selectOption("PATIENT_REPORTED");
    await page.locator("#hs-medications-text").fill("Synthetic Vitamin D");
    await page.getByRole("button", { name: /Save changes/i }).click();
    await expect(
      page.getByRole("dialog"),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Confirm$/i }).click();
    await expect(page.getByText(/Health summary saved/i)).toBeVisible();

    // Emergency Contacts CRUD
    await page.goto("/patient/emergency-contacts");
    await page.getByRole("button", { name: /Add emergency contact/i }).click();
    await page.locator("#ec-name").fill("Synthetic Contact One");
    await page.locator("#ec-relationship").fill("Sibling");
    await page.locator("#ec-phone").fill("+8801711000333");
    await page.getByRole("button", { name: /Save changes/i }).click();
    await expect(page.getByText(/Emergency contact added/i)).toBeVisible();
    await expect(page.getByText("Synthetic Contact One")).toBeVisible();

    // Dashboard now shows real authorized data — capture desktop screenshot
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/patient/dashboard");
    await expect(page.getByText("Synthetic Peanut Allergy")).toBeVisible();
    await expect(page.getByText("Synthetic Contact One")).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "dashboard-desktop-1440.png"),
      fullPage: true,
    });

    // Dark mode toggle
    await page.getByTestId("theme-toggle").click();
    const isDark = await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    );
    expect(isDark).toBe(true);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "dashboard-desktop-dark.png"),
      fullPage: false,
    });
    await page.getByTestId("theme-toggle").click();

    // Adult & Senior Zones
    await page.goto("/adult");
    await expect(
      page.getByRole("heading", { name: /Adult Zone/i }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto("/senior");
    await expect(
      page.getByRole("heading", { name: /Senior Zone/i }),
    ).toBeVisible();
    await expect(page.getByText("Synthetic Vitamin D")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // EN -> BN localization & multi-viewport overflow check (375, 390, 768, 1024, 1440)
    await page.getByTestId("locale-toggle").click();
    await expect(
      page.getByRole("heading", { name: /সিনিয়র জোন/i }),
    ).toBeVisible();

    for (const width of [375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/patient/dashboard");
      await expect(
        page.getByRole("heading", { name: /রোগীর ড্যাশবোর্ড/i }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page);
      if (width === 390) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "dashboard-mobile-390-bn.png"),
          fullPage: true,
        });
      }
    }

    // Verify ZERO sensitive medical data in localStorage
    const localStorageDump = await page.evaluate(() =>
      JSON.stringify(window.localStorage),
    );
    expect(localStorageDump).not.toContain("Peanut");
    expect(localStorageDump).not.toContain("Vitamin D");
    expect(localStorageDump).not.toContain("Synthetic Adult User");

    expect(consoleErrors).toEqual([]);
  });

  test("2. Kids Zone restricted guardian access and stale-subject clearing on dependent switch", async ({
    page,
    baseURL,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    await registerVerifyAndLogin(page, baseURL!, "guardian");

    // Create 2 minors via real API: one will be VERIFIED in medisphere_test, one stays PENDING_REVIEW
    const minor1Res = await page.request.post(`${baseURL}/api/patients/minors`, {
      headers: { origin: baseURL! },
      data: {
        fullName: "Synthetic Verified Child",
        displayName: "Verified Kid",
        dateOfBirth: "2018-04-10",
        biologicalSex: "MALE",
        bloodGroup: "A_POS",
        relationshipType: "FATHER",
        authorityScope: "FULL_PARENTAL",
        verificationEvidenceNote: "Synthetic E2E verified minor",
      },
    });
    expect(minor1Res.status()).toBe(201);
    const minor1 = (await minor1Res.json()) as {
      guardianRelationshipId: string;
    };

    const minor2Res = await page.request.post(`${baseURL}/api/patients/minors`, {
      headers: { origin: baseURL! },
      data: {
        fullName: "Synthetic Pending Child",
        displayName: "Pending Kid",
        dateOfBirth: "2020-07-12",
        biologicalSex: "FEMALE",
        bloodGroup: "B_POS",
        relationshipType: "FATHER",
        authorityScope: "FULL_PARENTAL",
        verificationEvidenceNote: "Synthetic E2E pending minor",
      },
    });
    expect(minor2Res.status()).toBe(201);

    // Mark ONLY minor1 VERIFIED in isolated medisphere_test (with transaction-local SYSTEM RLS context)
    const upd = await queryTestDbAsSystem(
      `UPDATE public.guardian_relationships
       SET verification_status = 'VERIFIED', verified_at = NOW()
       WHERE id = $1::uuid
       RETURNING id`,
      [minor1.guardianRelationshipId],
    );
    expect(upd.rowCount).toBe(1);

    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto("/kids");
    await expect(
      page.getByRole("heading", { name: /Kids Zone/i }),
    ).toBeVisible();

    // Select Verified Kid -> private profile visible
    await page.getByRole("button", { name: /Verified Kid/i }).click();
    await expect(page.getByText("Synthetic Verified Child")).toBeVisible();

    // Switch to Pending dependent (does NOT expose child's private name before verification!) -> immediately clears previous child data and shows restricted state
    await page.getByRole("button", { name: /PENDING_REVIEW/i }).click();
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();
    await expect(page.getByText("Synthetic Verified Child")).toHaveCount(0);
    await expect(page.getByText("Synthetic Pending Child")).toHaveCount(0);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "kids-zone-restricted-1280.png"),
      fullPage: false,
    });

    expect(consoleErrors).toEqual([]);
  });
});
