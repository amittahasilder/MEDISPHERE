#!/usr/bin/env node
/**
 * MediSphere Deterministic Idempotent Subscription Catalog Seeder (STEP 06A)
 *
 * Development-only script seeding all nine plans (`PATIENT`, `DOCTOR`, `ENTERPRISE`),
 * initial immutable `v1` BDT minor-unit prices, and commercial feature entitlements.
 * Runs cleanly under the least-privilege `medisphere_dev_app` role inside a
 * `SYSTEM`-scoped RLS transaction (never requires migration credentials).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const { Client } = pg;

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const SYSTEM_ACTOR_ID = "00000000-0000-4000-8000-000000000001";

const CATALOG_PLANS = [
  {
    code: "PATIENT_FREE",
    category: "PATIENT",
    tierCode: "FREE",
    displayName: "Patient Free",
    description:
      "Core individual adult patient identity, security controls, and lawful personal health record access.",
    allowedOwnerType: "USER",
    trialEligible: false,
    defaultTrialDays: 0,
    sortOrder: 1,
    monthly: { mode: "FREE", minor: "0" },
    annual: { mode: "FREE", minor: "0" },
    features: [
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "0" },
      { key: "PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: false, intLimit: null },
    ],
  },
  {
    code: "PATIENT_PLUS",
    category: "PATIENT",
    tierCode: "PLUS",
    displayName: "Patient Plus",
    description:
      "Enhanced appointment reminders, priority patient support, and expanded personal document storage.",
    allowedOwnerType: "USER",
    trialEligible: true,
    defaultTrialDays: 14,
    sortOrder: 2,
    monthly: { mode: "FIXED", minor: "29900" },
    annual: { mode: "FIXED", minor: "299000" },
    features: [
      { key: "PATIENT_ENHANCED_REMINDERS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PATIENT_PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "25" },
    ],
  },
  {
    code: "PATIENT_PREMIUM_FAMILY",
    category: "PATIENT",
    tierCode: "PREMIUM_FAMILY",
    displayName: "Patient Premium Family",
    description:
      "Adult/guardian-managed family workspace (Kids, Adult & Senior experiences) with shared family wellness tools.",
    allowedOwnerType: "USER",
    trialEligible: true,
    defaultTrialDays: 14,
    sortOrder: 3,
    monthly: { mode: "FIXED", minor: "59900" },
    annual: { mode: "FIXED", minor: "599000" },
    features: [
      { key: "PATIENT_FAMILY_WORKSPACE", type: "INTEGER", boolVal: null, intLimit: "6" },
      { key: "PATIENT_FAMILY_WELLNESS_TOOLS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PATIENT_ENHANCED_REMINDERS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PATIENT_PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "100" },
    ],
  },
  {
    code: "DOCTOR_FREE",
    category: "DOCTOR",
    tierCode: "FREE",
    displayName: "Doctor Free",
    description:
      "Standard clinician account tier for submitting BMDC credential verification without commercial practice tools.",
    allowedOwnerType: "USER",
    trialEligible: false,
    defaultTrialDays: 0,
    sortOrder: 1,
    monthly: { mode: "FREE", minor: "0" },
    annual: { mode: "FREE", minor: "0" },
    features: [
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "0" },
      { key: "ORG_BRANCH_LIMIT", type: "INTEGER", boolVal: null, intLimit: "1" },
    ],
  },
  {
    code: "DOCTOR_PRO",
    category: "DOCTOR",
    tierCode: "PRO",
    displayName: "Doctor Pro",
    description:
      "Commercial practice productivity, multi-chamber scheduling tools, and practice analytics for independent doctors.",
    allowedOwnerType: "USER",
    trialEligible: true,
    defaultTrialDays: 14,
    sortOrder: 2,
    monthly: { mode: "FIXED", minor: "99900" },
    annual: { mode: "FIXED", minor: "999000" },
    features: [
      { key: "DOCTOR_PRACTICE_ANALYTICS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "DOCTOR_MULTI_CHAMBER_SCHEDULING", type: "INTEGER", boolVal: null, intLimit: "3" },
      { key: "ORG_ADVANCED_ANALYTICS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "150" },
    ],
  },
  {
    code: "DOCTOR_ELITE",
    category: "DOCTOR",
    tierCode: "ELITE",
    displayName: "Doctor Elite",
    description:
      "Expanded multi-chamber tools, premium practice reporting, priority directory placement, and priority support.",
    allowedOwnerType: "USER",
    trialEligible: true,
    defaultTrialDays: 14,
    sortOrder: 3,
    monthly: { mode: "FIXED", minor: "199900" },
    annual: { mode: "FIXED", minor: "1999000" },
    features: [
      { key: "DOCTOR_PRACTICE_ANALYTICS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "DOCTOR_MULTI_CHAMBER_SCHEDULING", type: "INTEGER", boolVal: null, intLimit: "10" },
      { key: "DOCTOR_PRIORITY_DIRECTORY_TOOLS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_ADVANCED_ANALYTICS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_PREMIUM_REPORTING", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "500" },
    ],
  },
  {
    code: "ENTERPRISE_STARTER",
    category: "ENTERPRISE",
    tierCode: "STARTER",
    displayName: "Enterprise Starter",
    description:
      "Multi-tenant clinic starter workspace with role-based staff teams and dual-branch capacity.",
    allowedOwnerType: "ORGANIZATION",
    trialEligible: true,
    defaultTrialDays: 14,
    sortOrder: 1,
    monthly: { mode: "FIXED", minor: "299900" },
    annual: { mode: "FIXED", minor: "2999000" },
    features: [
      { key: "ORG_ROLE_BASED_TEAM_WORKSPACES", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_STAFF_SEAT_LIMIT", type: "INTEGER", boolVal: null, intLimit: "15" },
      { key: "ORG_BRANCH_LIMIT", type: "INTEGER", boolVal: null, intLimit: "2" },
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "500" },
    ],
  },
  {
    code: "ENTERPRISE_BUSINESS",
    category: "ENTERPRISE",
    tierCode: "BUSINESS",
    displayName: "Enterprise Business",
    description:
      "Multi-branch hospitals and diagnostic centers with advanced analytics, custom branding, and audit exports.",
    allowedOwnerType: "ORGANIZATION",
    trialEligible: true,
    defaultTrialDays: 14,
    sortOrder: 2,
    monthly: { mode: "FIXED", minor: "799900" },
    annual: { mode: "FIXED", minor: "7999000" },
    features: [
      { key: "ORG_ROLE_BASED_TEAM_WORKSPACES", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_MULTI_BRANCH_MANAGEMENT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_STAFF_SEAT_LIMIT", type: "INTEGER", boolVal: null, intLimit: "75" },
      { key: "ORG_BRANCH_LIMIT", type: "INTEGER", boolVal: null, intLimit: "10" },
      { key: "ORG_ADVANCED_ANALYTICS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_PREMIUM_REPORTING", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_CUSTOM_BRANDING", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_INTEGRATION_QUOTA", type: "INTEGER", boolVal: null, intLimit: "5000" },
      { key: "ORG_ENTERPRISE_AUDIT_EXPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "AI_USAGE_QUOTA", type: "INTEGER", boolVal: null, intLimit: "2500" },
    ],
  },
  {
    code: "ENTERPRISE_ENTERPRISE",
    category: "ENTERPRISE",
    tierCode: "ENTERPRISE",
    displayName: "Enterprise Custom",
    description:
      "Tailored hospital group & institutional agreement via custom quotation (never treated as zero-cost).",
    allowedOwnerType: "ORGANIZATION",
    trialEligible: false,
    defaultTrialDays: 0,
    sortOrder: 3,
    monthly: { mode: "CUSTOM_QUOTE", minor: null },
    annual: { mode: "CUSTOM_QUOTE", minor: null },
    features: [
      { key: "ORG_ROLE_BASED_TEAM_WORKSPACES", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_MULTI_BRANCH_MANAGEMENT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_STAFF_SEAT_LIMIT", type: "UNLIMITED", boolVal: null, intLimit: null },
      { key: "ORG_BRANCH_LIMIT", type: "UNLIMITED", boolVal: null, intLimit: null },
      { key: "ORG_ADVANCED_ANALYTICS", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_PREMIUM_REPORTING", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_CUSTOM_BRANDING", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_INTEGRATION_QUOTA", type: "UNLIMITED", boolVal: null, intLimit: null },
      { key: "ORG_ENTERPRISE_AUDIT_EXPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "ORG_DEDICATED_INTEGRATION_QUOTA", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "PRIORITY_SUPPORT", type: "BOOLEAN", boolVal: true, intLimit: null },
      { key: "AI_USAGE_QUOTA", type: "UNLIMITED", boolVal: null, intLimit: null },
    ],
  },
];

async function main() {
  const envPath = path.join(ROOT_DIR, ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error("Missing .env.local runtime configuration.");
  }

  const parsedEnv = dotenv.parse(fs.readFileSync(envPath, "utf8"));
  if (
    parsedEnv.NODE_ENV === "production" ||
    parsedEnv.APP_ENV === "production"
  ) {
    throw new Error(
      "Development catalog seed script cannot run in production environments.",
    );
  }

  const databaseUrl = parsedEnv.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("Missing DATABASE_URL in .env.local.");
  }

  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5_000,
  });

  await client.connect();
  const requestId = `seed-catalog-${crypto.randomUUID()}`;
  let createdPrices = 0;

  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT
         set_config('app.actor_user_id', $1, true),
         set_config('app.organization_id', '', true),
         set_config('app.actor_scope', 'SYSTEM', true),
         set_config('app.actor_email', '', true),
         set_config('app.request_id', $2, true)`,
      [SYSTEM_ACTOR_ID, requestId],
    );

    for (const plan of CATALOG_PLANS) {
      const planRes = await client.query(
        `INSERT INTO public.subscription_plans
           (code, category, tier_code, display_name, description, allowed_owner_type, trial_eligible, default_trial_days, sort_order, is_active, updated_at)
         VALUES
           ($1, $2::"SubscriptionCategory", $3::"PlanTierCode", $4, $5, $6::"SubscriptionOwnerType", $7, $8, $9, true, NOW())
         ON CONFLICT (code) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           description = EXCLUDED.description,
           allowed_owner_type = EXCLUDED.allowed_owner_type,
           trial_eligible = EXCLUDED.trial_eligible,
           default_trial_days = EXCLUDED.default_trial_days,
           sort_order = EXCLUDED.sort_order,
           is_active = true,
           updated_at = NOW()
         RETURNING id`,
        [
          plan.code,
          plan.category,
          plan.tierCode,
          plan.displayName,
          plan.description,
          plan.allowedOwnerType,
          plan.trialEligible,
          plan.defaultTrialDays,
          plan.sortOrder,
        ],
      );
      const planId = planRes.rows[0].id;

      for (const [interval, spec] of [
        ["MONTHLY", plan.monthly],
        ["ANNUAL", plan.annual],
      ]) {
        const insPrice = await client.query(
          `INSERT INTO public.plan_prices
             (plan_id, billing_interval, pricing_mode, currency, unit_amount_minor, version, is_dev_placeholder, is_active)
           SELECT
             $1::uuid, $2::"BillingInterval", $3::"PricingMode", 'BDT', $4::bigint, 1, true, true
           WHERE NOT EXISTS (
             SELECT 1 FROM public.plan_prices
             WHERE plan_id = $1::uuid AND billing_interval = $2::"BillingInterval" AND currency = 'BDT' AND (is_active = true OR version = 1)
           )`,
          [planId, interval, spec.mode, spec.minor],
        );
        createdPrices += insPrice.rowCount ?? 0;
      }

      for (const feat of plan.features) {
        await client.query(
          `INSERT INTO public.plan_entitlements
             (plan_id, feature_key, value_type, bool_value, int_limit, is_public_visible, updated_at)
           VALUES
             ($1::uuid, $2, $3::"EntitlementValueType", $4, $5::bigint, true, NOW())
           ON CONFLICT (plan_id, feature_key) DO UPDATE SET
             value_type = EXCLUDED.value_type,
             bool_value = EXCLUDED.bool_value,
             int_limit = EXCLUDED.int_limit,
             is_public_visible = true,
             updated_at = NOW()`,
          [planId, feat.key, feat.type, feat.boolVal, feat.intLimit],
        );
      }
    }

    await client.query(
      `INSERT INTO public.audit_events
         (category, action, actor_user_id, actor_scope, tenant_id, target_type, target_id, request_id, metadata)
       VALUES
         ('SUBSCRIPTION', 'CATALOG_SEEDED', $1::uuid, 'SYSTEM', NULL, 'subscription_catalog', 'all_nine_plans', $2, $3::jsonb)`,
      [
        SYSTEM_ACTOR_ID,
        requestId,
        JSON.stringify({ plansSeeded: CATALOG_PLANS.length, createdPrices }),
      ],
    );

    await client.query("COMMIT");
    console.log(
      JSON.stringify({
        status: "seeded",
        plansSeeded: CATALOG_PLANS.length,
        initialPricesCreated: createdPrices,
      }),
    );
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("[CATALOG SEED FAILED]", err.message);
  process.exitCode = 1;
});
