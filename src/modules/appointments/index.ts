import type { ModuleBoundaryDescriptor } from "@/types/common";

export type AppointmentStatus =
  | "REQUESTED"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "COMPLETED"
  | "CANCELED"
  | "NO_SHOW";

export const APPOINTMENTS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "appointments",
  name: "Appointments & Scheduling",
  boundedContext:
    "Asia/Dhaka timezone slot management, clinic/chamber booking, rescheduling, cancellation policies, and appointment-backed care links.",
  status: "foundation_boundary",
  ownsTables: ["doctor_availability_slots", "appointments"],
});
