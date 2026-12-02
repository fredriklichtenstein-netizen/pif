---
name: feature-announcement
description: Write and send a PIF feature announcement (in-app popup + email to every user), always with an illustrative image per feature in the email. Use when a shipped feature is worth announcing, when the user says "announce this", "skriv en nyhet", "feature announcement", "send a feature email", or after promote-to-production step 9 recommends announcing and the user agrees.
---

# PIF feature announcement

One row in `feature_announcements` per feature. Rows sharing one `published_at` are a batch:
**one** popup carousel (ordered by `id`) and **one** email listing every feature. The rules
behind this are in CLAUDE.md ("Feature announcements") — read that section first.

**The INSERT emails every user.** No draft mode, no undo. Nothing is inserted until Fredrik
has approved the final texts *and* seen the test email with images.

## Hard rules

- **Every feature gets an image in the email** (`image_url_sv` / `image_url_en`). The
  2026-12-01 batch (search, landscape) went out without any. That is why this skill exists
  (Trello #146). The popup doesn't show images. They are for the email only.
- **Never mention the native app** (iPhone/Android/TestFlight/"nästa uppdatering") in titles,
  bodies or images until it is public. Write as if the web app is the only app.
- **No real people in images**: no real names, photos, posts or addresses. Use fictional
  data (first names like Erik/Anna, generic items). Never an exact address. Area names are fine.
- Swedish first, then English. Each `\n` in a body is its own paragraph. Keep bodies short:
  2–3 paragraphs, what changed + where to find it.
- At most 3 features per batch (the popup shows at most the 3 newest unseen ones).

## Procedure

### 1. Draft the texts

Per feature: `title_sv`, `body_sv`, `title_en`, `body_en`, optionally `action_url` (an app
path like `/messages` or `/feed`) + `action_label_sv/en`. Only the first row with an
`action_url` gives the email its button. Look at earlier rows for tone:
`select id, published_at, title_sv, body_sv from feature_announcements order by id desc limit 6`
(production `heurpehcwbhohwklqnir`).

### 2. Make one image per feature (sv + en)

Show the feature itself, cropped tight: one screen or one card, not the whole app. No step
badges, legends or arrows (rejected 2026-11-15). The image goes in the email column: 480 px
wide, rendered at 2x.

**Default method: an HTML mock** in the app's look, rendered with Playwright. It gives
fictional data, exact text in both languages and no device chrome.
- Start from `example-inbox.cjs` in this folder (2026-11-29 inbox image). Copy it to the
  scratchpad, then change the markup and the `T.sv` / `T.en` strings. Copy the real UI strings
  from `src/locales/{sv,en}/*.json` so the image matches the app. Keep the palette (`#00dab0`
  turquoise buttons, `#e6f8f2` background, white card).
- Playwright isn't a repo dependency. Install it once in the scratchpad:
  `cd <scratchpad>/pw && npm i playwright@1.63 && npx playwright install chromium`.
- Render: `NODE_PATH=<scratchpad>/pw/node_modules node .claude/skills/feature-announcement/render.cjs <mock.cjs> <outdir>`
  → `<slug>-sv.png`, `<slug>-en.png` (960 px wide).
- Read both PNGs and check them yourself. Then send them to Fredrik with `SendUserFile`.

**Alternative: a real screenshot from staging** (`scripts/staging-test/login.sh a <dir>`,
Testare A, `[Test]` posts on staging only). Use this when the mock would be too much work, e.g.
the map. Crop to the feature, 960 px wide, no STAGING pill or browser chrome. Never screenshot
production.

### 3. Publish the images

Files go in `public/announcements/<published date>/<slug>-<sv|en>.png`. Commit them on
`staging`, push, then cherry-pick to `main` and push. The email links to
`https://pif.today/announcements/...`, so the image has to be live on production before the
test send. Check with `curl -sI https://pif.today/announcements/<date>/<slug>-sv.png`
(expect `200` and `image/png`). Changed an image after a send? Add `?v=2` to the URL. Mail
clients cache images.

### 4. Test email to Fredrik only

One `net.http_post` per language via `execute_sql` on production. It goes through the single-user
path, not the broadcast:

```sql
with s as (
  select (select decrypted_secret from vault.decrypted_secrets where name='notification_email_function_url') url,
         (select decrypted_secret from vault.decrypted_secrets where name='internal_function_secret') secret
)
select net.http_post(url := s.url,
  headers := jsonb_build_object('Content-Type','application/json','x-internal-secret', s.secret),
  body := jsonb_build_object('type','feature_announcement','userId','<Fredrik profile id>','data', jsonb_build_object(
    'lang','sv','title','<title of the first feature>',
    'sections', jsonb_build_array(
      jsonb_build_object('title','…','body', E'…\n…','image','https://pif.today/announcements/<date>/<slug>-sv.png')),
    'actionUrl','/…','actionLabel','…'))) from s;
```

Repeat with `'lang','en'` and the English texts and images. Fredrik's profile id is the
`profiles.id` of his own account. Look it up, never guess, and never use another user's id.
Check delivery with Resend `list-emails` (status, not just that it sent). Then **ask Fredrik to
approve** the email (texts + images) and the popup texts. Revise and resend until he says yes.

### 5. Insert the batch (only after Fredrik's explicit yes)

One statement, every row, one shared `published_at`. Use `now()` for "send now":

```sql
insert into feature_announcements
  (published_at, title_sv, body_sv, title_en, body_en, action_url, action_label_sv, action_label_en, image_url_sv, image_url_en)
values
  (now(), '…', E'…', '…', E'…', '/feed', 'Öppna flödet', 'Open the feed',
   'https://pif.today/announcements/<date>/<a>-sv.png', 'https://pif.today/announcements/<date>/<a>-en.png'),
  (now(), …);
```

`now()` is the same for every row of one statement. That is what makes it one batch.

- **Send later** (e.g. 08:00 UTC the next morning): a one-off pg_cron job whose command is that
  INSERT with a literal timestamp in place of `now()`, followed by
  `select cron.unschedule('<jobname>')`. Then check `cron.job` that it exists, and
  afterwards check `cron.job_run_details` that it ran.
- A NULL `published_at`, or setting it later with an UPDATE, sends **nothing**. Fixing a row
  without emailing again: CLAUDE.md's `DISABLE TRIGGER trg_notify_feature_announcement` pattern.

### 6. Verify the send

- The broadcast runs for minutes (one send per profile, 120 ms apart), longer than pg_net
  waits, so a pg_net timeout in `net._http_response` is normal. Count instead: Resend
  `list-emails` with the batch's subject. Expect about the number of profiles with
  `email_announcements` on, and look for `delivered` (not `bounced` / `delivery_delayed`).
  Errors are in `send-notification-email`'s logs (`query_logs`, `function_logs`).
- Popup: open pif.today signed in. The carousel shows the new rows.
- Report back: how many were sent, any failures, and the campaign tag (`fa-<date>`), which
  the weekly report and `scripts/campaign-report.ts` count click-throughs by.
