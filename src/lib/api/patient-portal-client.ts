"use client";

import { PatientApiError } from "./patient-client";

async function portalRequest<T>(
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
    ...(options?.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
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

// ===== FAMILY WORKSPACE & INVITATIONS =====

export interface FamilyMembershipListItem {
  readonly memberId: string;
  readonly role: string;
  readonly status: string;
  readonly joinedAt: string;
  readonly familyGroup: {
    readonly id: string;
    readonly name: string;
    readonly status: string;
    readonly ownerUserId: string;
    readonly maxMembers: number;
  };
}

export interface FamilyGroupDetailDto {
  readonly familyGroup: {
    readonly id: string;
    readonly name: string;
    readonly status: string;
    readonly ownerUserId: string;
    readonly maxMembers: number;
    readonly createdAt: string;
  };
  readonly isOrganizer: boolean;
  readonly capacity: {
    readonly allowedMultiMember: boolean;
    readonly maxMembers: number;
    readonly effectiveTierCode: string | null;
  };
  readonly members: ReadonlyArray<{
    readonly memberId: string;
    readonly role: string;
    readonly status: string;
    readonly joinedAt: string;
    readonly displayName: string;
    readonly hasAutomaticMedicalAccess: false;
  }>;
}

export interface FamilyInvitationDto {
  readonly id: string;
  readonly familyGroupId: string;
  readonly invitedEmail: string;
  readonly invitedRole: string;
  readonly status: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export async function fetchMyFamilies(
  signal?: AbortSignal,
): Promise<readonly FamilyMembershipListItem[]> {
  const res = await portalRequest<{
    families: readonly FamilyMembershipListItem[];
  }>("/api/families", signal ? { signal } : undefined);
  return res.families;
}

export async function createFamilyApi(
  name: string,
): Promise<{ readonly familyGroup: { readonly id: string; readonly name: string } }> {
  return portalRequest("/api/families", { method: "POST", body: { name } });
}

export async function fetchFamilyDetailApi(
  familyId: string,
  signal?: AbortSignal,
): Promise<FamilyGroupDetailDto> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}`,
    signal ? { signal } : undefined,
  );
}

export async function updateFamilyNameApi(
  familyId: string,
  name: string,
): Promise<unknown> {
  return portalRequest(`/api/families/${encodeURIComponent(familyId)}`, {
    method: "PATCH",
    body: { name },
  });
}

export async function removeFamilyMemberApi(
  familyId: string,
  memberId: string,
): Promise<unknown> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(memberId)}`,
    { method: "DELETE" },
  );
}

export async function transferFamilyOrganizerApi(
  familyId: string,
  targetMemberId: string,
): Promise<unknown> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}/transfer-organizer`,
    { method: "POST", body: { targetMemberId } },
  );
}

export async function leaveFamilyApi(familyId: string): Promise<unknown> {
  return portalRequest(`/api/families/${encodeURIComponent(familyId)}/leave`, {
    method: "POST",
  });
}

export async function archiveFamilyApi(familyId: string): Promise<unknown> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}/archive`,
    { method: "POST" },
  );
}

export async function fetchFamilyOutboundInvitations(
  familyId: string,
  signal?: AbortSignal,
): Promise<readonly FamilyInvitationDto[]> {
  const res = await portalRequest<{
    invitations: readonly FamilyInvitationDto[];
  }>(
    `/api/families/${encodeURIComponent(familyId)}/invitations`,
    signal ? { signal } : undefined,
  );
  return res.invitations;
}

export async function fetchMyIncomingFamilyInvitations(
  signal?: AbortSignal,
): Promise<readonly FamilyInvitationDto[]> {
  const res = await portalRequest<{
    invitations: readonly FamilyInvitationDto[];
  }>("/api/families/invitations", signal ? { signal } : undefined);
  return res.invitations;
}

export async function sendFamilyInvitationApi(
  familyId: string,
  input: { readonly invitedEmail: string; readonly invitedRole: string },
): Promise<{ readonly invitation: FamilyInvitationDto }> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}/invitations`,
    { method: "POST", body: input },
  );
}

export async function acceptFamilyInvitationApi(token: string): Promise<unknown> {
  return portalRequest("/api/families/invitations/accept", {
    method: "POST",
    body: { token },
  });
}

export async function rejectFamilyInvitationApi(
  invitationId: string,
): Promise<unknown> {
  return portalRequest("/api/families/invitations/reject", {
    method: "POST",
    body: { invitationId },
  });
}

export async function revokeFamilyInvitationApi(
  familyId: string,
  invitationId: string,
): Promise<unknown> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: "POST" },
  );
}

export async function resendFamilyInvitationApi(
  familyId: string,
  invitationId: string,
): Promise<unknown> {
  return portalRequest(
    `/api/families/${encodeURIComponent(familyId)}/invitations/${encodeURIComponent(invitationId)}/resend`,
    { method: "POST" },
  );
}

// ===== MINORS & GUARDIANS =====

export interface GuardianRelationshipDto {
  readonly id: string;
  readonly minorPatientId: string;
  readonly guardianUserId: string;
  readonly relationshipType: string;
  readonly verificationStatus: string;
  readonly authorityScope: string;
  readonly isDisputed: boolean;
  readonly disputeReason?: string | null;
  readonly reviewNote?: string | null;
  readonly expiresAt: string | null;
  readonly verifiedAt: string | null;
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

export interface GuardianVerificationEventDto {
  readonly id: string;
  readonly eventType: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly reason: string | null;
  readonly occurredAt: string;
}

export async function createMinorApi(
  input: Record<string, unknown>,
): Promise<{
  readonly minorPatientId: string;
  readonly guardianRelationshipId: string;
  readonly verificationStatus: string;
}> {
  return portalRequest("/api/patients/minors", { method: "POST", body: input });
}

export async function updateMinorProfileApi(
  patientId: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  return portalRequest(
    `/api/patients/minors/${encodeURIComponent(patientId)}`,
    { method: "PATCH", body: input },
  );
}

export async function fetchGuardianRelationshipsApi(
  signal?: AbortSignal,
): Promise<readonly GuardianRelationshipDto[]> {
  const res = await portalRequest<{
    relationships: readonly GuardianRelationshipDto[];
  }>("/api/guardians/relationships", signal ? { signal } : undefined);
  return res.relationships;
}

export async function requestAdditionalGuardianApi(
  input: Record<string, unknown>,
): Promise<unknown> {
  return portalRequest("/api/guardians/relationships", {
    method: "POST",
    body: input,
  });
}

export async function fetchGuardianHistoryApi(
  relationshipId: string,
  signal?: AbortSignal,
): Promise<readonly GuardianVerificationEventDto[]> {
  const res = await portalRequest<{
    history: readonly GuardianVerificationEventDto[];
  }>(
    `/api/guardians/relationships/${encodeURIComponent(relationshipId)}/history`,
    signal ? { signal } : undefined,
  );
  return res.history;
}

export async function reportGuardianDisputeApi(
  relationshipId: string,
  reason: string,
): Promise<unknown> {
  return portalRequest(
    `/api/guardians/relationships/${encodeURIComponent(relationshipId)}/dispute`,
    { method: "POST", body: { reason } },
  );
}

// ===== CAREGIVERS =====

export interface CaregiverRelationshipFullDto {
  readonly id: string;
  readonly patientId: string;
  readonly caregiverUserId: string;
  readonly relationshipLabel: string;
  readonly scope: string;
  readonly status: string;
  readonly expiresAt: string | null;
  readonly suspendedAt: string | null;
  readonly suspensionReason: string | null;
  readonly revokedAt: string | null;
  readonly revocationReason: string | null;
  readonly hasAutomaticMedicalAccess: false;
}

export interface CaregiverInvitationDto {
  readonly id: string;
  readonly patientId: string;
  readonly invitedEmail: string;
  readonly relationshipLabel: string;
  readonly proposedScope: string;
  readonly status: string;
  readonly expiresAt: string;
  readonly createdAt: string;
}

export interface CaregiverEventDto {
  readonly id: string;
  readonly eventType: string;
  readonly fromStatus: string | null;
  readonly toStatus: string | null;
  readonly reason: string | null;
  readonly occurredAt: string;
}

export async function fetchCaregiverRelationshipsFull(
  patientId: string,
  signal?: AbortSignal,
): Promise<readonly CaregiverRelationshipFullDto[]> {
  const res = await portalRequest<{
    caregivers: readonly CaregiverRelationshipFullDto[];
  }>(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers`,
    signal ? { signal } : undefined,
  );
  return res.caregivers;
}

export async function fetchCaregiverOutboundInvitations(
  patientId: string,
  signal?: AbortSignal,
): Promise<readonly CaregiverInvitationDto[]> {
  const res = await portalRequest<{
    invitations: readonly CaregiverInvitationDto[];
  }>(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers/invitations`,
    signal ? { signal } : undefined,
  );
  return res.invitations;
}

export async function fetchMyIncomingCaregiverInvitations(
  signal?: AbortSignal,
): Promise<readonly CaregiverInvitationDto[]> {
  const res = await portalRequest<{
    invitations: readonly CaregiverInvitationDto[];
  }>("/api/caregivers/invitations", signal ? { signal } : undefined);
  return res.invitations;
}

export async function sendCaregiverInvitationApi(
  patientId: string,
  input: {
    readonly invitedEmail: string;
    readonly relationshipLabel: string;
    readonly proposedScope: string;
  },
): Promise<unknown> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers/invitations`,
    { method: "POST", body: input },
  );
}

export async function revokeCaregiverInvitationApi(
  patientId: string,
  invitationId: string,
): Promise<unknown> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: "POST" },
  );
}

export async function acceptCaregiverInvitationApi(
  token: string,
): Promise<unknown> {
  return portalRequest("/api/caregivers/invitations/accept", {
    method: "POST",
    body: { token },
  });
}

export async function rejectCaregiverInvitationApi(
  invitationId: string,
): Promise<unknown> {
  return portalRequest("/api/caregivers/invitations/reject", {
    method: "POST",
    body: { invitationId },
  });
}

export async function suspendCaregiverApi(
  patientId: string,
  relationshipId: string,
  reason: string,
): Promise<unknown> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers/${encodeURIComponent(relationshipId)}/suspend`,
    { method: "POST", body: { reason } },
  );
}

export async function revokeCaregiverApi(
  patientId: string,
  relationshipId: string,
  reason: string,
): Promise<unknown> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers/${encodeURIComponent(relationshipId)}/revoke`,
    { method: "POST", body: { reason } },
  );
}

export async function fetchCaregiverHistoryApi(
  patientId: string,
  relationshipId: string,
  signal?: AbortSignal,
): Promise<readonly CaregiverEventDto[]> {
  const res = await portalRequest<{ history: readonly CaregiverEventDto[] }>(
    `/api/patients/${encodeURIComponent(patientId)}/caregivers/${encodeURIComponent(relationshipId)}/history`,
    signal ? { signal } : undefined,
  );
  return res.history;
}

// ===== CONSENTS & ACCESS HISTORY =====

export interface ConsentGrantFullDto {
  readonly id: string;
  readonly patientId: string;
  readonly granteeType: string;
  readonly granteeUserId: string | null;
  readonly purpose: string;
  readonly status: string;
  readonly allowedCategories: readonly string[];
  readonly grantedAt: string;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
  readonly revocationReason: string | null;
}

export interface PatientAccessEventDto {
  readonly id: string;
  readonly actorUserId: string;
  readonly action: string;
  readonly outcome: string;
  readonly reasonCode: string;
  readonly occurredAt: string;
}

export async function fetchConsentsByStatusApi(
  patientId: string,
  status: "ACTIVE" | "HISTORICAL" | "ALL",
  signal?: AbortSignal,
): Promise<readonly ConsentGrantFullDto[]> {
  const res = await portalRequest<{ consents: readonly ConsentGrantFullDto[] }>(
    `/api/patients/${encodeURIComponent(patientId)}/consents?status=${status}`,
    signal ? { signal } : undefined,
  );
  return res.consents;
}

export async function grantConsentApi(
  patientId: string,
  input: {
    readonly granteeType: "CAREGIVER_USER";
    readonly granteeUserId: string;
    readonly purpose: string;
    readonly allowedCategories: readonly string[];
    readonly expiresAt?: string;
  },
): Promise<{ readonly consent: ConsentGrantFullDto }> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/consents`,
    { method: "POST", body: input },
  );
}

export async function revokeConsentApi(
  patientId: string,
  consentId: string,
  reason: string,
): Promise<unknown> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/consents/${encodeURIComponent(consentId)}/revoke`,
    { method: "POST", body: { reason } },
  );
}

export async function revokeAllRecipientConsentsApi(
  patientId: string,
  granteeUserId: string,
  reason: string,
): Promise<{ readonly revokedCount: number }> {
  return portalRequest(
    `/api/patients/${encodeURIComponent(patientId)}/consents/revoke-recipient`,
    { method: "POST", body: { granteeUserId, reason } },
  );
}

export async function fetchPatientAccessHistoryApi(
  patientId: string,
  pagination: { readonly limit: number; readonly offset: number },
  signal?: AbortSignal,
): Promise<readonly PatientAccessEventDto[]> {
  const res = await portalRequest<{ events: readonly PatientAccessEventDto[] }>(
    `/api/patients/${encodeURIComponent(patientId)}/access-history?limit=${pagination.limit}&offset=${pagination.offset}`,
    signal ? { signal } : undefined,
  );
  return res.events;
}

// ===== ADMIN GUARDIAN COMPLIANCE QUEUE =====

export interface AdminGuardianQueueItemDto {
  readonly id: string;
  readonly minorPatientId: string;
  readonly guardianUserId: string;
  readonly relationshipType: string;
  readonly verificationStatus: string;
  readonly authorityScope: string;
  readonly isDisputed: boolean;
  readonly disputeReason: string | null;
  readonly verificationEvidenceNote: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export async function fetchAdminGuardianQueueApi(
  params: { readonly status?: string; readonly limit?: number; readonly offset?: number },
  signal?: AbortSignal,
): Promise<{
  readonly queue: readonly AdminGuardianQueueItemDto[];
  readonly pagination: { readonly limit: number; readonly offset: number; readonly total: number };
}> {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.limit !== undefined) qs.set("limit", String(params.limit));
  if (params.offset !== undefined) qs.set("offset", String(params.offset));
  return portalRequest(
    `/api/admin/guardians${qs.toString() ? `?${qs.toString()}` : ""}`,
    signal ? { signal } : undefined,
  );
}

export async function reviewAdminGuardianApi(
  relationshipId: string,
  input: {
    readonly decision: "VERIFY" | "REJECT" | "REQUEST_INFO";
    readonly reviewNote: string;
  },
): Promise<unknown> {
  return portalRequest(
    `/api/admin/guardians/${encodeURIComponent(relationshipId)}/review`,
    { method: "POST", body: input },
  );
}

export async function updateAdminGuardianStatusApi(
  relationshipId: string,
  input: {
    readonly action: "SUSPEND" | "REVOKE";
    readonly reason: string;
  },
): Promise<unknown> {
  return portalRequest(
    `/api/admin/guardians/${encodeURIComponent(relationshipId)}/status`,
    { method: "POST", body: input },
  );
}
