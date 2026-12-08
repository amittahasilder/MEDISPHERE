import { z } from "zod";
import {
  ACTIVE_OPERATIONAL_ORGANIZATION_ROLES,
  RESERVED_INACTIVE_ORGANIZATION_ROLES,
} from "@/platform/authz";

export const REQUESTED_ORG_TYPES = [
  "CLINIC",
  "HOSPITAL",
  "DIAGNOSTIC_CENTER",
  "MEDICAL_PRACTICE",
  "HEALTHCARE_ORGANIZATION",
  "CORPORATE_HEALTH",
  "PHARMACY",
] as const;

export const organizationOnboardingApplicationSchema = z.object({
  onboardingRequestId: z.string().uuid().optional(),
  organizationName: z.string().trim().min(2).max(200),
  legalBusinessName: z.string().trim().min(2).max(240),
  organizationType: z.enum(REQUESTED_ORG_TYPES),
  registrationNumber: z.string().trim().min(2).max(100),
  licensingAuthority: z.string().trim().min(2).max(120),
  businessAddress: z.string().trim().min(5).max(320),
  contactEmail: z.string().trim().email().max(320),
  contactPhone: z.string().trim().min(6).max(32),
  representativeName: z.string().trim().min(2).max(160),
  representativeTitle: z.string().trim().min(2).max(120),
});

export const organizationReviewSchema = z.object({
  action: z.enum(["REQUEST_INFO", "APPROVE", "REJECT"]),
  notes: z.string().trim().max(1000).optional(),
  reason: z.string().trim().max(500).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase letters, numbers, and hyphens")
    .min(3)
    .max(100)
    .optional(),
  primaryBranchName: z.string().trim().min(2).max(160).optional(),
});

export const organizationLifecycleMutationSchema = z.object({
  action: z.enum(["SUSPEND", "REACTIVATE"]),
  reason: z.string().trim().min(3).max(500),
});

export const workspaceSwitchSchema = z.object({
  organizationId: z.string().uuid().nullable(),
  branchId: z.string().uuid().nullable().optional(),
});

export const createBranchSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,48}$/, "Branch code must be 2-48 uppercase alphanumeric characters")
    .min(2)
    .max(48),
  name: z.string().trim().min(2).max(200),
  address: z.string().trim().max(320).optional(),
  phone: z.string().trim().max(32).optional(),
});

export const updateBranchSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  address: z.string().trim().max(320).nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const upsertOrganizationSettingSchema = z.object({
  settingKey: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{2,120}$/, "Invalid setting key format"),
  settingValue: z.record(z.string(), z.unknown()),
});

export const ALL_ORGANIZATION_ROLES_ENUM = z.enum([
  ...ACTIVE_OPERATIONAL_ORGANIZATION_ROLES,
  ...RESERVED_INACTIVE_ORGANIZATION_ROLES,
]);

export const createInvitationSchema = z.object({
  email: z.string().trim().email().max(320),
  role: ALL_ORGANIZATION_ROLES_ENUM,
  assignedBranchId: z.string().uuid().nullable().optional(),
});

export const invitationTokenSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const updateMemberSchema = z.object({
  role: ALL_ORGANIZATION_ROLES_ENUM.optional(),
  status: z.enum(["ACTIVE", "SUSPENDED", "REMOVED"]).optional(),
  assignedBranchId: z.string().uuid().nullable().optional(),
});

export const transferOwnershipSchema = z.object({
  targetMemberId: z.string().uuid(),
});
