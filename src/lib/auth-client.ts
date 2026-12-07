"use client";

/**
 * Lean, typed same-origin client for MediSphere's Better Auth endpoints.
 *
 * Security & Bundle Hygiene:
 * - Uses native `fetch()` with `credentials: "same-origin"` (HttpOnly cookies only).
 * - Never persists tokens or secrets in localStorage or sessionStorage.
 * - Avoids bundling isomorphic server-env helpers from `@better-auth/core/env`
 *   into browser JavaScript chunks.
 */

export interface AuthClientResult<TData> {
  readonly data: TData | null;
  readonly error: { readonly message: string; readonly code?: string } | null;
}

async function postJson<TData>(
  path: string,
  body: Record<string, unknown>,
): Promise<AuthClientResult<TData>> {
  try {
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const json = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!response.ok) {
      const nestedError = json?.error as
        | { message?: string; code?: string }
        | undefined;
      const message =
        nestedError?.message ??
        (typeof json?.message === "string"
          ? json.message
          : "Authentication request failed.");
      const code =
        nestedError?.code ??
        (typeof json?.code === "string" ? json.code : undefined);
      return {
        data: null,
        error: code ? { message, code } : { message },
      };
    }

    return { data: (json as TData) ?? null, error: null };
  } catch {
    return {
      data: null,
      error: { message: "Network error while contacting authentication service." },
    };
  }
}

export const authClient = {
  async signOut(): Promise<AuthClientResult<{ success?: boolean }>> {
    return postJson("/api/auth/sign-out", {});
  },

  signIn: {
    async social(input: {
      readonly provider: "google";
      readonly callbackURL: string;
    }): Promise<AuthClientResult<{ url?: string; redirect?: boolean }>> {
      const result = await postJson<{ url?: string; redirect?: boolean }>(
        "/api/auth/sign-in/social",
        input,
      );
      if (result.data?.url && typeof window !== "undefined") {
        window.location.assign(result.data.url);
      }
      return result;
    },
  },

  async verifyEmail(input: {
    readonly query: { readonly token: string };
  }): Promise<AuthClientResult<{ status?: boolean }>> {
    try {
      const url = `/api/auth/verify-email?token=${encodeURIComponent(input.query.token)}`;
      const response = await fetch(url, {
        method: "GET",
        credentials: "same-origin",
      });
      const json = (await response.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!response.ok) {
        const message =
          typeof json?.message === "string"
            ? json.message
            : "Verification token is invalid or expired.";
        return { data: null, error: { message } };
      }
      return { data: (json as { status?: boolean }) ?? { status: true }, error: null };
    } catch {
      return {
        data: null,
        error: { message: "Network error while verifying email." },
      };
    }
  },

  twoFactor: {
    async enable(input: {
      readonly password: string;
      readonly issuer?: string;
    }): Promise<
      AuthClientResult<{
        readonly totpURI: string;
        readonly backupCodes: string[];
      }>
    > {
      return postJson("/api/auth/two-factor/enable", input);
    },

    async verifyTotp(input: {
      readonly code: string;
    }): Promise<AuthClientResult<Record<string, unknown>>> {
      return postJson("/api/auth/two-factor/verify-totp", input);
    },

    async verifyBackupCode(input: {
      readonly code: string;
    }): Promise<AuthClientResult<Record<string, unknown>>> {
      return postJson("/api/auth/two-factor/verify-backup-code", input);
    },
  },
};

export const signOut = authClient.signOut;
