/**
 * Shared foundational domain types across MediSphere modules.
 * Branded identifiers prevent accidental ID swaps across aggregates.
 */

declare const brandSymbol: unique symbol;

export type Brand<T, TBrand extends string> = T & {
  readonly [brandSymbol]: TBrand;
};

export type UserId = Brand<string, "UserId">;
export type PatientProfileId = Brand<string, "PatientProfileId">;
export type DoctorProfileId = Brand<string, "DoctorProfileId">;
export type OrganizationId = Brand<string, "OrganizationId">;
export type FamilyGroupId = Brand<string, "FamilyGroupId">;
export type SubscriptionId = Brand<string, "SubscriptionId">;
export type InvoiceId = Brand<string, "InvoiceId">;
export type AppointmentId = Brand<string, "AppointmentId">;
export type ConsultationId = Brand<string, "ConsultationId">;
export type ClinicalRecordId = Brand<string, "ClinicalRecordId">;

export type IsoTimestamp = string;

export type ActorScope =
  | "ANONYMOUS"
  | "PATIENT"
  | "DOCTOR"
  | "ORGANIZATION_MEMBER"
  | "PLATFORM_ADMIN"
  | "SYSTEM";

export type PlatformRole =
  | "SUPER_ADMIN"
  | "COMPLIANCE_ADMIN"
  | "FINANCE_ADMIN"
  | "SUPPORT_AGENT";

export type OrganizationRole =
  | "ORG_OWNER"
  | "ORG_ADMIN"
  | "CLINIC_MANAGER"
  | "DOCTOR_MEMBER"
  | "NURSE_STAFF"
  | "RECEPTIONIST"
  | "BILLING_STAFF";

export interface PaginationParams {
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModuleBoundaryDescriptor {
  readonly id: string;
  readonly name: string;
  readonly boundedContext: string;
  readonly status: "foundation_boundary" | "disabled_by_safety_gate";
  readonly ownsTables: readonly string[];
}
