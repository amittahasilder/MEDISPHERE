import "server-only";
import crypto from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  requirePlatformPermission,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
} from "@/platform/errors";
import {
  organizationLifecycleMutationSchema,
  organizationOnboardingApplicationSchema,
  organizationReviewSchema,
} from "./validation";

function normalizeOrganizationSlug(name: string, requestedSlug?: string): string {
  const base = (requestedSlug ?? name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 88);
  const safeBase = base.length >= 3 ? base : "medisphere-org";
  return requestedSlug
    ? safeBase
    : `${safeBase}-${crypto.randomBytes(3).toString("hex")}`;
}

export async function listMyOrganizationApplications(params: {
  readonly actor: VerifiedAuthActor;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  return prisma.organizationOnboardingRequest.findMany({
    where: { applicantUserId: params.actor.userId },
    include: {
      approvedOrganization: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Submits or updates a healthcare organization onboarding application.
 * Applications strictly start in `PENDING_VERIFICATION` and are NEVER auto-approved.
 */
export async function submitOrganizationApplication(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = organizationOnboardingApplicationSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ??
        "Invalid organization onboarding application.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      let record;
      let action = "SUBMITTED";

      if (data.onboardingRequestId) {
        const existing = await tx.organizationOnboardingRequest.findUnique({
          where: { id: data.onboardingRequestId },
        });
        if (!existing || existing.applicantUserId !== params.actor.userId) {
          throw new NotFoundError(
            "Organization onboarding application was not found.",
          );
        }
        if (
          existing.status !== "PENDING_VERIFICATION" &&
          existing.status !== "INFO_REQUESTED"
        ) {
          throw new ConflictError(
            "Only pending or info-requested onboarding applications can be updated.",
          );
        }
        action = "RESUBMITTED";
        record = await tx.organizationOnboardingRequest.update({
          where: { id: existing.id },
          data: {
            organizationName: data.organizationName,
            legalBusinessName: data.legalBusinessName,
            organizationType: data.organizationType,
            registrationNumber: data.registrationNumber,
            licensingAuthority: data.licensingAuthority,
            businessAddress: data.businessAddress,
            contactEmail: data.contactEmail.toLowerCase(),
            contactPhone: data.contactPhone,
            representativeName: data.representativeName,
            representativeTitle: data.representativeTitle,
            status: "PENDING_VERIFICATION",
          },
        });
      } else {
        record = await tx.organizationOnboardingRequest.create({
          data: {
            applicantUserId: params.actor.userId,
            organizationName: data.organizationName,
            legalBusinessName: data.legalBusinessName,
            organizationType: data.organizationType,
            registrationNumber: data.registrationNumber,
            licensingAuthority: data.licensingAuthority,
            businessAddress: data.businessAddress,
            contactEmail: data.contactEmail.toLowerCase(),
            contactPhone: data.contactPhone,
            representativeName: data.representativeName,
            representativeTitle: data.representativeTitle,
            status: "PENDING_VERIFICATION",
          },
        });
      }

      await tx.organizationVerificationEvent.create({
        data: {
          onboardingRequestId: record.id,
          organizationId: null,
          tenantId: null,
          action,
          previousStatus: null,
          newStatus: "PENDING_VERIFICATION",
          reviewerUserId: params.actor.userId,
          notes: `Submitted for ${data.organizationType} (${data.licensingAuthority})`,
          requestId: params.requestId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_APPLICATION_SUBMITTED",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "organization_onboarding_request",
        targetId: record.id,
        actorScope: "SYSTEM",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          organizationType: data.organizationType,
          action,
        },
      });

      return record;
    },
  );
}

/**
 * Compliance review queue for organization onboarding & lifecycle management.
 */
export async function listOrganizationReviewQueue(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.ORG_ONBOARDING_QUEUE_READ,
    {
      requestId: params.requestId,
      prisma,
    },
  );

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const [applications, organizations, events] = await Promise.all([
        tx.organizationOnboardingRequest.findMany({
          include: {
            applicant: {
              select: {
                id: true,
                name: true,
                email: true,
                emailVerified: true,
                accountStatus: true,
              },
            },
            approvedOrganization: {
              select: {
                id: true,
                slug: true,
                name: true,
                status: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        tx.organization.findMany({
          include: {
            _count: {
              select: {
                branches: true,
                members: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        tx.organizationVerificationEvent.findMany({
          include: {
            reviewer: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
          orderBy: { occurredAt: "desc" },
          take: 100,
        }),
      ]);

      return { applications, organizations, events };
    },
  );
}

/**
 * Compliance review of an organization onboarding request (`REQUEST_INFO` | `APPROVE` | `REJECT`).
 *
 * Security Invariants:
 * - Requires MFA-verified `COMPLIANCE_ADMIN` or `SUPER_ADMIN` (`PLATFORM_ADMIN`) + recent auth.
 * - Strictly prevents self-approval (`applicantUserId === actor.userId`).
 * - Executes in `Serializable` isolation with conditional atomic state claim so concurrent
 *   or duplicate approvals always fail cleanly without creating duplicate workspaces/orgs.
 */
export async function reviewOrganizationApplication(params: {
  readonly actor: VerifiedAuthActor;
  readonly onboardingRequestId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.ORG_ONBOARDING_REVIEW,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = organizationReviewSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid organization review payload.",
    );
  }

  const { action, notes, reason, slug, primaryBranchName } = parsed.data;
  if (action === "REJECT" && (!reason || reason.trim().length < 3)) {
    throw new ValidationError(
      "A clear rejection reason is required when rejecting an organization application.",
    );
  }
  if (action === "REQUEST_INFO" && (!notes || notes.trim().length < 3)) {
    throw new ValidationError(
      "Additional information notes are required when requesting more details.",
    );
  }

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
      const application = await tx.organizationOnboardingRequest.findUnique({
        where: { id: params.onboardingRequestId },
      });
      if (!application) {
        throw new NotFoundError(
          "Organization onboarding application was not found.",
        );
      }

      if (application.applicantUserId === params.actor.userId) {
        throw new AuthorizationError(
          "Compliance reviewers cannot review or approve their own organization onboarding application.",
        );
      }

      if (
        application.status !== "PENDING_VERIFICATION" &&
        application.status !== "INFO_REQUESTED"
      ) {
        throw new ConflictError(
          `Application is already finalized in status "${application.status}".`,
        );
      }

      const now = new Date();

      if (action === "REQUEST_INFO") {
        const claimed = await tx.organizationOnboardingRequest.updateMany({
          where: {
            id: application.id,
            status: { in: ["PENDING_VERIFICATION", "INFO_REQUESTED"] },
            approvedOrganizationId: null,
          },
          data: {
            status: "INFO_REQUESTED",
            additionalInfoNotes: notes ?? null,
            reviewerNotes: notes ?? null,
            reviewedByUserId: params.actor.userId,
            reviewedAt: now,
          },
        });
        if (claimed.count !== 1) {
          throw new ConflictError(
            "Organization application state changed concurrently.",
          );
        }

        await tx.organizationVerificationEvent.create({
          data: {
            onboardingRequestId: application.id,
            action: "INFO_REQUESTED",
            previousStatus: application.status,
            newStatus: "INFO_REQUESTED",
            reviewerUserId: params.actor.userId,
            notes: notes ?? null,
            requestId: params.requestId,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_APPLICATION_INFO_REQUESTED",
          category: "ADMINISTRATION",
          severity: "INFO",
          userId: params.actor.userId,
          tenantId: null,
          targetType: "organization_onboarding_request",
          targetId: application.id,
          actorScope: "PLATFORM_ADMIN",
          requestId: params.requestId,
          ...(params.clientIp !== undefined
            ? { clientIp: params.clientIp }
            : {}),
          ...(params.userAgent !== undefined
            ? { userAgent: params.userAgent }
            : {}),
          metadata: {
            applicantUserId: application.applicantUserId,
          },
        });

        return { status: "INFO_REQUESTED" as const, requestId: application.id };
      }

      if (action === "REJECT") {
        const claimed = await tx.organizationOnboardingRequest.updateMany({
          where: {
            id: application.id,
            status: { in: ["PENDING_VERIFICATION", "INFO_REQUESTED"] },
            approvedOrganizationId: null,
          },
          data: {
            status: "REJECTED",
            rejectionReason: reason ?? null,
            reviewerNotes: notes ?? null,
            reviewedByUserId: params.actor.userId,
            reviewedAt: now,
          },
        });
        if (claimed.count !== 1) {
          throw new ConflictError(
            "Organization application state changed concurrently.",
          );
        }

        await tx.organizationVerificationEvent.create({
          data: {
            onboardingRequestId: application.id,
            action: "REJECTED",
            previousStatus: application.status,
            newStatus: "REJECTED",
            reviewerUserId: params.actor.userId,
            reason: reason ?? null,
            notes: notes ?? null,
            requestId: params.requestId,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_REJECTED",
          category: "ADMINISTRATION",
          severity: "INFO",
          userId: params.actor.userId,
          tenantId: null,
          targetType: "organization_onboarding_request",
          targetId: application.id,
          actorScope: "PLATFORM_ADMIN",
          requestId: params.requestId,
          ...(params.clientIp !== undefined
            ? { clientIp: params.clientIp }
            : {}),
          ...(params.userAgent !== undefined
            ? { userAgent: params.userAgent }
            : {}),
          metadata: {
            applicantUserId: application.applicantUserId,
          },
        });

        return { status: "REJECTED" as const, requestId: application.id };
      }

      // APPROVE path — Atomic 6-step provisioning:
      // 1. Conditional claim prevents duplicate/concurrent approval
      const claimed = await tx.organizationOnboardingRequest.updateMany({
        where: {
          id: application.id,
          status: { in: ["PENDING_VERIFICATION", "INFO_REQUESTED"] },
          approvedOrganizationId: null,
        },
        data: {
          status: "APPROVED",
          reviewerNotes: notes ?? null,
          reviewedByUserId: params.actor.userId,
          reviewedAt: now,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictError(
          "Organization application was already approved or finalized concurrently.",
        );
      }

      const applicant = await tx.user.findUnique({
        where: { id: application.applicantUserId },
        select: { id: true, accountStatus: true, emailVerified: true },
      });
      if (
        !applicant ||
        applicant.accountStatus !== "ACTIVE" ||
        !applicant.emailVerified
      ) {
        throw new ConflictError(
          "Applicant user account must remain ACTIVE with verified email before approval.",
        );
      }

      const resolvedSlug = normalizeOrganizationSlug(
        application.organizationName,
        slug,
      );
      const slugTaken = await tx.organization.findUnique({
        where: { slug: resolvedSlug },
        select: { id: true },
      });
      if (slugTaken) {
        throw new ConflictError(
          `Organization slug "${resolvedSlug}" is already in use.`,
        );
      }

      // 2. Create TenantWorkspace
      const workspace = await tx.tenantWorkspace.create({
        data: {
          slug: resolvedSlug,
          displayName: application.organizationName,
          status: "ACTIVE",
        },
      });

      // 3. Create Organization anchored 1:1 to TenantWorkspace
      const organization = await tx.organization.create({
        data: {
          tenantWorkspaceId: workspace.id,
          slug: resolvedSlug,
          name: application.organizationName,
          legalBusinessName: application.legalBusinessName,
          type: application.organizationType,
          status: "ACTIVE",
          registrationNumber: application.registrationNumber,
          licensingAuthority: application.licensingAuthority,
          contactEmail: application.contactEmail,
          contactPhone: application.contactPhone,
          address: application.businessAddress,
          approvedByUserId: params.actor.userId,
          approvedAt: now,
        },
      });

      // Link approvedOrganizationId back to request
      await tx.organizationOnboardingRequest.update({
        where: { id: application.id },
        data: { approvedOrganizationId: organization.id },
      });

      // Create Primary Branch
      const primaryBranch = await tx.organizationBranch.create({
        data: {
          organizationId: organization.id,
          tenantId: workspace.id,
          code: "MAIN",
          name: primaryBranchName ?? `${application.organizationName} Main`,
          address: application.businessAddress,
          phone: application.contactPhone,
          isPrimary: true,
          isActive: true,
        },
      });

      // 4. Assign initial authorized ORG_OWNER
      const ownerMember = await tx.organizationMember.create({
        data: {
          organizationId: organization.id,
          tenantId: workspace.id,
          userId: application.applicantUserId,
          role: "ORG_OWNER",
          status: "ACTIVE",
          assignedBranchId: null,
          invitedByUserId: params.actor.userId,
        },
      });

      await tx.organizationMemberRole.create({
        data: {
          organizationMemberId: ownerMember.id,
          tenantId: workspace.id,
          role: "ORG_OWNER",
          assignedByUserId: params.actor.userId,
        },
      });

      // 5. Record OrganizationVerificationEvent
      await tx.organizationVerificationEvent.create({
        data: {
          onboardingRequestId: application.id,
          organizationId: organization.id,
          tenantId: workspace.id,
          action: "APPROVED",
          previousStatus: application.status,
          newStatus: "ACTIVE",
          reviewerUserId: params.actor.userId,
          notes: notes ?? null,
          requestId: params.requestId,
        },
      });

      // 6. Write immutable audit + security events
      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_APPROVED",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: workspace.id,
        targetType: "organization",
        targetId: organization.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          onboardingRequestId: application.id,
          ownerUserId: application.applicantUserId,
          organizationType: organization.type,
        },
      });

      return {
        status: "APPROVED" as const,
        organization,
        tenantWorkspaceId: workspace.id,
        primaryBranch,
        ownerMember,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError(
        "Organization application was modified concurrently by another review.",
      );
    }
    throw error;
  }
}

/**
 * Authorized organization suspension or reactivation by MFA-verified compliance admin.
 * Immediately invalidates active session selections on suspension and logs immutable events.
 */
export async function updateOrganizationLifecycleStatus(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.ORG_LIFECYCLE_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = organizationLifecycleMutationSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ??
        "Valid organization lifecycle action and reason are required.",
    );
  }

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: params.organizationId },
      });
      if (!org) {
        throw new NotFoundError("Organization was not found.");
      }

      if (org.status === "ARCHIVED") {
        throw new ConflictError("Archived organizations cannot change status.");
      }

      const now = new Date();
      const targetStatus =
        parsed.data.action === "SUSPEND" ? "SUSPENDED" : "ACTIVE";

      if (org.status === targetStatus) {
        throw new ConflictError(
          `Organization is already in "${targetStatus}" state.`,
        );
      }

      await tx.tenantWorkspace.update({
        where: { id: org.tenantWorkspaceId },
        data: { status: targetStatus },
      });

      const updatedOrg = await tx.organization.update({
        where: { id: org.id },
        data: {
          status: targetStatus,
          ...(targetStatus === "SUSPENDED"
            ? { suspendedAt: now, suspendedReason: parsed.data.reason }
            : { suspendedAt: null, suspendedReason: null }),
        },
      });

      if (targetStatus === "SUSPENDED") {
        await tx.session.updateMany({
          where: { activeOrganizationId: org.id },
          data: { activeOrganizationId: null, activeBranchId: null },
        });
      }

      await tx.organizationVerificationEvent.create({
        data: {
          organizationId: org.id,
          tenantId: org.tenantWorkspaceId,
          action: parsed.data.action === "SUSPEND" ? "SUSPENDED" : "REACTIVATED",
          previousStatus: org.status,
          newStatus: targetStatus,
          reviewerUserId: params.actor.userId,
          reason: parsed.data.reason,
          requestId: params.requestId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType:
          parsed.data.action === "SUSPEND"
            ? "ORG_SUSPENDED"
            : "ORG_REACTIVATED",
        category: "ADMINISTRATION",
        severity: parsed.data.action === "SUSPEND" ? "WARNING" : "INFO",
        userId: params.actor.userId,
        tenantId: org.tenantWorkspaceId,
        targetType: "organization",
        targetId: org.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          previousStatus: org.status,
          newStatus: targetStatus,
          reason: parsed.data.reason,
        },
      });

      return updatedOrg;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError(
        "Organization status changed concurrently; please refresh and retry.",
      );
    }
    throw error;
  }
}
