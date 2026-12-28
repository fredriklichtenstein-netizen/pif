// AI photo checks with Claude (Trello D1 + D2). verify_jwt off; the caller's
// session is checked here.
//
//   { mode: "post", imageUrls: [...up to 6], itemType: "offer"|"request", lang }
//     -> { title, description, category, condition }   (D1, suggestions only)
//     (a single `imageUrl` is still accepted)
//   { mode: "avatar", imageBase64, mediaType, lang }
//     -> { flagged, reason }                            (D2, a nudge only)
//
// Every call is logged in ai_image_checks (server-only): rate limit, and the
// record keep_flagged_profile_photo() needs. The photo itself is not stored.
// Secret: ANTHROPIC_API_KEY. Optional: ANTHROPIC_MODEL.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const MODEL = Deno.env.get("ANTHROPIC_MODEL") || "claude-opus-5-6";
const PER_HOUR = 40;
const TITLE_MAX = 50;
const MAX_POST_IMAGES = 6;

const CATEGORIES = [
  "mixed", "mixed_kids", "kids", "kids_clothing", "books", "bicycle", "electronics",
  "vehicles", "hobby", "home_garden", "pets", "household", "health", "inredning", "art",
  "clothing", "kitchen", "toys", "food", "music", "furniture", "samlarobjekt", "shoes",
  "skonhet_parfym", "smycken_accessoarer", "games", "sports", "garden", "tools", "other",
];
const OFFER_CONDITIONS = ["new", "like_new", "very_good", "good", "acceptable", "poor"];
const REQUEST_CONDITIONS = ["any", "good", "new"];
const MEDIA_TYPES = ["image/webp", "image/jpeg", "image/png"] as const;

function clipTitle(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim().replace(/[.!]+$/, "");
  if (t.length <= TITLE_MAX) return t;
  const cut = t.slice(0, TITLE_MAX);
  const space = cut.lastIndexOf(" ");
  return (space > 20 ? cut.slice(0, space) : cut).trim();
}

function postPrompt(itemType: "offer" | "request", lang: "sv" | "en", count: number): string {
  const language = lang === "sv" ? "Swedish" : "English";
  const what = itemType === "offer"
    ? "Someone is giving this item away for free to a neighbour. Describe what the photo shows."
    : "Someone is asking neighbours for an item like this one (a wish). The photo is an example of what they want.";
  return [
    "You help people write a short post for PIF, a neighbourhood app where things are given away for free.",
    what,
    count > 1
      ? `There are ${count} photos of the same item (or set of items), e.g. from different angles or showing a label. Use all of them.`
      : "",
    `Write in ${language}, in a plain and friendly tone.`,
    `title: what the item is, at most ${TITLE_MAX} characters, no trailing full stop, e.g. "Barnvagn Emmaljunga" or "IKEA-hylla Billy, vit".`,
    "description: one to three short sentences about the item: what it is, colour, size, material, brand if visible, anything worth knowing. No sales talk, no prices.",
    "Only describe what the photos show. Never mention what they don't show or what can't be told from them (whether it works, its size, whether it's printed or digital, what the photos are, and so on): the poster fills that in.",
    "Never mention people, faces, addresses, house numbers, licence plates or anything else in the photo that could identify someone or where they live.",
    "category: the best match from the list. condition: your best guess from what is visible (it goes in its own field, so don't discuss it in the description unless wear or damage is visible).",
    "If the photo shows no clear item, still give your best short guess.",
  ].filter(Boolean).join("\n");
}

function avatarPrompt(lang: "sv" | "en"): string {
  const language = lang === "sv" ? "Swedish" : "English";
  return [
    "This photo is about to become someone's profile picture in PIF, a neighbourhood app where neighbours meet to hand over things.",
    "Neighbours should be able to recognise the person they meet, so a profile picture should be a real photo where a person is clearly visible.",
    "is_photo_of_person: true if it is a real photo (not a drawing, logo, meme, object, animal or landscape) where at least one person's face is visible.",
    "inappropriate: true only for nudity, violence, hate symbols or similar.",
    `reason: one short, kind sentence in ${language} addressed to the user ("du"/"you") saying what the picture seems to show. Don't guess who the person is, their age or anything about their body.`,
  ].join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json(503, { error: "not_configured" });

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json(401, { error: "unauthorized" });
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: userData, error: userErr } = await admin.auth.getUser(authHeader.slice(7));
  const userId = userData?.user?.id;
  if (userErr || !userId) return json(401, { error: "unauthorized" });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "bad_request" });
  }
  const mode = body.mode === "avatar" ? "avatar" : body.mode === "post" ? "post" : null;
  if (!mode) return json(400, { error: "bad_mode" });
  const lang: "sv" | "en" = body.lang === "en" ? "en" : "sv";

  // Rate limit per user.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin
    .from("ai_image_checks")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if ((count ?? 0) >= PER_HOUR) return json(429, { error: "rate_limited" });

  let images: Anthropic.ImageBlockParam[];
  let itemType: "offer" | "request" = "offer";
  if (mode === "post") {
    itemType = body.itemType === "request" ? "request" : "offer";
    const list = Array.isArray(body.imageUrls) ? body.imageUrls : [body.imageUrl];
    const raws = list.filter((u): u is string => typeof u === "string").slice(0, MAX_POST_IMAGES);
    if (raws.length === 0) return json(400, { error: "bad_image" });
    const host = new URL(supabaseUrl).hostname;
    images = [];
    for (const raw of raws) {
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        return json(400, { error: "bad_image" });
      }
      // Only our own public post photos.
      if (
        raw.length > 2048 ||
        url.protocol !== "https:" ||
        url.hostname !== host ||
        !url.pathname.startsWith("/storage/v1/object/public/post-images/")
      ) {
        return json(400, { error: "bad_image" });
      }
      images.push({ type: "image", source: { type: "url", url: url.toString() } });
    }
  } else {
    const data = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
    const mediaType = MEDIA_TYPES.find((m) => m === body.mediaType);
    if (!data || !mediaType || data.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) {
      return json(400, { error: "bad_image" });
    }
    images = [{ type: "image", source: { type: "base64", media_type: mediaType, data } }];
  }

  const schema = mode === "post"
    ? {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        category: { type: "string", enum: CATEGORIES },
        condition: { type: "string", enum: itemType === "offer" ? OFFER_CONDITIONS : REQUEST_CONDITIONS },
      },
      required: ["title", "description", "category", "condition"],
      additionalProperties: false,
    }
    : {
      type: "object",
      properties: {
        is_photo_of_person: { type: "boolean" },
        inappropriate: { type: "boolean" },
        reason: { type: "string" },
      },
      required: ["is_photo_of_person", "inappropriate", "reason"],
      additionalProperties: false,
    };

  const client = new Anthropic({ apiKey, timeout: 45_000, maxRetries: 1 });
  let parsed: Record<string, unknown>;
  try {
    // deno-lint-ignore no-explicit-any
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      system: mode === "post" ? postPrompt(itemType, lang, images.length) : avatarPrompt(lang),
      messages: [{
        role: "user",
        content: [...images, { type: "text", text: images.length > 1 ? "Here are the photos." : "Here is the photo." }],
      }],
    } as any);
    if (response.stop_reason !== "end_turn") {
      console.warn("analyze-image: stop_reason", response.stop_reason, response.stop_details ?? "");
      return json(502, { error: "no_result" });
    }
    const text = response.content.find((b) => b.type === "text");
    parsed = JSON.parse(text && "text" in text ? text.text : "");
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json(429, { error: "busy" });
    if (err instanceof Anthropic.BadRequestError) {
      console.error("analyze-image: bad request", err.message);
      return json(400, { error: "bad_image" });
    }
    console.error("analyze-image: failed", err instanceof Error ? err.message : err);
    return json(502, { error: "no_result" });
  }

  if (mode === "post") {
    const result = {
      title: clipTitle(String(parsed.title ?? "")),
      description: String(parsed.description ?? "").trim().slice(0, 1000),
      category: CATEGORIES.includes(String(parsed.category)) ? String(parsed.category) : "other",
      condition: String(parsed.condition ?? ""),
    };
    await admin.from("ai_image_checks").insert({ user_id: userId, kind: "post" });
    return json(200, result);
  }

  const flagged = parsed.is_photo_of_person !== true || parsed.inappropriate === true;
  const reason = String(parsed.reason ?? "").trim().slice(0, 300);
  await admin.from("ai_image_checks").insert({
    user_id: userId,
    kind: "avatar",
    flagged,
    reason: flagged ? reason : null,
  });
  return json(200, { flagged, reason: flagged ? reason : "" });
});
