---
name: appstore-screenshots
description: Take PIF's App Store screenshots (iPhone 6.9" and iPad 13") in the iOS simulators, with demo posts on STAGING, then build a contact sheet and clean up. Use before a store release when the user says things like "take new screenshots", "retake the App Store screenshots", "skärmdumpar till App Store", or when the release checklist in appstore/metadata.md needs images for a new version.
---

# App Store screenshots

Decided by Fredrik on 2026-11-28 after the first 2.0.0 round. That round was done on
**production**, which was wrong: real users could see and act on the demo posts. Its profile photo
was also Apple's review-account logo, and the sizes turned out wrong (App Store Connect asked for
other ones). **All of it gets redone** (iPhone and iPad, plus the header and search-result visuals
below), but only once Fredrik says the UI is final, so the shots don't go stale again.

## Hard rules

- **Staging only.** Use the staging build (`community.pif.pif.staging`) and the staging database
  (`epxqddygoarwxmbshvvx`). Never create demo posts, comments or chats on production.
- **Demo people are staging test accounts**, not new "real" accounts:
  - **Anna Karlsson** is *Testare A* (`hej+staging-testare-a@pif.community`). She owns all the posts.
  - A second made-up person is *Testare B* (`hej+staging-testare-b@pif.community`). They show
    interest and write in the chat.
  - Before starting, give each account a Swedish name and an AI-generated portrait (no real
    person's face, no logo). Restore the "Testare A/B" names afterwards, unless Fredrik wants to
    keep them.
- **Nobody's exact address is shown**, as CLAUDE.md says. Posts use the prefilled public spot
  (Sergels torg).
- **Never handle a password.** Sign in with a one-time magic link (see below), or Fredrik signs in.
- **Shots come from the latest build**, i.e. the code that will be submitted, not the last
  TestFlight build.
- Before saving each image, check that it shows no real user's name, photo or post, no unread
  badge, no toast, and no STAGING badge.

## Setup

0. **Check the current size requirements first. They change often.** Open the version page in App
   Store Connect → Product Page Information → App Previews and Screenshots. Read the accepted sizes
   for each display class it lists, and do the same for the Header and Search Results assets. Ask
   Fredrik for a screenshot of that page if needed. Pick simulators whose native resolution matches
   one of the accepted sizes exactly; never rescale.
   - What it said on 2026-11-28 (don't rely on it without checking):
     - **iPhone 6.1"/6.3"** screenshots: 1179×2556 or 1206×2622 (portrait), or the landscape versions.
     - **Header asset:** 5244×2950 or 3840×1646 (1 asset).
     - **Search Results asset:** size not noted yet.
   - The 2.0.0 iPhone shots were 1320×2868 (6.9"), and Connect didn't take them for that slot.
     Check the iPad sizes the same way.
1. **Hide the STAGING badge** with a build flag. `src/components/debug/StagingBadge.tsx` should
   return null when `import.meta.env.VITE_HIDE_STAGING_BADGE === '1'`. If that check isn't there
   yet, add it and commit it; it's harmless, because CI never sets the flag. Build with
   `VITE_HIDE_STAGING_BADGE=1 scripts/native-build.sh staging`. Then check that the flag reached
   the bundle and that the staging ref is in `ios/App/App/public/assets`.
2. **Simulators.** Pick them from step 0's sizes. In 2026-11, iPhone 17 Pro Max gave 1320×2868
   and iPad Pro 13" (M5) gave 2064×2752; a 6.3" iPhone, e.g. iPhone 17 Pro, should give
   1206×2622.
   - Get their IDs with `xcrun simctl list devices`. In 2026-11 they were `F5E89030-…` (iPhone)
     and `DDE65ABA-…` (iPad).
   - Xcode 27 has no Simulator.app; use `mcp__Claude_Code_iOS_Simulator__control` (`attach`
     first), or DeviceHub.
   - Build and install with `xcodebuild` (scheme `PIF`, a simulator destination), then use
     `launch` with the .app.
3. **Status bar and location** must be set on each simulator:
   ```bash
   xcrun simctl status_bar <id> override --time 9:41 --batteryState charged --batteryLevel 100 --cellularMode active --cellularBars 4 --wifiBars 3
   ```
   ```bash
   xcrun simctl location <id> set 59.3326,18.0649
   ```
4. **Sign in as Anna** on each simulator. This isn't tested yet: generate a magic-link `hashed_token`
   the same way `scripts/staging-test/login.sh` does, then run `xcrun simctl openurl <id>
   "https://staging.pif.today/email-confirmation?token_hash=<hash>&type=magiclink"`. The staging
   build takes the staging host as an app link. If that doesn't sign in, ask Fredrik to do it.
   Never print the service-role key or keep it on disk.
5. **Check staging is quiet.** There should be no other active posts near Sergels torg, or the map
   and the feed will show them. Run `SELECT count(*) FROM items WHERE pif_status='active'` on
   staging. Archive stray `[Test]` posts only with Fredrik's OK.

## Demo posts (create them through the app as Anna)

The photos are CC0 and live in `~/pif-archives/screenshots/photos/`; their sources are in
`appstore/foton/KALLOR.txt`. Get them into the simulator with `xcrun simctl addmedia <id> <file>`.

| Type | Photo | Title | Description |
|---|---|---|---|
| pif | golvlampa.jpg | Svart golvlampa | Golvlampa med svart skärm och smal fot, ca 150 cm hög. Fungerar fint, glödlampa ingår. Den passar inte längre i vår nya lägenhet, så den behöver ett nytt hem. |
| pif | barnklader.jpg | Barnkläder stl 98–104 | En kasse med barnkläder i storlek 98–104: tröjor, byxor och ett par pyjamasar. Tvättade och i fint skick, min dotter har vuxit ur dem. Passar bra till förskolan. |
| pif | monstera.jpg | Monstera-sticklingar | Tre rotade sticklingar från min stora monstera, var och en i en liten kruka. Lättskötta och växer snabbt i ljust läge. Perfekt för den som vill börja med växter. |
| wish | cykelhjalm.jpg | Söker cykelhjälm till 6-åring | Vår son har vuxit ur sin hjälm och behöver en ny till våren. Huvudomfång ca 52–54 cm. Den får gärna vara lite använd, bara den är hel och inte varit med om en krock. |
| wish | borrmaskin.jpg | Lånar gärna en borrmaskin | Ska sätta upp några hyllor och tavlor och behöver låna en borrmaskin under en helg. Lämnar tillbaka den laddad och i samma skick. Bjuder gärna på fika som tack! |

For each post, pick the category and condition that fit.

**Chat for shot 4:** Testare B shows interest in the monstera and writes "Hej Anna! Vad roligt, tack
så mycket 🌿 Passar det om jag hämtar en stickling på lördag förmiddag?". Do this as B with a
Playwright script on staging.pif.today (`login.sh b`). Anna then replies in the app: "Hej! Lördag
förmiddag passar perfekt. Vattna den lite varje vecka så växer den fort 😊". Afterwards, mark
Anna's notifications read so no badge shows.

**Typing in the simulator:** the `text` action and select-all/delete don't work reliably.
- Copy the text with `printf '…' | LC_ALL=en_US.UTF-8 pbcopy`. Without the locale, å, ä and ö
  break.
- Then double-tap the field and choose "Klistra in". If the simulator's clipboard is stale, use
  DeviceHub's Edit → Send Clipboard.
- A field that got garbled text can't be cleared: discard the form and start again.

**Post form steps:**
1. Choose the type.
2. Photo button → Bildbibliotek → pick the photo → ✓ → "Hoppa över" crop → "Spara".
3. Title, category, condition and description.
4. Location (prefilled public spot) → "Skapa pif" / "Skapa önskan".

## The seven screens (same on both devices)

`1-flode` feed · `2-karta` map with the pins · `3-inlagg` an opened post · `4-chatt` the monstera chat
· `5-posta` the new-post form, filled in · `6-profil` Anna's profile · `7-start` the signed-out
start screen.

1. Capture each with `xcrun simctl io <id> screenshot ~/pif-archives/screenshots/<iphone-6.9|ipad-13>/NN-name.png`.
2. Check the size (`sips -g pixelWidth -g pixelHeight`) and look at every image.
3. Save the JPEGs to `appstore/skarmdumpar/<version>/<iphone-6.9|ipad-13>/N-name.jpg`
   (`sips -s format jpeg -s formatOptions 90`).
4. Build a contact sheet as an HTML grid in the scratchpad: thumbnails via `sips -Z 700`, rendered
   with headless Chrome `--headless=new --screenshot --window-size=2400,1400`. Save it to
   `appstore/skarmdumpar/<version>/kontaktark.png` and send it to Fredrik with SendUserFile.

## Header and Search Results visuals

Connect's Product Page Information has two creative assets besides the screenshots:
- **Header**: a wide banner at the top of the product page.
- **Search Results**: how the app shows in App Store search.

Use the "Preview" button there to see how they crop in each orientation, and follow Apple's "See
best practices" and "Explore templates" links. Make them from the new screenshots and the brand
palette (memory: PIF brand assets; the logo is pif.today/pif-logo-long.png). Keep the key elements
inside the safe area the preview shows. Show posts only from the demo accounts, never a real user.
Save them to `appstore/grafik/<version>/` and send them to Fredrik for approval before uploading.

## Clean up (after Fredrik approves the shots)

1. Delete the demo posts with `delete_item_with_related_records`. `conversations.item_id` is SET
   NULL, so delete the chat's conversation separately; that cascades to participants and messages.
2. Delete the photos through the Storage API (SQL can't delete from `storage.objects`).
3. Restore the test accounts' names and photos if Fredrik wants.
4. Clear the status bar with `xcrun simctl status_bar <id> clear`.
5. Commit the images, and add the version's screenshot note to `appstore/metadata.md`.
