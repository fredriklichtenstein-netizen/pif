import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { appleConfigured, revokeRefreshToken } from "./apple.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

type BucketPlan = {
  bucket: string;
  prefix: string; // folder to list under
  toPath: (name: string) => string; // full object path for .remove()
};

const PAGE_LIMIT = 1000;
const MAX_PAGES = 20; // safety fuse: up to 20k objects per bucket

async function purgeBucket(
  // `any` avoids a supabase-js v2 generic-variance mismatch between
  // ReturnType<typeof createClient> (defaults to "public"/any) and the
  // parameter's resolved constraint (unknown/never/GenericSchema) under
  // Deno's type checker. Same pragmatic cast used elsewhere in the repo.
  admin: any,
  userId: string,
  plan: BucketPlan,
  warnings: Array<Record<string, unknown>>,
): Promise<number> {
  let removed = 0;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await admin.storage
        .from(plan.bucket)
        .list(plan.prefix, { limit: PAGE_LIMIT, offset: page * PAGE_LIMIT });

      if (error) {
        console.error("[delete-account] list failed", {
          user_id: userId,
          bucket: plan.bucket,
          prefix: plan.prefix,
          error: error.message,
        });
        warnings.push({
          stage: "list",
          user_id: userId,
          bucket: plan.bucket,
          prefix: plan.prefix,
          error: error.message,
        });
        return removed;
      }

      if (!data || data.length === 0) return removed;

      const paths = data
        .filter((entry: any) => entry && entry.name && !entry.name.endsWith("/"))
        .map((entry: any) => plan.toPath(entry.name));

      if (paths.length > 0) {
        const { error: rmErr } = await admin.storage
          .from(plan.bucket)
          .remove(paths);
        if (rmErr) {
          console.error("[delete-account] remove failed", {
            user_id: userId,
            bucket: plan.bucket,
            prefix: plan.prefix,
            paths,
            error: rmErr.message,
          });
          warnings.push({
            stage: "remove",
            user_id: userId,
            bucket: plan.bucket,
            paths,
            error: rmErr.message,
          });
        } else {
          removed += paths.length;
        }
      }

      if (data.length < PAGE_LIMIT) return removed;
    }

    console.error("[delete-account] pagination safety fuse hit", {
      user_id: userId,
      bucket: plan.bucket,
      prefix: plan.prefix,
    });
    warnings.push({
      stage: "pagination_cap",
      user_id: userId,
      bucket: plan.bucket,
      prefix: plan.prefix,
      note: `stopped after ${MAX_PAGES} pages; manual cleanup may be required`,
    });
    return removed;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[delete-account] bucket purge threw", {
      user_id: userId,
      bucket: plan.bucket,
      error: message,
    });
    warnings.push({
      stage: "exception",
      user_id: userId,
      bucket: plan.bucket,
      error: message,
    });
    return removed;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json(401, { error: "Unauthorized" });
    }

    // Verify caller with anon client + user JWT.
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.replace("Bearer ", "");
    // auth.getClaims() does not exist on the supabase-js client at any
    // version; auth.getUser(token) is the documented way to resolve a user
    // from a JWT inside an Edge Function.
    const { data: userData, error: userErr } =
      await userClient.auth.getUser(token);
    if (userErr || !userData?.user?.id) {
      return json(401, { error: "Unauthorized" });
    }
    const userId = userData.user.id;

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const warnings: Array<Record<string, unknown>> = [];

    // Storage cleanup FIRST — if the auth delete later fails, the user still
    // has an account (safe state) rather than an orphaned-files situation.
    const plans: BucketPlan[] = [
      {
        bucket: "profile-photos",
        prefix: userId,
        toPath: (name) => `${userId}/${name}`,
      },
      {
        bucket: "post-images",
        prefix: `images/${userId}`,
        toPath: (name) => `images/${userId}/${name}`,
      },
    ];

    const storageCounts: Record<string, number> = {};
    for (const plan of plans) {
      storageCounts[plan.bucket] = await purgeBucket(
        admin,
        userId,
        plan,
        warnings,
      );
    }

    // Chat photos (Trello #156) sit at <conversation>/<user>/<file>, so they
    // can't be listed by one prefix: the database lists them for us.
    try {
      const { data: chatPaths, error: listErr } = await admin.rpc("_chat_image_paths_of_user", { p_user: userId });
      if (listErr) throw listErr;
      const paths = ((chatPaths ?? []) as unknown[]).map((p) => String(p));
      let removed = 0;
      for (let i = 0; i < paths.length; i += 100) {
        const batch = paths.slice(i, i + 100);
        const { error: rmErr } = await admin.storage.from("chat-images").remove(batch);
        if (rmErr) {
          warnings.push({ step: "chat_images_remove", error: rmErr.message });
        } else {
          removed += batch.length;
        }
      }
      storageCounts["chat-images"] = removed;
    } catch (e) {
      warnings.push({ step: "chat_images_list", error: (e as Error).message });
    }

    // Sign in with Apple: read the stored refresh token now (the row goes
    // with the account) and revoke it once the account is gone, as App Store
    // guideline 5.1.1(v) requires. Never blocks the deletion: a failure is
    // logged ("apple_revoke") for a manual follow-up.
    const hasApple = (userData.user.identities ?? []).some((i: any) => i.provider === "apple");
    let appleToken: string | null = null;
    if (hasApple) {
      const { data: tokenRow, error: tokenErr } = await admin
        .from("apple_tokens")
        .select("refresh_token")
        .eq("user_id", userId)
        .maybeSingle();
      if (tokenErr) {
        warnings.push({ stage: "apple_revoke", user_id: userId, error: tokenErr.message });
      }
      appleToken = tokenRow?.refresh_token ?? null;
      if (!appleToken && !tokenErr) {
        warnings.push({ stage: "apple_revoke", user_id: userId, note: "no stored Apple token" });
      }
    }

    // Now delete the account (cascades DB rows). Deliberately called via
    // userClient (the caller's own JWT), NOT admin/service-role -- so
    // auth.uid() is populated inside delete_own_account() and the function
    // can enforce "only ever delete whoever is really, currently
    // authenticated", regardless of what id is passed. Previously this ran
    // under service_role, so the function had no way to verify who was
    // really asking and trusted p_user_id unconditionally -- safe only
    // because this was the sole caller and it happened to authenticate
    // first. One accidental GRANT, or one future caller that skipped its
    // own auth check, would have reopened total account deletion
    // (Trello A6). Still one request from the client's perspective --
    // storage purge and account deletion both still happen server-side,
    // sequentially, inside this same edge function call.
    const { error: rpcErr } = await userClient.rpc("delete_own_account", {
      p_user_id: userId,
    });
    if (rpcErr) {
      console.error("[delete-account] delete_own_account RPC failed", {
        user_id: userId,
        error: rpcErr.message,
        storage_removed: storageCounts,
        warnings,
      });
      return json(500, {
        error: "Account deletion failed after storage cleanup",
        detail: rpcErr.message,
        storage: storageCounts,
        warnings,
      });
    }

    if (appleToken) {
      if (!appleConfigured()) {
        warnings.push({ stage: "apple_revoke", user_id: userId, note: "APPLE_SIGNIN_KEY_* not set" });
      } else {
        try {
          await revokeRefreshToken(appleToken);
          console.log("[delete-account] apple token revoked", { user_id: userId });
        } catch (err) {
          warnings.push({
            stage: "apple_revoke",
            user_id: userId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    if (warnings.length > 0) {
      console.error("[delete-account] completed with warnings", {
        user_id: userId,
        storage_removed: storageCounts,
        warnings,
      });
    } else {
      console.log("[delete-account] completed", {
        user_id: userId,
        storage_removed: storageCounts,
      });
    }

    return json(200, { ok: true, storage: storageCounts, warnings });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[delete-account] unhandled error", message);
    return json(500, { error: message });
  }
});
