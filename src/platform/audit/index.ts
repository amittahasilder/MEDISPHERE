import type { ActorScope, IsoTimestamp, OrganizationId, UserId } from "@/types/common";

export type AuditCategory =
  | "AUTHENTICATION"
  | "AUTHORIZATION"
  | "CLINICAL_ACCESS"
  | "DOCTOR_VERIFICATION"
  | "SUBSCRIPTION"
  | "BILLING_LEDGER"
  | "ADMINISTRATION"
  | "SAFETY_GATE";

export interface AuditEventContract {
  readonly category: AuditCategory;
  readonly action: string;
  readonly actorUserId: UserId | null;
  readonly actorScope: ActorScope;
  readonly organizationId: OrganizationId | null;
  readonly targetType: string;
  readonly targetId: string;
  readonly requestId: string;
  readonly occurredAt: IsoTimestamp;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export interface AuditWriter {
  record(event: AuditEventContract): Promise<void>;
}
