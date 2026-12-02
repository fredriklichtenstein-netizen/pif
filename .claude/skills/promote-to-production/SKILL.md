---
name: promote-to-production
description: The PIF staging-to-production workflow — implement on the `staging` branch, push (GitHub Actions deploys it to staging.pif.today on Cloudflare Pages), get the user's explicit confirmation from testing there, then cherry-pick (never merge) onto `main` and push, which deploys production to pif.today via GitHub Actions → Cloudflare Pages. Use this whenever making or shipping a code change to the PIF app, when the user says things like "push this to staging", "ship it", "promote to production", "deploy this", or when they confirm a staging test passed ("looks good", "confirmed", "that's fixed", "works now") after a staging fix — that confirmation is the trigger to start the promotion half of this skill. Also covers required live-bundle verification, which has caught real silent failures on this project.
---

# PIF staging → production promotion

## Why this exists

Real incidents on this project, all documented in `CLAUDE.md`, motivate every non-obvious step:

1. **A confirmed local fix did nothing on staging** because it was never committed/pushed — the
   staging deploy only sees pushed commits.
2. **Cherry-pick, never merge.** Since 2026-10-27 `main` and `staging` carry identical code (the
   Supabase project is chosen by `VITE_SUPABASE_*` env vars, set by the staging workflow; no
   variables = production). Cherry-picking still keeps unconfirmed staging experiments off `main`.
   The two branches have no shared history, so **name commits explicitly** — a path-filtered
   `git log main..staging -- <path>` lists years of unrelated staging commits.
3. **Pushing `main` deploys production** (since 2026-10-27; Lovable was retired in H6). There is
   no manual publish step — so never push `main` before the user has confirmed on staging.

## Known targets

| Environment | Branch | Git remote(s) | Deployed by | Live domain |
|---|---|---|---|---|
| Staging | `staging` | `origin` | GitHub Actions `deploy-staging.yml` in `pif` → Cloudflare Pages `pif-staging` | `https://staging.pif.today/` |
| Production | `main` | `origin` | GitHub Actions `deploy-production.yml` in `pif` → Cloudflare Pages `pif` | `https://pif.today/` |

Everything lives in one repo, `fredriklichtenstein-netizen/pif` (the old `pif-staging` repo is
archived). Share-link Worker changes (`workers/share`) deploy
separately: staging automatically, production only via manual dispatch (see CLAUDE.md).

## Procedure

### 1. Implement on staging

Work happens on the `staging` branch. Commit with a real message.

### 2. Push staging

```bash
git fetch origin staging
git log --oneline HEAD..origin/staging   # should be empty; if not, merge first, never force-push
git push origin staging
```

### 3. Watch the staging deploy and verify it

```bash
gh run list -R fredriklichtenstein-netizen/pif -w "Deploy staging (Cloudflare Pages)" -L 1
gh run watch <run-id> -R fredriklichtenstein-netizen/pif --exit-status
curl -s https://staging.pif.today/version.json   # builtAt should be just now
```

The workflow typechecks, builds the exact pushed commit with the staging variables, and refuses to
deploy if the bundle doesn't reference the staging Supabase project. A green run means
`staging.pif.today` serves that commit (about a minute after push). For a specific change, grep the
live bundle for a marker string as in the **verify-deploy** skill.

### 4. Get the user's explicit confirmation

Ask the user to test the specific change on `https://staging.pif.today`. Don't proceed on your own
judgment that the fix "looks right" — the bundle check proves the code shipped, not that it behaves
correctly. Wait for a real confirmation ("confirmed", "works now", "looks good") before step 5.

### 5. Cherry-pick onto main — never merge

```bash
git checkout main
git pull --ff-only origin main
git cherry-pick <staging-commit-sha> [...]     # explicit SHAs, oldest first
git diff main staging --stat                    # expect only public/sitemap.xml
```

Before pushing: `bunx tsc --noEmit -p tsconfig.app.json` and `bunx vitest run`.

A DB migration is promoted separately and directly against production
(`mcp__claude_ai_Supabase__apply_migration` / `execute_sql`), not through this cherry-pick — see
`CLAUDE.md`'s "Staging environment" section for the idempotency requirements. Edge functions are
deployed separately too (`deploy_edge_function` per project).

### 6. Push main (this deploys production)

Per-user standing authorization: once the user has confirmed the staging fix, deploying production
does not need a separate ask each time.

1. Record a baseline: `curl -s https://pif.today/version.json`. Check what the push will ship —
   everything on `main` since that `builtAt`, not just your commits.
2. `git push origin main`.
3. Watch the run:
   ```bash
   gh run list -R fredriklichtenstein-netizen/pif -w "Deploy production (Cloudflare Pages)" -L 1
   gh run watch <run-id> -R fredriklichtenstein-netizen/pif --exit-status
   ```
   The workflow typechecks, builds with no `VITE_SUPABASE_*` (= production), and its guard refuses
   to deploy if the bundle lacks the production ref or contains the staging ref /
   `share-staging.pif.today`. A red run means production is unchanged — read `--log-failed`.

### 7. Verify production is actually live

`curl -s https://pif.today/version.json` — `builtAt` should be the run's build time. For a specific
change, use the **verify-deploy** skill to find a marker string in the served bundle (or confirm a
removed string is gone from every chunk). Rollback: `gh run rerun` an older green run, or
`git revert` + push.

### 8. Update Trello

Move the relevant card to Done (or the appropriate list) and leave a short comment noting what
shipped and the production commit SHA. If the Trello MCP is unreachable, say so and keep a list of
pending card updates to post once it's back.

### 9. Evaluate whether it's worth a feature announcement

If the user agrees to announce it, follow the **feature-announcement** skill (texts, one image per
feature for the email, test send to Fredrik, approval, then the batch INSERT).

If what just shipped is a significant, user-visible feature — not a small copy/UX tweak or bug fix —
proactively evaluate and report back whether it's worth announcing to users. Don't wait to be
asked, and don't just pose a bare yes/no question: give a short recommendation (worth announcing /
not, and why) covering both channels:

- **Popup**: `feature_announcements` table + `src/components/announcements/AnnouncementModal.tsx`.
- **Email**: `notify_feature_announcement()` → `send-notification-email` edge function's
  `feature_announcement_broadcast` mode (sends to every profile sequentially in one process — never
  loop `net.http_post` per recipient; see `CLAUDE.md`'s pg_net throttling incident).

Verify both mechanisms still exist and match this description before relying on it — things drift.
If the user confirms wording, authoring is direct: insert into `feature_announcements` (bilingual
`title_sv`/`title_en`/`body_sv`/`body_en`) via `execute_sql` against production. **One row per
feature, all with the same `published_at`, in one INSERT** — the popup shows them as a carousel
and the email goes out once, listing them all (see CLAUDE.md, "Feature announcements"). Each line
of a body is one paragraph. The email is sent by the AFTER INSERT trigger, so the INSERT itself
emails everyone. No admin UI exists for either. Watch out for the backfilled-
watermark trap documented in `CLAUDE.md` if the announcement was authored before this promotion —
`last_seen_announcement_at` defaults can silently hide it from existing users.

### 10. Final step: triage the board's Inbox column

Always the last step of every promotion, unprompted. Check the **Inbox list on the PIF Backlog
board** (https://trello.com/b/Fs4TDO6L), not Trello's personal Inbox. `mcp__trello__trelloReadInbox`
reads that other, unrelated quick-capture surface and has reported "empty" while real cards sat in
the board's Inbox column, so never use it for this.

Read the column with `mcp__trello__trelloReadCard`, action `list_by_list`, listId
`ari:cloud:trello::list/workspace/6233259b075d4b61607d4269/6a789ba356a85081c2421fec` (if that fails,
find the list named "Inbox" via `trelloReadList` `list_by_board`). For each card: judge bug vs.
feature vs. polish and rough size, move it to Up Next if urgent or high-value, otherwise Backlog,
and say what you found in the report to the user — including when the column is empty. Flag
anything too vague to act on rather than filing it silently.
