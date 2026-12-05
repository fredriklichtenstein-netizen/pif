/**
 * Which sign-in method was last used on this device (Trello #137), so the
 * sign-in screen can mark it "Senast använd". Device-local only: it says
 * nothing about the account and is never sent anywhere.
 */
export type SignInMethod = "email" | "google" | "apple";

const KEY = "pif:last_sign_in_method";
const METHODS: SignInMethod[] = ["email", "google", "apple"];

export function getLastSignInMethod(): SignInMethod | null {
  try {
    const v = localStorage.getItem(KEY);
    return METHODS.includes(v as SignInMethod) ? (v as SignInMethod) : null;
  } catch {
    return null;
  }
}

export function setLastSignInMethod(method: SignInMethod): void {
  try {
    localStorage.setItem(KEY, method);
  } catch {
    // Private mode / storage full: the badge is a nicety, never an error.
  }
}

/**
 * Works out how the current session signed in, from its access token's `amr`
 * claim: "password" → email; "oauth" (Google/Apple ID tokens too) → the
 * account's one social provider. Anything else (sign-up/recovery links), or
 * an account with both Google and Apple, gives null.
 */
export function methodFromSession(session: {
  access_token?: string;
  user?: { app_metadata?: { providers?: unknown } };
} | null): SignInMethod | null {
  if (!session?.access_token) return null;
  let amr: Array<{ method?: string; timestamp?: number }> = [];
  try {
    const part = session.access_token.split(".")[1] ?? "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    amr = JSON.parse(json).amr ?? [];
  } catch {
    return null;
  }
  // Newest authentication first.
  const latest = [...amr].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))[0]?.method;
  if (latest === "password") return "email";
  if (latest === "oauth") {
    const providers = Array.isArray(session.user?.app_metadata?.providers)
      ? (session.user!.app_metadata!.providers as string[])
      : [];
    const social = providers.filter((p): p is SignInMethod => p === "google" || p === "apple");
    return social.length === 1 ? social[0] : null;
  }
  return null;
}
