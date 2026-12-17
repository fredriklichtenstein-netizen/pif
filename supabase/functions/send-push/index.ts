import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Sends a push notification to every registered phone of one user (Trello
// G3.5). Called from Postgres by public._trigger_push() via pg_net, with the
// same x-internal-secret as send-notification-email. The database has
// already checked the user's push preference.
//
// iOS goes straight to APNs with a token-based (.p8) key:
//   APNS_KEY_P8  - the whole .p8 file (PEM, "-----BEGIN PRIVATE KEY-----" ...)
//   APNS_KEY_ID  - the key's 10-character id from Apple Developer -> Keys
//   APNS_TEAM_ID - optional, defaults to PIF App AB's team
//   APNS_TOPIC   - optional, defaults to the app's bundle id
// Without the key the function answers 200 { skipped } and sends nothing.
//
// Xcode builds get sandbox tokens; TestFlight / App Store builds get
// production ones. A token rejected by one APNs environment is retried on the
// other, and the stored environment is corrected. Dead tokens are deleted.
//
// Android goes through Firebase Cloud Messaging (HTTP v1) with a service
// account of Firebase project "PIF App" (pif-app-490223):
//   FCM_SERVICE_ACCOUNT - the whole service-account JSON file (Firebase ->
//                         Project settings -> Service accounts -> Generate key)
// Without it Android devices are skipped. Tokens FCM reports as unregistered
// are deleted.

const APNS_HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;
type ApnsEnv = keyof typeof APNS_HOSTS;

// App icon badge (Trello #162): each push carries the user's unread total
// (public._app_badge_count, the same sum as the Inbox badge). Only builds that
// also clear the badge in the app get it, or the number would never go away.
const BADGE_MIN_BUILD = { ios: 9, android: 40 } as const;

function buildNumber(appVersion: string | null): number {
  const m = /\((\d+)\)\s*$/.exec(appVersion ?? "");
  return m ? Number(m[1]) : 0;
}

function wantsBadge(d: { platform: string; app_version: string | null }): boolean {
  const min = BADGE_MIN_BUILD[d.platform as keyof typeof BADGE_MIN_BUILD];
  return min !== undefined && buildNumber(d.app_version) >= min;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let cachedJwt: { token: string; issuedAt: number } | null = null;

async function apnsJwt(keyP8: string, keyId: string, teamId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  // Apple wants the token refreshed at most every 60 min and at least every 20.
  if (cachedJwt && now - cachedJwt.issuedAt < 40 * 60) return cachedJwt.token;

  const pem = keyP8.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: "ES256", kid: keyId })));
  const claims = b64url(enc.encode(JSON.stringify({ iss: teamId, iat: now })));
  const signingInput = `${header}.${claims}`;
  // WebCrypto returns the raw r||s signature JWS expects.
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(signingInput)),
  );
  const token = `${signingInput}.${b64url(sig)}`;
  cachedJwt = { token, issuedAt: now };
  return token;
}

// ---- FCM (Android) -------------------------------------------------------

type ServiceAccount = { client_email: string; private_key: string; project_id: string };
let cachedFcm: { token: string; expiresAt: number } | null = null;

function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw);
    if (sa?.client_email && sa?.private_key && sa?.project_id) return sa as ServiceAccount;
  } catch {
    // fall through
  }
  console.error("send-push: FCM_SERVICE_ACCOUNT is not a valid service-account JSON");
  return null;
}

async function fcmAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedFcm && cachedFcm.expiresAt - 300 > now) return cachedFcm.token;

  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64url(
    enc.encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const signingInput = `${header}.${claims}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(signingInput)),
  );
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${signingInput}.${b64url(sig)}`,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.access_token) {
    throw new Error(`FCM token exchange failed: ${res.status} ${body?.error ?? ""}`);
  }
  cachedFcm = { token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) };
  return body.access_token;
}

async function sendFcm(
  sa: ServiceAccount,
  accessToken: string,
  deviceToken: string,
  title: string,
  text: string,
  url: string,
  badge: number | null,
): Promise<{ status: number; errorCode?: string }> {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title, body: text },
          data: { url },
          android: {
            priority: "high",
            ...(badge !== null ? { notification: { notification_count: badge } } : {}),
          },
        },
      }),
    },
  );
  if (res.ok) {
    await res.body?.cancel();
    return { status: res.status };
  }
  const body = await res.json().catch(() => ({}));
  const details = (body?.error?.details ?? []) as Array<{ errorCode?: string }>;
  const errorCode = details.find((d) => d?.errorCode)?.errorCode ?? body?.error?.status;
  return { status: res.status, errorCode };
}

// ---- APNs (iOS) ---------------------------------------------------------

async function sendApns(
  env: ApnsEnv,
  deviceToken: string,
  jwt: string,
  topic: string,
  payload: unknown,
): Promise<{ status: number; reason?: string }> {
  const res = await fetch(`${APNS_HOSTS[env]}/3/device/${deviceToken}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${jwt}`,
      "apns-topic": topic,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    await res.body?.cancel();
    return { status: res.status };
  }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, reason: body?.reason };
}

serve(async (req) => {
  const internalSecret = Deno.env.get("INTERNAL_FUNCTION_SECRET");
  if (!internalSecret || req.headers.get("x-internal-secret") !== internalSecret) {
    return json(401, { error: "Unauthorized" });
  }

  const keyP8 = Deno.env.get("APNS_KEY_P8");
  // Trim: a pasted secret easily picks up a trailing space or newline, and
  // APNs then answers 403 InvalidProviderToken.
  const keyId = Deno.env.get("APNS_KEY_ID")?.trim();
  const teamId = Deno.env.get("APNS_TEAM_ID")?.trim() || "JZS9N2HAC8";
  const topic = Deno.env.get("APNS_TOPIC")?.trim() || "community.pif.pif";

  try {
    const body = await req.json().catch(() => ({}));
    const userId = typeof body.userId === "string" ? body.userId : "";
    const text = typeof body.body === "string" ? body.body.slice(0, 240) : "";
    const title = typeof body.title === "string" && body.title.trim() ? body.title.slice(0, 80) : "PIF";
    const url = typeof body.url === "string" && body.url.startsWith("/") ? body.url : "/";
    if (!userId || !text) return json(400, { error: "userId and body are required" });

    const apnsReady = Boolean(keyP8 && keyId);
    const sa = parseServiceAccount(Deno.env.get("FCM_SERVICE_ACCOUNT"));
    if (!apnsReady && !sa) {
      console.log("send-push: neither APNs nor FCM configured, skipping");
      return json(200, { skipped: "push_not_configured" });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const { data: devices, error } = await admin
      .from("push_devices")
      .select("id, token, platform, environment, app_version")
      .eq("user_id", userId);
    if (error) throw error;

    let badge: number | null = null;
    if ((devices ?? []).some(wantsBadge)) {
      const { data: n, error: badgeError } = await admin.rpc("_app_badge_count", { p_user_id: userId });
      if (badgeError) console.error("send-push: badge count failed:", badgeError.message);
      else if (typeof n === "number") badge = Math.max(0, n);
    }

    const payload = {
      aps: { alert: { title, body: text }, sound: "default" },
      url,
    };
    const badgePayload = badge === null ? payload : { ...payload, aps: { ...payload.aps, badge } };

    let sent = 0;
    let removed = 0;
    let jwt: string | null = null;
    let fcmToken: string | null = null;
    for (const d of devices ?? []) {
      if (d.platform === "android") {
        if (!sa) continue;
        try {
          fcmToken ??= await fcmAccessToken(sa);
        } catch (e) {
          console.error("send-push:", e instanceof Error ? e.message : e);
          continue;
        }
        const r = await sendFcm(sa, fcmToken, d.token, title, text, url, wantsBadge(d) ? badge : null);
        if (r.status === 200) {
          sent++;
        } else if (r.errorCode === "UNREGISTERED" || (r.status === 400 && r.errorCode === "INVALID_ARGUMENT")) {
          await admin.from("push_devices").delete().eq("id", d.id);
          removed++;
        } else {
          console.error(`send-push: FCM ${r.status} ${r.errorCode ?? ""} for device ${d.id}`);
        }
        continue;
      }
      if (d.platform !== "ios" || !apnsReady) continue;
      jwt ??= await apnsJwt(keyP8!, keyId!, teamId);
      const first: ApnsEnv = d.environment === "sandbox" ? "sandbox" : "production";
      let env = first;
      const p = wantsBadge(d) ? badgePayload : payload;
      let r = await sendApns(env, d.token, jwt, topic, p);
      if (r.status === 400 && r.reason === "BadDeviceToken") {
        env = first === "production" ? "sandbox" : "production";
        r = await sendApns(env, d.token, jwt, topic, p);
        if (r.status === 200) {
          await admin.from("push_devices").update({ environment: env }).eq("id", d.id);
        }
      }
      if (r.status === 200) {
        sent++;
      } else if (r.status === 410 || r.reason === "BadDeviceToken" || r.reason === "Unregistered") {
        await admin.from("push_devices").delete().eq("id", d.id);
        removed++;
      } else {
        console.error(`send-push: APNs ${env} ${r.status} ${r.reason ?? ""} for device ${d.id}`);
        if (r.reason === "InvalidProviderToken") {
          // Shape only, never the values: lets a wrong paste be told apart from a wrong key.
          console.error(
            `send-push: key id is ${keyId!.length} chars, ${/^[A-Z0-9]{10}$/.test(keyId!) ? "well-formed" : "MALFORMED"}; ` +
              `team id ${/^[A-Z0-9]{10}$/.test(teamId) ? "well-formed" : "MALFORMED"}; ` +
              `p8 ${keyP8!.includes("BEGIN PRIVATE KEY") ? "has" : "LACKS"} a PEM header`,
          );
        }
      }
    }

    return json(200, { sent, removed });
  } catch (e) {
    console.error("send-push failed:", e instanceof Error ? e.message : e);
    return json(500, { error: "send failed" });
  }
});
