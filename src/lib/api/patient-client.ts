"use client";

export type PatientAgeZoneCode = "KIDS" | "ADULT" | "SENIOR";
export type BaselineReportingStatusCode =
  | "UNKNOWN"
  | "NONE_REPORTED"
  | "PATIENT_REPORTED";

export interface PatientProfileRecord {
  readonly id: string;
  readonly userId: string | null;
  readonly subjectType: string;
  readonly fullName: string;
  readonly displayName: string | null;
  readonly dateOfBirth: string;
  readonly biologicalSex: "FEMALE" | "MALE" | "INTERSEX" | "PREFER_NOT_TO_SAY";
  readonly bloodGroup: string;
  readonly ageZone: PatientAgeZoneCode;
  readonly preferredLocale: "EN_BD" | "BN_BD";
  readonly phone: string | null;
  readonly addressLine: string | null;
  readonly district: string | null;
  readonly division: string | null;
  readonly status: string;
  readonly updatedAt: string;
}

export interface PatientProfileCompletionDto {
  readonly percent: number;
  readonly completedFields: readonly string[];
  readonly missingFields: readonly string[];
}

export interface MyPatientProfilePayload {
  readonly profile: PatientProfileRecord;
  readonly ageZone: PatientAgeZoneCode;
  readonly experienceConfig: {
    readonly zone: PatientAgeZoneCode;
    readonly label: string;
    readonly requiresVerifiedGuardian: boolean;
  };
  readonly timezone: string;
  readonly completion: PatientProfileCompletionDto;
}

export interface EmergencyContactDto {
  readonly id: string;
  readonly patientId: string;
  readonly contactName: string;
  readonly relationship: string;
  readonly phone: string;
  readonly alternatePhone: string | null;
  readonly isPrimary: boolean;
  readonly notes: string | null;
  readonly updatedAt: string;
}

export type BaselineFieldValue<T> =
  | (T & { readonly redactedByConsent?: undefined })
  | { readonly redactedByConsent: true };

export interface BaselineHealthSummaryDto {
  readonly patientId: string;
  readonly provenanceLabel: "PATIENT_REPORTED_UNVERIFIED";
  readonly clinicianVerified: false;
  readonly allowedCategories: readonly string[];
  readonly bloodGroup: BaselineFieldValue<{
    readonly value: string;
    readonly status: BaselineReportingStatusCode;
  }>;
  readonly allergies: BaselineFieldValue<{
    readonly status: BaselineReportingStatusCode;
    readonly summary: string | null;
  }>;
  readonly conditions: BaselineFieldValue<{
    readonly status: BaselineReportingStatusCode;
    readonly summary: string | null;
  }>;
  readonly medications: BaselineFieldValue<{
    readonly status: BaselineReportingStatusCode;
    readonly summary: string | null;
  }>;
  readonly emergencyNotes: BaselineFieldValue<{
    readonly status: BaselineReportingStatusCode;
    readonly summary: string | null;
  }>;
  readonly lastReviewedAt: string | null;
}

export interface BaselineHistoryEventDto {
  readonly id: string;
  readonly changedCategories: readonly string[];
  readonly provenanceLabel: string;
  readonly occurredAt: string;
}

export interface DependentSummaryDto {
  readonly guardianRelationshipId: string;
  readonly minorPatientId: string;
  readonly verificationStatus: string;
  readonly relationshipType: string;
  readonly authorityScope: string;
  readonly isDisputed: boolean;
  readonly canViewPrivateProfile: boolean;
  readonly minorSummary: {
    readonly id: string;
    readonly displayName: string | null;
    readonly fullName?: string;
    readonly dateOfBirth?: string;
    readonly ageZone: PatientAgeZoneCode;
  };
}

export interface MinorDetailPayload {
  readonly id: string;
  readonly fullName: string;
  readonly displayName: string | null;
  readonly dateOfBirth: string;
  readonly bloodGroup: string;
  readonly ageZone: PatientAgeZoneCode;
  readonly adulthoodTransition: {
    readonly eligibleForTransition: boolean;
    readonly ageYears: number;
    readonly status: string;
  };
}

export interface ConsentGrantSummaryDto {
  readonly id: string;
  readonly granteeType: string;
  readonly purpose: string;
  readonly status: string;
  readonly allowedCategories: readonly string[];
  readonly grantedAt: string;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
}

export interface CaregiverRelationshipDto {
  readonly id: string;
  readonly relationshipLabel: string;
  readonly scope: string;
  readonly status: string;
  readonly expiresAt: string | null;
  readonly hasAutomaticMedicalAccess: false;
}

export interface SubscriptionOverviewDto {
  readonly planCode: string | null;
  readonly planName: string | null;
  readonly status: string | null;
  readonly billingInterval: string | null;
}

export class PatientApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PatientApiError";
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(
  url: string,
  options?: {
    readonly method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    readonly body?: unknown;
    readonly signal?: AbortSignal;
    readonly idempotencyKey?: string;
  },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options?.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const res = await fetch(url, {
    method: options?.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers,
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    ...(options?.signal ? { signal: options.signal } : {}),
  });

  const data = (await res.json().catch(() => null)) as {
    readonly error?: { readonly code?: string; readonly message?: string };
  } | null;

  if (!res.ok) {
    throw new PatientApiError(
      res.status,
      data?.error?.code ?? "REQUEST_FAILED",
      data?.error?.message ?? "Request failed.",
    );
  }

  return data as T;
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException
      ? error.name === "AbortError"
      : error instanceof Error && error.name === "AbortError"
  );
}

export async function fetchMyPatientProfile(
  signal?: AbortSignal,
): Promise<MyPatientProfilePayload | null> {
  const res = await requestJson<{ patient: MyPatientProfilePayload | null }>(
    "/api/patients/me",
    signal ? { signal } : undefined,
  );
  return res.patient;
}

export async function createMyPatientProfile(
  input: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<MyPatientProfilePayload> {
  return requestJson<MyPatientProfilePayload>("/api/patients/me", {
    method: "POST",
    body: input,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });
}

export async function updateMyPatientProfile(
  input: Record<string, unknown>,
): Promise<MyPatientProfilePayload> {
  return requestJson<MyPatientProfilePayload>("/api/patients/me", {
    method: "PATCH",
    body: input,
  });
}

export async function submitIdentityCorrection(input: {
  readonly fullName?: string;
  readonly dateOfBirth?: string;
  readonly correctionReason: string;
}): Promise<MyPatientProfilePayload> {
  return requestJson<MyPatientProfilePayload>(
    "/api/patients/me/identity-correction",
    {
      method: "POST",
      body: input,
    },
  );
}

export async function fetchMyDependents(
  signal?: AbortSignal,
): Promise<readonly DependentSummaryDto[]> {
  const [verifiedRes, relsRes] = await Promise.all([
    requestJson<{
      dependents: ReadonlyArray<{
        readonly id: string;
        readonly fullName: string;
        readonly displayName: string | null;
        readonly dateOfBirth: string;
        readonly ageZone: PatientAgeZoneCode;
        readonly guardians?: ReadonlyArray<{
          readonly id: string;
          readonly relationshipType: string;
          readonly verificationStatus: string;
          readonly authorityScope: string;
          readonly isDisputed: boolean;
        }>;
      }>;
    }>("/api/patients/me/dependents", signal ? { signal } : undefined).catch(
      () => ({ dependents: [] }),
    ),
    requestJson<{
      relationships: ReadonlyArray<{
        readonly id: string;
        readonly minorPatientId: string;
        readonly relationshipType: string;
        readonly verificationStatus: string;
        readonly authorityScope: string;
        readonly isDisputed: boolean;
      }>;
    }>("/api/guardians/relationships", signal ? { signal } : undefined).catch(
      () => ({ relationships: [] }),
    ),
  ]);

  const verifiedMap = new Map(verifiedRes.dependents.map((d) => [d.id, d]));
  const result: DependentSummaryDto[] = [];
  const seenMinorIds = new Set<string>();

  for (const rel of relsRes.relationships) {
    seenMinorIds.add(rel.minorPatientId);
    const verifiedProfile = verifiedMap.get(rel.minorPatientId);
    const canView =
      Boolean(verifiedProfile) &&
      rel.verificationStatus === "VERIFIED" &&
      !rel.isDisputed;

    result.push({
      guardianRelationshipId: rel.id,
      minorPatientId: rel.minorPatientId,
      verificationStatus: rel.verificationStatus,
      relationshipType: rel.relationshipType,
      authorityScope: rel.authorityScope,
      isDisputed: rel.isDisputed,
      canViewPrivateProfile: canView,
      minorSummary: verifiedProfile
        ? {
            id: verifiedProfile.id,
            displayName: verifiedProfile.displayName,
            fullName: verifiedProfile.fullName,
            dateOfBirth: verifiedProfile.dateOfBirth,
            ageZone: verifiedProfile.ageZone,
          }
        : {
            id: rel.minorPatientId,
            displayName: null,
            ageZone: "KIDS",
          },
    });
  }

  for (const v of verifiedRes.dependents) {
    if (seenMinorIds.has(v.id)) continue;
    const g = v.guardians?.[0];
    result.push({
      guardianRelationshipId: g?.id ?? v.id,
      minorPatientId: v.id,
      verificationStatus: g?.verificationStatus ?? "VERIFIED",
      relationshipType: g?.relationshipType ?? "LEGAL_GUARDIAN",
      authorityScope: g?.authorityScope ?? "FULL_PARENTAL",
      isDisputed: g?.isDisputed ?? false,
      canViewPrivateProfile: !(g?.isDisputed ?? false),
      minorSummary: {
        id: v.id,
        displayName: v.displayName,
        fullName: v.fullName,
        dateOfBirth: v.dateOfBirth,
        ageZone: v.ageZone,
      },
    });
  }

  return result;
}

export async function fetchMinorDetail(
  patientId: string,
  signal?: AbortSignal,
): Promise<MinorDetailPayload> {
  return requestJson<MinorDetailPayload>(
    `/api/patients/minors/${encodeURIComponent(patientId)}`,
    signal ? { signal } : undefined,
  );
}

export async function fetchEmergencyContacts(
  patientId: string,
  signal?: AbortSignal,
): Promise<{ readonly contacts: readonly EmergencyContactDto[]; readonly maxContacts: number }> {
  return requestJson(
    `/api/patients/${encodeURIComponent(patientId)}/emergency-contacts`,
    signal ? { signal } : undefined,
  );
}

export async function createEmergencyContactApi(
  patientId: string,
  input: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<{ readonly contact: EmergencyContactDto }> {
  return requestJson(
    `/api/patients/${encodeURIComponent(patientId)}/emergency-contacts`,
    {
      method: "POST",
      body: input,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  );
}

export async function updateEmergencyContactApi(
  patientId: string,
  contactId: string,
  input: Record<string, unknown>,
): Promise<{ readonly contact: EmergencyContactDto }> {
  return requestJson(
    `/api/patients/${encodeURIComponent(patientId)}/emergency-contacts/${encodeURIComponent(contactId)}`,
    {
      method: "PATCH",
      body: input,
    },
  );
}

export async function setPrimaryEmergencyContactApi(
  patientId: string,
  contactId: string,
): Promise<{ readonly contact: EmergencyContactDto }> {
  return requestJson(
    `/api/patients/${encodeURIComponent(patientId)}/emergency-contacts/${encodeURIComponent(contactId)}/primary`,
    {
      method: "POST",
    },
  );
}

export async function deleteEmergencyContactApi(
  patientId: string,
  contactId: string,
): Promise<{ readonly deleted: boolean }> {
  return requestJson(
    `/api/patients/${encodeURIComponent(patientId)}/emergency-contacts/${encodeURIComponent(contactId)}`,
    {
      method: "DELETE",
    },
  );
}

export async function fetchBaselineHealth(
  patientId: string,
  signal?: AbortSignal,
): Promise<BaselineHealthSummaryDto> {
  const res = await requestJson<{ baseline: BaselineHealthSummaryDto }>(
    `/api/patients/${encodeURIComponent(patientId)}/baseline-health`,
    signal ? { signal } : undefined,
  );
  return res.baseline;
}

export async function saveBaselineHealth(
  patientId: string,
  input: Record<string, unknown>,
): Promise<BaselineHealthSummaryDto> {
  const res = await requestJson<{ baseline: BaselineHealthSummaryDto }>(
    `/api/patients/${encodeURIComponent(patientId)}/baseline-health`,
    {
      method: "PUT",
      body: input,
    },
  );
  return res.baseline;
}

export async function fetchBaselineHealthHistory(
  patientId: string,
  signal?: AbortSignal,
): Promise<readonly BaselineHistoryEventDto[]> {
  const res = await requestJson<{ history: readonly BaselineHistoryEventDto[] }>(
    `/api/patients/${encodeURIComponent(patientId)}/baseline-health/history`,
    signal ? { signal } : undefined,
  );
  return res.history;
}

export async function fetchActiveConsents(
  patientId: string,
  signal?: AbortSignal,
): Promise<readonly ConsentGrantSummaryDto[]> {
  const res = await requestJson<{ consents: readonly ConsentGrantSummaryDto[] }>(
    `/api/patients/${encodeURIComponent(patientId)}/consents?status=ACTIVE`,
    signal ? { signal } : undefined,
  );
  return res.consents;
}

export async function fetchCaregivers(
  patientId: string,
  signal?: AbortSignal,
): Promise<readonly CaregiverRelationshipDto[]> {
  const res = await requestJson<{ caregivers: readonly CaregiverRelationshipDto[] }>(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers`,
    signal ? { signal } : undefined,
  );
  return res.caregivers;
}

export async function fetchPatientSubscriptionSummary(
  signal?: AbortSignal,
): Promise<SubscriptionOverviewDto> {
  try {
    const res = await requestJson<{
      readonly subscriptions?: ReadonlyArray<{
        readonly category?: string;
        readonly status?: string;
        readonly billingInterval?: string;
        readonly plan?: { readonly code?: string; readonly name?: string };
      }>;
    }>("/api/subscriptions", signal ? { signal } : undefined);
    const patientSub = res.subscriptions?.find((s) => s.category === "PATIENT");
    return {
      planCode: patientSub?.plan?.code ?? "PATIENT_FREE",
      planName: patientSub?.plan?.name ?? "Patient Free",
      status: patientSub?.status ?? "ACTIVE",
      billingInterval: patientSub?.billingInterval ?? "MONTHLY",
    };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return {
      planCode: "PATIENT_FREE",
      planName: "Patient Free",
      status: "ACTIVE",
      billingInterval: "MONTHLY",
    };
  }
}
