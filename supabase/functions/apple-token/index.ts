// Stores the Sign in with Apple refresh token for the signed-in user, so that
// delete-account can revoke it (App Store guideline 5.1.1(v)). The iOS app
// calls this right after a successful Apple sign-in with the sheet's one-time
// authorization code. verify_jwt on. Body: { code }.
// Answers { ok: true }, or { skipped } when the Apple key secrets are unset or
// the account has no Apple identity. Never blocks sign-in: the app ignores
// the result.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { appleConfigured, exchangeCode } from "./apple.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json(401, { error: "Unauthorized" });

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await admin.auth.getUser(authHeader.slice(7));
    const user = userData?.user;
    if (userErr || !user) return json(401, { error: "Unauthorized" });

    const { code } = await req.json().catch(() => ({}));
    if (typeof code !== "string" || code.length < 10 || code.length > 2000) {
      return json(400, { error: "Missing code" });
    }

    const appleIdentity = user.identities?.find((i) => i.provider === "apple");
    if (!appleIdentity) return json(200, { skipped: "no_apple_identity" });
    if (!appleConfigured()) {
      console.warn("[apple-token] APPLE_SIGNIN_KEY_* not set; token not stored", { user_id: user.id });
      return json(200, { skipped: "not_configured" });
    }

    const { refreshToken, sub } = await exchangeCode(code);
    const expectedSub = String(appleIdentity.identity_data?.sub ?? appleIdentity.id ?? "");
    if (!sub || sub !== expectedSub) {
      console.error("[apple-token] code belongs to another Apple user", { user_id: user.id });
      return json(400, { error: "Apple account mismatch" });
    }

    const { error } = await admin.from("apple_tokens").upsert({
      user_id: user.id,
      apple_sub: sub,
      refresh_token: refreshToken,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`store failed: ${error.message}`);

    console.log("[apple-token] stored", { user_id: user.id });
    return json(200, { ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[apple-token] failed", message);
    return json(500, { error: message });
  }
});
