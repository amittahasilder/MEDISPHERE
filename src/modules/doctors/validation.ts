import { z } from "zod";

export const doctorApplicationSchema = z.object({
  bmdcRegistrationNumber: z
    .string()
    .trim()
    .min(3, "BMDC registration number is required")
    .max(64),
  registrationAuthority: z.string().trim().min(2).max(80).default("BMDC"),
  specialty: z.string().trim().min(2).max(120),
  qualifications: z
    .array(z.string().trim().min(2).max(120))
    .min(1, "At least one medical qualification is required")
    .max(12),
  practiceAddress: z.string().trim().min(4).max(320),
  credentialMetadata: z
    .object({
      graduationYear: z.number().int().min(1950).max(2035).optional(),
      institutionName: z.string().trim().min(2).max(160).optional(),
      syntheticTestRecord: z.boolean().optional(),
    })
    .optional(),
});

export const doctorReviewSchema = z.object({
  action: z.enum(["REQUEST_INFO", "APPROVE", "REJECT", "SUSPEND", "REVOKE"]),
  evidenceSummary: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(500).optional(),
  reviewerNotes: z.string().trim().max(1000).optional(),
});
