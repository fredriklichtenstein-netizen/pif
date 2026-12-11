import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// The team inbox (pif.community has MX; pif.today can't receive). Checked
// daily: Apple expects reports to be acted on within 24 hours (guideline 1.2).
const REPORT_TO = "hej@pif.community";
// pif.today is the verified sending domain (same as send-feedback and
// send-notification-email); it can only send, it has no MX record.
const REPORT_FROM = "PIF Anmälningar <reports@pif.today>";
// Replies (the moderation log) must land in the team inbox: reports@pif.today
// can't receive anything.
const REPLY_TO = "hej@pif.community";
// Same secret as send-notification-email: https://pif.today on production,
// https://staging.pif.today on staging.
const APP_URL = (Deno.env.get("APP_URL") ?? "https://pif.today").replace(/\/$/, "");
const IS_STAGING = APP_URL.includes("staging");

// The app sends the reason label in the reporter's language; the email is
// for the team, so English labels are shown in Swedish.
const REASON_SV: Record<string, string> = {
  "inappropriate content": "Olämpligt innehåll",
  "misleading information": "Felaktig information",
  harassment: "Trakasserier",
  other: "Annat",
};

const stockholmTime = (d: Date) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Stockholm",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);

const shortName = (first?: string | null, last?: string | null) =>
  [first, last ? `${last.trim().charAt(0)}.` : ""].filter(Boolean).join(" ");

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const escape = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c] ?? c,
  );

// escape() plus <br> for user-written multi-line text
const escapeMultiline = (s: unknown) => escape(s).replace(/\n/g, "<br>");

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    let userId: string | null = null;
    if (authHeader.startsWith("Bearer ")) {
      try {
        const userClient = createClient(supabaseUrl, anonKey, {
          global: { headers: { Authorization: authHeader } },
        });
        const { data } = await userClient.auth.getUser();
        userId = data.user?.id ?? null;
      } catch (_) {
        // fall through — userId stays null
      }
    }
    if (!userId) {
      return json(401, { error: "Unauthorized" });
    }

    const body = await req.json().catch(() => ({}));
    const itemIdRaw = String(body.itemId ?? "").trim();
    const commentIdRaw = body.commentId ? String(body.commentId).trim() : "";
    const commentText = body.commentText
      ? String(body.commentText).slice(0, 4000)
      : null;
    const reason = String(body.reason ?? "").trim();
    const reasonText = body.reasonText
      ? String(body.reasonText).slice(0, 2000)
      : null;
    const comments = body.comments
      ? String(body.comments).slice(0, 2000)
      : null;
    // Who the report is about (a post's author, a commenter, a chat partner,
    // or a person reported from their profile). Optional for older clients.
    const reportedUserRaw = String(body.reportedUserId ?? "").trim();
    const reportedUserId = /^[0-9a-f-]{36}$/i.test(reportedUserRaw) ? reportedUserRaw : null;

    if ((!itemIdRaw && !reportedUserId) || !reason) {
      return json(400, { error: "Missing itemId/reportedUserId or reason" });
    }

    const admin = createClient(supabaseUrl, serviceKey);

    // Reporter details (best-effort). `profiles` has no full_name/email
    // columns — selecting them makes the whole query error — so the name
    // comes from first_name/last_name and the email from auth.users.
    let reporterName = "Okänd användare";
    let reporterEmail = "";
    try {
      const { data: profile } = await admin
        .from("profiles")
        .select("first_name, last_name")
        .eq("id", userId)
        .maybeSingle();
      if (profile) {
        reporterName =
          [profile.first_name, profile.last_name].filter(Boolean).join(" ") ||
          reporterName;
      }
    } catch (_) {
      // best-effort
    }
    try {
      const { data: authUser } = await admin.auth.admin.getUserById(userId);
      reporterEmail = authUser?.user?.email ?? "";
    } catch (_) {
      // best-effort
    }

    let reportedName = "";
    let reportedEmail = "";
    let earlierReports = 0;
    if (reportedUserId) {
      try {
        const { data: p } = await admin
          .from("profiles")
          .select("first_name, last_name")
          .eq("id", reportedUserId)
          .maybeSingle();
        reportedName = p ? [p.first_name, p.last_name].filter(Boolean).join(" ") : "";
      } catch (_) {
        // best-effort
      }
      try {
        const { data: u } = await admin.auth.admin.getUserById(reportedUserId);
        reportedEmail = u?.user?.email ?? "";
      } catch (_) {
        // best-effort
      }
      try {
        // Counted before this report is stored.
        const { count } = await admin
          .from("reports")
          .select("id", { count: "exact", head: true })
          .eq("reported_user_id", reportedUserId);
        earlierReports = count ?? 0;
      } catch (_) {
        // best-effort
      }
    }

    // What was reported. The app sends a chat message's id as `commentId`
    // (installed builds too), so look it up to tell the two apart. Both ids
    // are bigints from separate sequences and can collide, so a match must
    // also agree on the text (or, without text, the author).
    const itemIdNumForLookup = itemIdRaw && Number.isFinite(Number(itemIdRaw)) ? Number(itemIdRaw) : null;
    let kind: "post" | "comment" | "message" | "user" = itemIdRaw ? "post" : "user";
    // The reported text as stored, so a moderator still sees it after removal.
    let storedText: string | null = null;
    // A reported chat photo (Trello #156): the email shows it through a
    // signed link, the only part of the chat the team sees.
    let reportedImagePath: string | null = null;
    if (commentIdRaw) {
      kind = "comment";
      try {
        const [{ data: c }, { data: m }] = await Promise.all([
          admin.from("comments").select("content, user_id").eq("id", commentIdRaw).maybeSingle(),
          admin.from("messages").select("content, sender_id, image_path").eq("id", commentIdRaw).maybeSingle(),
        ]);
        const fits = (content?: string | null, author?: string | null) =>
          commentText != null ? (content ?? "").slice(0, 4000) === commentText : !!reportedUserId && author === reportedUserId;
        if (m && fits(m.content, m.sender_id) && !(c && fits(c.content, c.user_id))) kind = "message";
        storedText = kind === "message" ? (m?.content ?? null) : (c?.content ?? null);
        if (kind === "message" && m?.image_path) reportedImagePath = m.image_path;
      } catch (_) {
        // best-effort: stays "comment"
      }
    }

    let postTitle = "";
    let postType = "";
    let postAuthor = "";
    if (itemIdNumForLookup != null) {
      try {
        const { data: it } = await admin
          .from("items")
          .select("title, item_type, user_id")
          .eq("id", itemIdNumForLookup)
          .maybeSingle();
        if (it) {
          postTitle = it.title ?? "";
          postType = it.item_type === "request" ? "önskan" : "piff";
          const { data: owner } = await admin
            .from("profiles")
            .select("first_name, last_name")
            .eq("id", it.user_id)
            .maybeSingle();
          postAuthor = owner ? shortName(owner.first_name, owner.last_name) : "";
        }
      } catch (_) {
        // best-effort
      }
    }

    // Persist the report. If this fails we still email so the report isn't lost.
    let insertedId: string | null = null;
    const itemIdNum = itemIdRaw && Number.isFinite(Number(itemIdRaw))
      ? Number(itemIdRaw)
      : null;
    try {
      const { data, error } = await admin
        .from("reports")
        .insert({
          reporter_id: userId,
          item_id: itemIdNum ?? (itemIdRaw || null),
          reported_user_id: reportedUserId,
          reason,
          details: reasonText,
          comments,
          target_kind: kind,
          target_id: kind === "comment" || kind === "message"
            ? (Number.isFinite(Number(commentIdRaw)) ? Number(commentIdRaw) : null)
            : kind === "post" ? itemIdNum : null,
          reported_text: (commentText ?? storedText ?? (kind === "post" ? postTitle : null))?.slice(0, 4000) ?? null,
        })
        .select("id")
        .maybeSingle();
      if (error) {
        console.warn(
          "reports insert failed — proceeding with email only",
          error.message,
        );
      } else {
        insertedId = data?.id ?? null;
      }
    } catch (e) {
      console.warn("reports insert threw — proceeding with email only", e);
    }

    // Send email via Resend (best-effort)
    const resendKey = Deno.env.get("RESEND_API_KEY");
    let emailOk = false;
    if (resendKey) {
      const now = new Date();
      const deadline = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const reasonSv = REASON_SV[reason.toLowerCase()] ?? reason;
      const what = { post: "inlägg", comment: "kommentar", message: "chattmeddelande", user: "profil" }[kind];
      const headline = {
        post: "Ett inlägg har anmälts",
        comment: "En kommentar har anmälts",
        message: "Ett chattmeddelande har anmälts",
        user: "En person har anmälts",
      }[kind];
      const who = reportedName || "okänd användare";
      const subject = `${IS_STAGING ? "[Staging] " : ""}Anmälan: ${
        kind === "user" ? `profilen ${who}` : `${what} av ${who}`
      } – ${reasonSv}`;

      // Straight to the post (and comment) in the feed; a profile report opens
      // the person's posts. A chat isn't readable by the team, so a message
      // report links to the post it belongs to.
      const params = new URLSearchParams();
      if (itemIdRaw) params.set("post", itemIdRaw);
      if (kind === "comment") params.set("comment", commentIdRaw);
      if (kind === "user" && reportedUserId) params.set("user", reportedUserId);
      // With a stored report, the button opens it on the app's Moderering
      // page, where it is handled; without one, the reported place itself.
      const link = insertedId
        ? `${APP_URL}/moderering?report=${insertedId}`
        : `${APP_URL}/feed?${params.toString()}`;
      const linkLabel = insertedId ? "Hantera anmälan i appen" : {
        post: "Öppna inlägget i appen",
        comment: "Öppna kommentaren i appen",
        message: "Öppna inlägget i appen",
        user: "Visa personens inlägg i appen",
      }[kind];

      let imageUrl: string | null = null;
      if (reportedImagePath) {
        const { data: signed, error: signErr } = await admin.storage
          .from("chat-images")
          .createSignedUrl(reportedImagePath, 7 * 24 * 60 * 60);
        if (signErr) console.warn("chat photo link failed", signErr.message);
        imageUrl = signed?.signedUrl ?? null;
      }
      const quotedRaw = kind === "comment" || kind === "message" ? commentText : kind === "post" ? postTitle : null;
      // An image-only message's text is just the placeholder.
      const quoted = imageUrl && quotedRaw === "📷 Bild" ? null : quotedRaw;
      const postLine = itemIdRaw && kind !== "post"
        ? `På inlägget ”${postTitle || itemIdRaw}”${postAuthor ? ` (${postType} av ${postAuthor})` : ""}`
        : kind === "post" && postAuthor
        ? `${postType === "önskan" ? "Önskan" : "Piff"} av ${postAuthor}`
        : "";
      const description = [reasonText, comments].filter(Boolean).join("\n\n");
      const earlier = earlierReports === 0
        ? "inga tidigare anmälningar"
        : earlierReports === 1
        ? "1 tidigare anmälan"
        : `${earlierReports} tidigare anmälningar`;
      const ids = [
        insertedId && `Anmälan-ID ${insertedId}`,
        kind === "comment" && `Kommentar-ID ${commentIdRaw}`,
        kind === "message" && `Meddelande-ID ${commentIdRaw}`,
        itemIdRaw && `Inlägg ${itemIdRaw}`,
        reportedUserId && `Anmäld ${reportedUserId}`,
        `Anmälare ${userId}`,
      ].filter(Boolean) as string[];

      const label = (s: string) =>
        `<div style="font-size:12px;font-weight:600;color:#888;text-transform:uppercase;letter-spacing:.04em">${s}</div>`;
      const personRow = (title: string, name: string, sub: string) =>
        `<tr><td style="padding:8px 0;border-top:1px solid #eee;color:#888;width:42%;vertical-align:top">${title}</td><td style="padding:8px 0;border-top:1px solid #eee">${name}${sub ? `<br><span style="color:#888;font-size:13px">${sub}</span>` : ""}</td></tr>`;

      const html = `<div style="background:#f4f4f5;padding:12px 0;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111">
<div style="max-width:600px;margin:12px auto 40px;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7">
<div style="padding:20px 24px;border-bottom:1px solid #eee"><img src="https://pif.today/pif-logo-long.png" alt="PIF" height="28"></div>
<div style="padding:24px">
<div style="display:inline-block;background:#FFE4EC;color:#B0154A;font-size:12px;font-weight:600;padding:4px 10px;border-radius:999px">Hanteras senast ${escape(stockholmTime(deadline))}</div>
<h1 style="font-size:20px;margin:12px 0 4px">${headline}</h1>
<p style="margin:0 0 20px;color:#555;font-size:14px">Anledning: <strong style="color:#111">${escape(reasonSv)}</strong></p>
${quoted ? `${label("Det anmälda")}<blockquote style="margin:8px 0 6px;padding:12px 14px;background:#f8f8f8;border-left:3px solid #00CC99;border-radius:4px;font-size:15px">${escapeMultiline(quoted)}</blockquote>` : ""}
${imageUrl ? `${label("Bilden i meddelandet")}<p style="margin:8px 0 6px"><a href="${escape(imageUrl)}"><img src="${escape(imageUrl)}" alt="Anmäld bild" width="240" style="max-width:100%;border-radius:6px;border:1px solid #eee"></a></p><p style="margin:0 0 14px;font-size:12px;color:#888">Länken till bilden gäller i 7 dagar. Den syns också på sidan Moderering.</p>` : ""}
${postLine ? `<p style="margin:0 0 20px;font-size:13px;color:#555">${escape(postLine)}</p>` : quoted ? `<div style="height:14px"></div>` : ""}
${description ? `${label("Anmälarens beskrivning")}<p style="margin:8px 0 20px;font-size:14px">${escapeMultiline(description)}</p>` : ""}
<table cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;border-collapse:collapse;margin-bottom:20px">
${reportedUserId ? personRow("Anmäld person", escape(reportedName || "(namn saknas)"), [escape(reportedEmail), earlier].filter(Boolean).join(" · ")) : ""}
${personRow("Anmälare", escape(reporterName), escape(reporterEmail))}
${personRow("Inskickad", escape(stockholmTime(now)), "")}
</table>
<a href="${escape(link)}" style="display:inline-block;background:#00CC99;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${linkLabel}</a>
<div style="margin-top:24px;padding:14px 16px;background:#f8f8f8;border-radius:8px;font-size:13px;color:#444;line-height:1.5">
<strong>Så här hanterar du anmälan</strong> (Apple kräver åtgärd inom 24 h)<br>
1. Läs innehållet ovan och i appen.<br>
2. Bryter det mot villkoren: ta bort kommentaren, dölj meddelandet eller arkivera inlägget (sidan Moderering i appen).<br>
3. Allvarligt eller upprepat: stäng av kontot där, eller radera det.<br>
4. Annars: markera anmälan som hanterad, gärna med en anteckning. Allt loggas i appen.
</div>
</div>
<div style="padding:12px 24px;background:#fafafa;border-top:1px solid #eee;font-size:11px;color:#999">${ids.map(escape).join(" · ")}</div>
</div>
</div>`;

      const text = [
        `Hanteras senast ${stockholmTime(deadline)}`,
        "",
        headline,
        `Anledning: ${reasonSv}`,
        "",
        ...(quoted ? ["Det anmälda:", quoted, ""] : []),
        ...(imageUrl ? ["Bilden i meddelandet (länken gäller i 7 dagar):", imageUrl, ""] : []),
        ...(postLine ? [postLine, ""] : []),
        ...(description ? ["Anmälarens beskrivning:", description, ""] : []),
        ...(reportedUserId
          ? [`Anmäld person: ${reportedName || "(namn saknas)"}${reportedEmail ? `, ${reportedEmail}` : ""} (${earlier})`]
          : []),
        `Anmälare: ${reporterName}${reporterEmail ? `, ${reporterEmail}` : ""}`,
        `Inskickad: ${stockholmTime(now)}`,
        "",
        `${linkLabel}: ${link}`,
        "",
        "Så här hanterar du anmälan (Apple kräver åtgärd inom 24 h):",
        "1. Läs innehållet ovan och i appen.",
        "2. Bryter det mot villkoren: ta bort kommentaren, dölj meddelandet eller arkivera inlägget (sidan Moderering i appen).",
        "3. Allvarligt eller upprepat: stäng av kontot där, eller radera det.",
        "4. Annars: markera anmälan som hanterad, gärna med en anteckning. Allt loggas i appen.",
        "",
        ids.join(" · "),
      ].join("\n");

      try {
        const emailRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: REPORT_FROM,
            to: [REPORT_TO],
            reply_to: REPLY_TO,
            subject,
            html,
            text,
          }),
        });
        emailOk = emailRes.ok;
        if (!emailRes.ok) {
          console.error(
            "Resend email failed",
            emailRes.status,
            await emailRes.text(),
          );
        }
      } catch (e) {
        console.error("Resend request threw", e);
      }
    } else {
      console.warn("RESEND_API_KEY not configured — skipping email");
    }

    // Treat the request as successful as long as either DB or email succeeded.
    if (!insertedId && !emailOk) {
      return json(500, { error: "Failed to record report" });
    }

    return json(200, { ok: true, id: insertedId, emailed: emailOk });
  } catch (error) {
    console.error("send-report error", error);
    return json(500, {
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});
