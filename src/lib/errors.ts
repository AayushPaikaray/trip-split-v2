// Maps database / network errors to messages a person can act on.

export type AppErrorCode =
  | "TS401"
  | "TS403"
  | "TS404"
  | "TS409"
  | "TS410"
  | "TS422"
  | "NETWORK"
  | "UNKNOWN";

export class AppError extends Error {
  code: AppErrorCode;
  detail?: string;
  constructor(code: AppErrorCode, message: string, detail?: string) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

const FRIENDLY: Record<AppErrorCode, string> = {
  TS401: "Your session expired. Rejoin the trip to continue.",
  TS403: "Only the trip admin can do that.",
  TS404: "We couldn't find that. It may have been deleted.",
  TS409: "Someone else changed this while you were editing.",
  TS410: "This trip is closed.",
  TS422: "That doesn't look right. Check the details and try again.",
  NETWORK: "Couldn't reach the server. Check your connection and try again.",
  UNKNOWN: "Something went wrong. Please try again.",
};

interface PgLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const e = (err ?? {}) as PgLikeError;
  const code = e.code ?? "";
  if (/^TS4\d\d$/.test(code)) {
    const c = code as AppErrorCode;
    // 403 and 422 carry a specific, human-written message from the database.
    const useDbMessage = (c === "TS422" || c === "TS403") && e.message;
    return new AppError(c, useDbMessage ? e.message! : FRIENDLY[c], e.message);
  }
  const msg = e.message ?? String(err);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return new AppError("NETWORK", FRIENDLY.NETWORK, msg);
  }
  if (code === "42501" || code === "PGRST301") {
    return new AppError("TS403", "You don't have access to do that.", msg);
  }
  return new AppError("UNKNOWN", FRIENDLY.UNKNOWN, msg);
}

export function errorMessage(err: unknown): string {
  return toAppError(err).message;
}
