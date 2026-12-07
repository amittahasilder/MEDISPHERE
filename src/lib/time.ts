/**
 * Timezone helpers for MediSphere.
 * Storage standard: UTC (`TIMESTAMPTZ` in PostgreSQL).
 * Primary operational locale: Bangladesh (`Asia/Dhaka`, UTC+06:00).
 */

export const BANGLADESH_TIMEZONE = "Asia/Dhaka" as const;

export function nowIsoUtc(): string {
  return new Date().toISOString();
}

export function formatDhakaDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-BD", {
    timeZone: BANGLADESH_TIMEZONE,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}
