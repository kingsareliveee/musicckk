/**
 * Shared auth error formatting helper.
 * Detects network / DNS / connectivity failures (e.g. blocked *.supabase.co)
 * and maps them to a clear user-facing message.
 */

export const NETWORK_ERROR_MESSAGE = "Can't reach the server, please try again";
export const GUEST_MODE_KEY = "musick-guest-mode";

export function isNetworkAuthError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (!err || typeof err !== "object") return false;

  const anyErr = err as {
    name?: string;
    message?: string;
    status?: number;
    code?: string;
  };

  const name = (anyErr.name || "").toLowerCase();
  const message = (anyErr.message || "").toLowerCase();

  if (name === "authretryablefetcherror") return true;
  if (anyErr.status === 0) return true;

  return (
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("network request failed") ||
    message.includes("load failed") ||
    message.includes("err_name_not_resolved") ||
    message.includes("name_not_resolved") ||
    message.includes("connection") ||
    message.includes("timed out") ||
    message.includes("timeout") ||
    message.includes("fetch")
  );
}

export function formatAuthError(err: unknown, fallback = "An error occurred"): string {
  if (isNetworkAuthError(err)) {
    return NETWORK_ERROR_MESSAGE;
  }
  if (err && typeof err === "object" && "message" in err) {
    const msg = String((err as { message?: unknown }).message || "").trim();
    if (msg) return msg;
  }
  return fallback;
}
