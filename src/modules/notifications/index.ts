import type { ModuleBoundaryDescriptor } from "@/types/common";

export type NotificationChannel = "EMAIL" | "SMS_BD" | "IN_APP" | "PUSH";

export const NOTIFICATIONS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "notifications",
  name: "Notifications & Transactional Outbox",
  boundedContext:
    "PostgreSQL-backed transactional outbox for email, Bangladesh SMS providers, appointment reminders, and billing notices (no PHI in SMS/email bodies).",
  status: "foundation_boundary",
  ownsTables: ["notification_outbox", "notification_delivery_logs"],
});
