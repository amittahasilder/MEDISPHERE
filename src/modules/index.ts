import type { ModuleBoundaryDescriptor } from "@/types/common";
import { ADMIN_MODULE } from "./admin";
import { AI_MODULE } from "./ai";
import { APPOINTMENTS_MODULE } from "./appointments";
import { AUTH_MODULE } from "./auth";
import { BILLING_MODULE } from "./billing";
import { CLINICAL_RECORDS_MODULE } from "./clinical-records";
import { CONSULTATIONS_MODULE } from "./consultations";
import { DOCTORS_MODULE } from "./doctors";
import { INTEGRATIONS_MODULE } from "./integrations";
import { NOTIFICATIONS_MODULE } from "./notifications";
import { ORGANIZATIONS_MODULE } from "./organizations";
import { PATIENTS_MODULE } from "./patients";
import { SUBSCRIPTIONS_MODULE } from "./subscriptions";
import { USERS_MODULE } from "./users";

export const PLATFORM_MODULES: readonly ModuleBoundaryDescriptor[] =
  Object.freeze([
    AUTH_MODULE,
    USERS_MODULE,
    PATIENTS_MODULE,
    DOCTORS_MODULE,
    ORGANIZATIONS_MODULE,
    SUBSCRIPTIONS_MODULE,
    BILLING_MODULE,
    APPOINTMENTS_MODULE,
    CLINICAL_RECORDS_MODULE,
    CONSULTATIONS_MODULE,
    AI_MODULE,
    NOTIFICATIONS_MODULE,
    ADMIN_MODULE,
    INTEGRATIONS_MODULE,
  ]);
