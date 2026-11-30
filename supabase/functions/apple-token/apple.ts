// Sign in with Apple, server side: the client secret JWT plus the token and
// revoke endpoints. Copied verbatim into apple-token/ and delete-account/
// (each function deploys on its own); keep the two copies identical.
//
// Secrets: APPLE_SIGNIN_KEY_P8 (the .p8 file's contents, a "Sign in with
// Apple" key), APPLE_SIGNIN_KEY_ID. Without them appleConfigured() is false
// and callers skip Apple entirely.

const TEAM_ID = "JZS9N2HAC8";
// Native ID tokens are issued to the bundle id, so that is the client id.
export const APPLE_CLIENT_ID = "community.pif.pif";
const APPLE = "https://appleid.apple.com";

export function appleConfigured(): boolean {
  return !!Deno.env.get("APPLE_SIGNIN_KEY_P8") && !!Deno.env.get("APPLE_SIGNIN_KEY_ID");
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlJson = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

/** ES256 JWT Apple accepts as client_secret (valid 5 minutes). */
async function clientSecret(): Promise<string> {
  const pem = Deno.env.get("APPLE_SIGNIN_KEY_P8")!;
  const der = Uint8Array.from(
    atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const input =
    b64urlJson({ alg: "ES256", kid: Deno.env.get("APPLE_SIGNIN_KEY_ID")! }) +
    "." +
    b64urlJson({ iss: TEAM_ID, iat: now, exp: now + 300, aud: APPLE, sub: APPLE_CLIENT_ID });
  // WebCrypto's ECDSA signature is already JOSE's raw r||s form.
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input)),
  );
  return `${input}.${b64url(sig)}`;
}

async function post(path: string, fields: Record<string, string>): Promise<Response> {
  return fetch(`${APPLE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: APPLE_CLIENT_ID, client_secret: await clientSecret(), ...fields }),
  });
}

/**
 * Exchanges the one-time authorization code from the sign-in sheet for a
 * refresh token. Returns Apple's user id (`sub` of the returned id_token)
 * with it, so the caller can check it belongs to the signed-in account.
 */
export async function exchangeCode(code: string): Promise<{ refreshToken: string; sub: string }> {
  const res = await post("/auth/token", { code, grant_type: "authorization_code" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.refresh_token || !body.id_token) {
    throw new Error(`apple token exchange failed: ${res.status} ${body.error ?? ""}`.trim());
  }
  // Came straight from Apple over TLS, so the payload needs no signature check.
  const payload = JSON.parse(
    atob(String(body.id_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
  );
  return { refreshToken: body.refresh_token, sub: String(payload.sub ?? "") };
}

/** Revokes a refresh token; Apple answers 200 with an empty body. */
export async function revokeRefreshToken(token: string): Promise<void> {
  const res = await post("/auth/revoke", { token, token_type_hint: "refresh_token" });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`apple revoke failed: ${res.status} ${text}`.trim());
  }
}
