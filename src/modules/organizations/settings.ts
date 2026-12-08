import "server-only";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import {
  ORGANIZATION_PERMISSIONS,
  defaultEntitlementEvaluator,
} from "@/platform/authz";
import {
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import { upsertOrganizationSettingSchema } from "./validation";

export async function getOrganizationSettingsOverview(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_READ,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const [organization, settings, memberCount, branchCount] =
        await Promise.all([
          tx.organization.findUniqueOrThrow({
            where: { id: orgContext.organizationId },
          }),
          tx.organizationSetting.findMany({
            where: { organizationId: orgContext.organizationId },
            orderBy: { settingKey: "asc" },
          }),
          tx.organizationMember.count({
            where: {
              organizationId: orgContext.organizationId,
              status: "ACTIVE",
            },
          }),
          tx.organizationBranch.count({
            where: {
              organizationId: orgContext.organizationId,
              isActive: true,
            },
          }),
        ]);

      const entitlements =
        await defaultEntitlementEvaluator.getOrganizationEntitlements(
          orgContext.organizationId,
        );

      return {
        organization,
        role: orgContext.role,
        settings,
        counts: {
          activeMembers: memberCount,
          activeBranches: branchCount,
        },
        entitlements,
      };
    },
  );
}

export async function upsertOrganizationSetting(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = upsertOrganizationSettingSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid organization setting.",
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_SETTINGS_WRITE,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const setting = await tx.organizationSetting.upsert({
        where: {
          organizationId_settingKey: {
            organizationId: orgContext.organizationId,
            settingKey: parsed.data.settingKey,
          },
        },
        update: {
          settingValue: parsed.data.settingValue as Prisma.InputJsonValue,
          updatedByUserId: params.actor.userId,
        },
        create: {
          organizationId: orgContext.organizationId,
          tenantId: orgContext.tenantId,
          settingKey: parsed.data.settingKey,
          settingValue: parsed.data.settingValue as Prisma.InputJsonValue,
          updatedByUserId: params.actor.userId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_setting",
        targetId: setting.id,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          settingKey: setting.settingKey,
        },
      });

      return setting;
    },
  );
}
