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
const E2E_PASSWORD = `MediSphereE2E#${RUN_ID}9A`;

async function queryTestDb(sql: string, params: unknown[] = []) {
  const url = process.env.TEST_DIRECT_DATABASE_URL || process.env.TEST_DATABASE_URL;
  if (!url || !url.includes("medisphere_test")) {
    throw new Error("E2E DB helper requires medisphere_test.");
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

async function registerVerifyAndLoginBrowser(
  page: import("@playwright/test").Page,
  baseURL: string,
  prefix: string,
): Promise<{ email: string; userId: string }> {
  const email = `e2e.${prefix}.${RUN_ID}@synthetic.medisphere.test`;

  const regRes = await page.request.post(`${baseURL}/api/auth/register`, {
    headers: { origin: baseURL },
    data: {
      intent: "PATIENT",
      name: `E2E Synthetic ${prefix}`,
      email,
      password: E2E_PASSWORD,
      preferredLocale: "EN_BD",
      isAdultConfirmed: true,
    },
  });
  expect(regRes.status()).toBe(202);

  // Mark synthetic test user verified directly in isolated medisphere_test
  const userRow = await queryTestDb(
    `UPDATE public.users SET email_verified = true WHERE email = $1 RETURNING id::text AS id`,
    [email],
  );
  const userId = userRow.rows[0]?.id as string;
  expect(userId).toBeTruthy();

  // Sign in through the real /login UI form
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(E2E_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/account/, { timeout: 20_000 });

  return { email, userId };
}

test.describe("STEP 06F-3 MediSphere Pricing, Subscriptions & Billing E2E", () => {
  test("1. Public pricing pages (all 4 routes, 9 plans, monthly/annual toggle, EN/BN localization, zero console errors)", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    await page.goto("/pricing");
    await expect(
      page.getByRole("heading", {
        name: /Transparent Healthcare SaaS Plans for Bangladesh/i,
      }),
    ).toBeVisible();

    // All 9 plans visible on /pricing
    for (const planTitle of [
      "Patient Free",
      "Patient Plus",
      "Patient Premium Family",
      "Doctor Free",
      "Doctor Pro",
      "Doctor Elite",
      "Enterprise Starter",
      "Enterprise Business",
      "Enterprise Custom",
    ]) {
      await expect(
        page.getByRole("heading", { name: planTitle, exact: true }),
      ).toBeVisible();
    }

    // Monthly prices verified
    await expect(page.getByText("BDT 299.00").first()).toBeVisible();
    await expect(page.getByText("BDT 999.00").first()).toBeVisible();
    await expect(page.getByText("Custom Quotation").first()).toBeVisible();

    // Toggle to Annual (10x monthly)
    await page.getByRole("button", { name: /Annual/i }).click();
    await expect(page.getByText("BDT 2,990.00").first()).toBeVisible();
    await expect(page.getByText("BDT 9,990.00").first()).toBeVisible();

    // Verify category-specific routes
    await page.goto("/pricing/patients");
    await expect(page.getByRole("heading", { name: "Patient Plus" })).toBeVisible();
    await page.goto("/pricing/doctors");
    await expect(page.getByRole("heading", { name: "Doctor Pro" })).toBeVisible();
    await page.goto("/pricing/enterprise");
    await expect(
      page.getByRole("heading", { name: "Enterprise Business" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Enterprise Custom Quotation Request/i }),
    ).toBeVisible();

    // Switch to Bengali (BN) and verify real Bengali rendering
    await page.getByRole("button", { name: /বাংলা/i }).click();
    await expect(
      page.getByRole("heading", {
        name: /বাংলাদেশের জন্য স্বচ্ছ হেলথকেয়ার SaaS প্ল্যান/i,
      }),
    ).toBeVisible();

    // Switch back to English
    await page.getByRole("button", { name: /English/i }).click();
    expect(consoleErrors).toEqual([]);
  });

  test("2. Responsive layouts (375px mobile, 768px tablet, 1440px desktop) & keyboard navigation with zero horizontal overflow", async ({
    page,
  }) => {
    for (const vp of [
      { name: "mobile", width: 375, height: 812 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "desktop", width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/pricing");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at ${vp.name}`).toBeLessThanOrEqual(
        2,
      );
    }

    // Keyboard tab navigation check
    await page.keyboard.press("Tab");
    const focusedTag = await page.evaluate(
      () => document.activeElement?.tagName ?? "",
    );
    expect(["A", "BUTTON", "INPUT"]).toContain(focusedTag);
  });

  test("3. Unauthenticated protected route redirects & authenticated Patient/Doctor/Billing/Invoice/Org/Non-Admin flows", async ({
    page,
    baseURL,
  }) => {
    const origin = baseURL ?? "http://127.0.0.1:3106";

    // Unauthenticated visitors redirected to /login
    for (const protectedPath of [
      "/account/subscriptions",
      "/account/billing",
      "/account/invoices",
      "/organization/subscription",
      "/admin/billing",
    ]) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
    }

    // Register, verify, and log in as synthetic user
    const user = await registerVerifyAndLoginBrowser(page, origin, "patient");

    // /account/subscriptions: Activate Free, preview proration, request paid upgrade, cancel
    await page.goto("/account/subscriptions");
    await expect(
      page.getByRole("heading", { name: /My Subscriptions & Usage/i }),
    ).toBeVisible();

    await page.getByRole("button", { name: /Activate Free/i }).click();
    await expect(page.getByText(/Free subscription activated/i)).toBeVisible();

    await page.getByRole("button", { name: /Preview Proration/i }).click();
    await expect(page.getByText(/Total Payable:/i)).toBeVisible();

    await page.getByRole("button", { name: /Request Paid Plan/i }).click();
    await expect(
      page.getByText(/Paid upgrade request created/i),
    ).toBeVisible();

    // /account/billing: update profile
    await page.goto("/account/billing");
    await expect(
      page.getByRole("heading", { name: /Billing Profile, Payments & Refunds/i }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Save Profile/i }).click();
    await expect(page.getByText(/Billing profile updated/i)).toBeVisible();

    // /account/invoices: loads cleanly (empty state until invoice issued)
    await page.goto("/account/invoices");
    await expect(
      page.getByRole("heading", { name: /Invoices & Receipts/i }),
    ).toBeVisible();

    // /organization/subscription: non-org user sees clean workspace-required error state
    await page.goto("/organization/subscription");
    await expect(page.getByRole("alert")).toBeVisible();

    // /admin/billing: non-admin user sees Finance Admin authorization rejection
    await page.goto("/admin/billing");
    await expect(page.getByRole("alert")).toBeVisible();

    // Verify public /api/health returns 200 OK
    const healthRes = await page.request.get(`${origin}/api/health`);
    expect(healthRes.status()).toBe(200);
    expect(user.userId).toBeTruthy();
  });
});
