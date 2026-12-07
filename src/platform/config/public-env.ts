import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().trim().min(1).default("MediSphere"),
  NEXT_PUBLIC_APP_URL: z
    .string()
    .trim()
    .url()
    .default("http://localhost:3000"),
});

export type PublicEnv = Readonly<z.infer<typeof publicEnvSchema>>;

export function parsePublicEnv(
  raw: Record<string, string | undefined>,
): PublicEnv {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_NAME: raw.NEXT_PUBLIC_APP_NAME || undefined,
    NEXT_PUBLIC_APP_URL: raw.NEXT_PUBLIC_APP_URL || undefined,
  });

  if (!parsed.success) {
    const fields = parsed.error.issues
      .map((issue) => issue.path.join(".") || "public_env")
      .join(", ");
    throw new Error(`Invalid public environment configuration: ${fields}`);
  }

  return Object.freeze(parsed.data);
}

export function getPublicEnv(): PublicEnv {
  return parsePublicEnv({
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
}
