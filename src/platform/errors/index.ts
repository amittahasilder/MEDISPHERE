export type ErrorCode =
  | "VALIDATION_ERROR"
  | "AUTHENTICATION_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "FEATURE_DISABLED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface AppErrorOptions {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly publicMessage: string;
  readonly internalMessage?: string;
  readonly details?: Readonly<Record<string, unknown>>;
  readonly cause?: unknown;
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly publicMessage: string;
  public readonly details?: Readonly<Record<string, unknown>>;

  constructor(options: AppErrorOptions) {
    super(options.internalMessage ?? options.publicMessage, {
      cause: options.cause,
    });
    this.name = "AppError";
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.publicMessage = options.publicMessage;
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}

export class ValidationError extends AppError {
  constructor(
    publicMessage = "The request payload failed validation.",
    details?: Readonly<Record<string, unknown>>,
  ) {
    super({
      code: "VALIDATION_ERROR",
      statusCode: 400,
      publicMessage,
      ...(details !== undefined ? { details } : {}),
    });
    this.name = "ValidationError";
  }
}

export class AuthenticationError extends AppError {
  constructor(publicMessage = "Authentication is required.") {
    super({
      code: "AUTHENTICATION_REQUIRED",
      statusCode: 401,
      publicMessage,
    });
    this.name = "AuthenticationError";
  }
}

export class AuthorizationError extends AppError {
  constructor(
    publicMessage = "You do not have permission to perform this action.",
  ) {
    super({
      code: "FORBIDDEN",
      statusCode: 403,
      publicMessage,
    });
    this.name = "AuthorizationError";
  }
}

export class NotFoundError extends AppError {
  constructor(publicMessage = "The requested resource was not found.") {
    super({
      code: "NOT_FOUND",
      statusCode: 404,
      publicMessage,
    });
    this.name = "NotFoundError";
  }
}

export class ConflictError extends AppError {
  constructor(publicMessage = "The request conflicts with current state.") {
    super({
      code: "CONFLICT",
      statusCode: 409,
      publicMessage,
    });
    this.name = "ConflictError";
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(
    retryAfterSeconds = 60,
    publicMessage = "Too many attempts. Please wait a few minutes and try again.",
  ) {
    super({
      code: "RATE_LIMITED",
      statusCode: 429,
      publicMessage,
      details: { retryAfterSeconds },
    });
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class FeatureDisabledError extends AppError {
  constructor(
    featureName: string,
    publicMessage = "This capability is currently disabled by platform safety policy.",
  ) {
    super({
      code: "FEATURE_DISABLED",
      statusCode: 503,
      publicMessage,
      internalMessage: `Blocked access to disabled feature: ${featureName}`,
    });
    this.name = "FeatureDisabledError";
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    publicMessage = "The requested service is temporarily unavailable.",
  ) {
    super({
      code: "SERVICE_UNAVAILABLE",
      statusCode: 503,
      publicMessage,
    });
    this.name = "ServiceUnavailableError";
  }
}

export interface PublicErrorPayload {
  readonly error: {
    readonly code: ErrorCode;
    readonly message: string;
    readonly requestId: string;
    readonly details?: Readonly<Record<string, unknown>>;
  };
}

export function isSerializationConflictError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const err = error as { code?: unknown; message?: unknown };
  if (err.code === "P2034") return true;
  if (
    typeof err.message === "string" &&
    (err.message.includes("P2034") ||
      err.message.includes("40001") ||
      err.message.toLowerCase().includes("could not serialize"))
  ) {
    return true;
  }
  return false;
}

export function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const err = error as { code?: unknown; message?: unknown };
  if (err.code === "P2002") return true;
  if (typeof err.message === "string" && err.message.includes("23505")) {
    return true;
  }
  return false;
}

/**
 * Normalizes any thrown value into a safe HTTP status and sanitized JSON envelope.
 * Unknown/unexpected errors never expose stack traces, credentials, or internal details.
 */
export function toPublicErrorResponse(
  error: unknown,
  requestId: string,
): { readonly statusCode: number; readonly body: PublicErrorPayload } {
  if (error instanceof AppError) {
    return {
      statusCode: error.statusCode,
      body: {
        error: {
          code: error.code,
          message: error.publicMessage,
          requestId,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
    };
  }

  return {
    statusCode: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
        requestId,
      },
    },
  };
}
