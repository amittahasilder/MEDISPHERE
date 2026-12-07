import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export const strongPasswordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `Password must be at most ${PASSWORD_MAX_LENGTH} characters`,
  )
  .refine((val) => /[a-z]/.test(val), {
    message: "Password must include at least one lowercase letter",
  })
  .refine((val) => /[A-Z]/.test(val), {
    message: "Password must include at least one uppercase letter",
  })
  .refine((val) => /\d/.test(val), {
    message: "Password must include at least one number",
  })
  .refine((val) => /[^A-Za-z0-9]/.test(val), {
    message: "Password must include at least one symbol",
  });

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Please provide a valid email address")
  .max(320);

export const preferredLocaleSchema = z.enum(["EN_BD", "BN_BD"]).default("EN_BD");

const baseRegistrationFields = {
  name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(160, "Full name must be at most 160 characters"),
  email: normalizedEmailSchema,
  password: strongPasswordSchema,
  preferredLocale: preferredLocaleSchema,
  /**
   * Independent child registration is strictly disabled in STEP 04.
   * Guardian-managed child profiles (Kids Zone) are introduced in STEP 06.
   */
  isAdultConfirmed: z.literal(true, {
    error:
      "You must confirm you are at least 18 years old. Guardian-managed child accounts will be introduced in a later release.",
  }),
};

export const patientRegistrationSchema = z
  .object({
    intent: z.literal("PATIENT"),
    ...baseRegistrationFields,
  })
  .strict();

export const doctorRegistrationSchema = z
  .object({
    intent: z.literal("DOCTOR"),
    ...baseRegistrationFields,
    bmdcRegistrationNumber: z
      .string()
      .trim()
      .max(64)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    specialty: z
      .string()
      .trim()
      .max(120)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
  })
  .strict();

export const organizationRegistrationSchema = z
  .object({
    intent: z.literal("ORGANIZATION"),
    ...baseRegistrationFields,
    organizationName: z
      .string()
      .trim()
      .min(2, "Organization name must be at least 2 characters")
      .max(200, "Organization name must be at most 200 characters"),
    organizationType: z.enum([
      "CLINIC",
      "HOSPITAL",
      "DIAGNOSTIC_CENTER",
      "CORPORATE_HEALTH",
    ]),
  })
  .strict();

/**
 * Discriminated registration union using `.strict()` on every branch so
 * client-supplied privileged fields (`role`, `platformRole`, `isAdmin`,
 * `accountStatus`, `verified`) are strictly rejected at the boundary.
 */
export const registrationRequestSchema = z.discriminatedUnion("intent", [
  patientRegistrationSchema,
  doctorRegistrationSchema,
  organizationRegistrationSchema,
]);

export type RegistrationRequestInput = z.infer<typeof registrationRequestSchema>;

export const loginRequestSchema = z
  .object({
    email: normalizedEmailSchema,
    password: z.string().min(1, "Password is required").max(PASSWORD_MAX_LENGTH),
    rememberMe: z.boolean().optional().default(true),
  })
  .strict();

export const forgotPasswordRequestSchema = z
  .object({
    email: normalizedEmailSchema,
  })
  .strict();

export const resetPasswordRequestSchema = z
  .object({
    token: z.string().trim().min(16, "Reset token is invalid").max(512),
    newPassword: strongPasswordSchema,
  })
  .strict();

export const resendVerificationRequestSchema = z
  .object({
    email: normalizedEmailSchema,
  })
  .strict();

export const changePasswordRequestSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Current password is required")
      .max(PASSWORD_MAX_LENGTH),
    newPassword: strongPasswordSchema,
    revokeOtherSessions: z.boolean().optional().default(true),
  })
  .strict();

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    preferredLocale: z.enum(["EN_BD", "BN_BD"]).optional(),
    phoneNumber: z
      .string()
      .trim()
      .regex(/^\+?[0-9\-\s]{8,20}$/, "Invalid phone number format")
      .nullable()
      .optional(),
  })
  .strict();

export function evaluatePasswordStrength(password: string): {
  readonly minLength: boolean;
  readonly hasLower: boolean;
  readonly hasUpper: boolean;
  readonly hasDigit: boolean;
  readonly hasSymbol: boolean;
  readonly valid: boolean;
} {
  const minLength =
    password.length >= PASSWORD_MIN_LENGTH &&
    password.length <= PASSWORD_MAX_LENGTH;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  return {
    minLength,
    hasLower,
    hasUpper,
    hasDigit,
    hasSymbol,
    valid: minLength && hasLower && hasUpper && hasDigit && hasSymbol,
  };
}
