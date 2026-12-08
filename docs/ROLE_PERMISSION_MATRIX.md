# MediSphere Centralized Role & Permission Matrix (`src/platform/authz/permissions.ts`)

## 1. Platform Administrative Roles

Assigned strictly via `scripts/auth/bootstrap-admin.mjs` or `POST /api/admin/roles` (by MFA-verified `SUPER_ADMIN` with recent auth; self-escalation forbidden). Never assignable during public registration.

| Platform Role | Granted Platform Permissions | Clinical Record Access |
|---|---|---|
| `SUPER_ADMIN` (`PLATFORM_ADMIN` legacy alias) | `platform:roles:read`, `platform:roles:manage`, `platform:security:audit:read`, `platform:organizations:queue:read`, `platform:organizations:review`, `platform:organizations:lifecycle:manage`, `platform:doctors:queue:read`, `platform:doctors:review`, `platform:finance:read`, `platform:support:read`, `platform:content:moderate` | **NONE** |
| `COMPLIANCE_ADMIN` | `platform:security:audit:read`, `platform:organizations:queue:read`, `platform:organizations:review`, `platform:organizations:lifecycle:manage`, `platform:doctors:queue:read`, `platform:doctors:review` | **NONE** |
| `FINANCE_ADMIN` | `platform:finance:read`, `platform:finance:manage`, `platform:security:audit:read` | **NONE** |
| `SUPPORT_AGENT` | `platform:support:read`, `platform:organizations:queue:read` | **NONE** |
| `CONTENT_MODERATOR` | `platform:content:moderate` | **NONE** |

## 2. Active Operational Organization Roles

| Organization Role | Settings | Branches | Members & Ownership | Invitations | Scheduling Admin | Billing Admin | Analytics & Compliance | Clinical Diagnosis / Rx |
|---|---|---|---|---|---|---|---|---|
| `ORG_OWNER` | Read / Write | Read / Manage | Read / Manage / Transfer Ownership | Read / Manage | Read / Manage | Read / Manage | Read Analytics & Compliance / Submit | **NEVER** |
| `ORG_ADMIN` | Read / Write | Read / Manage | Read / Manage (subordinates only) | Read / Manage (`CLINIC_MANAGER` & below) | Read / Manage | Read | Read Analytics & Compliance / Submit | **NEVER** |
| `CLINIC_MANAGER` | Read | Read / Manage (assigned branch if restricted) | Read | Read / Manage (`DOCTOR_MEMBER`, `NURSE_STAFF`, `RECEPTIONIST`, `BILLING_STAFF`) | Read / Manage | — | Read Analytics & Compliance | **NEVER** |
| `DOCTOR_MEMBER` | — | Read | — | — | Read | — | — | **NEVER (via org role)** |
| `NURSE_STAFF` | — | Read | — | — | Read | — | — | **NEVER** |
| `RECEPTIONIST` | — | Read | — | — | Read / Manage | — | — | **NEVER** |
| `BILLING_STAFF` | — | Read | — | — | — | Read / Manage | — | **NEVER** |

## 3. Reserved Inactive Future Organization Roles

`LAB_TECHNICIAN`, `PHARMACIST`, `INVENTORY_MANAGER`, and `HR_MANAGER` exist in schema enums with **`[]` (zero) permissions**, fail closed in `resolveVerifiedOrganizationContext`, and cannot be invited or assigned in STEP 05.
