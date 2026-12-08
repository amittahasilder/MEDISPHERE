import type {
  ActorScope,
  OrganizationId,
  OrganizationRole,
  PlatformRole,
  UserId,
} from "@/types/common";

export * from "./permissions";
export * from "./rebac";
export * from "./entitlement-hooks";

/**
 * RBAC + ReBAC authorization contracts.
 *
 * Security Invariants:
 * - Subscription tiers NEVER confer platform roles, organization roles,
 *   professional doctor verification, or clinical record access privileges.
 * - Clinical record access requires either lawful self/guardian ownership
 *   or an active, audited care/consent relationship.
 */
export interface AuthenticatedActor {
  readonly userId: UserId;
  readonly scope: ActorScope;
  readonly platformRoles: readonly PlatformRole[];
  readonly activeOrganizationId: OrganizationId | null;
  readonly activeOrganizationRole: OrganizationRole | null;
  readonly isVerifiedDoctor: boolean;
}

export type AuthorizationDecision =
  | { readonly allowed: true; readonly reason: string }
  | { readonly allowed: false; readonly reason: string };

export interface PolicyGuard<TResource = unknown> {
  readonly policyName: string;
  evaluate(
    actor: AuthenticatedActor | null,
    resource: TResource,
  ): AuthorizationDecision;
}
