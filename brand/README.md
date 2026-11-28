# PIF brand assets

## Colours (from Fredrik, 2026-11-28)

| Name      | HEX       | Tailwind token      |
|-----------|-----------|---------------------|
| Turquoise | `#00CC99` | `brand-turquoise`   |
| Pink      | `#FF9999` | `brand-pink`        |
| Blue      | `#0066CC` | `brand-blue`        |
| Yellow    | `#FFCC66` | `brand-yellow`      |

Also in `colors.json`. The logo files use slightly different values: turquoise `#00DAB0`,
pink `#FFB0AC`, blue `#004EE3`. Since 2026-11-28 the app's `primary` is the logo's
turquoise, `#00DAB0` (tailwind.config.ts, `--primary` in src/index.css). Emails and the
newsletter still use `#00CC99`.

## Logos (`logo/`)

- `pif-icon.svg` / `pif-icon-1024.png` — the square logo without tagline, rounded
  corners, transparent outside. Vector, from `PIF-favicon.ai` (Drive, hej@pif.community,
  2022-12-01; artboard 1024×1024), converted with `pdftocairo` (an .ai file is a PDF inside).
- `pif-app-icon.svg` / `pif-app-icon-1024.png` — the same logo full-bleed (square corners,
  no transparency), for the App Store / Play Store and `assets/icon-only.png`. The stores
  round the corners themselves.
- `pif-mark.svg` / `pif-mark-2048.png` — the mark alone (P;F), turquoise on transparent.
- `pif-logo-tagline.svg` / `pif-logo-tagline-2048.png` — the square logo with
  "Pay it Forward" under it, on transparent.
  Both cut out of `source/PIF-brand-assets.pdf` (pages 3 and 5) as vectors; the PNGs are
  2048 px tall.
- `pif-logo-horizontal.svg` / `pif-logo-horizontal-4096.png` — the square logo with
  "Pay it Forward" beside it (cut out of page 5; the PNG is 4096 px wide).
- `pif-icon-round.svg` / `pif-icon-round-1024.png` — the logo in a turquoise circle (built
  from `pif-icon.svg`: the artwork at 85 % on a full circle), e.g. for profile pictures.

App icons are generated from these:
- iOS: `assets/icon-only.png` = `pif-app-icon-1024.png` (full-bleed; iOS rounds the corners).
- Android: the round logo (`pif-icon-round`), as Fredrik chose 2026-11-28. Legacy and
  `ic_launcher_round` PNGs are `pif-icon-round-1024.png` resized. The adaptive icon
  (Android 8+) is `assets/icon-foreground.png` (the artwork at 85 %, transparent) on
  `assets/icon-background.png` (plain `#00DAB0`); the generated XML insets both by 16.7 %,
  so on a launcher that crops to a circle it is exactly the round logo. Launchers that use
  another shape (rounded square) show the same artwork in that shape.
  After regenerating, put the round PNGs back over `mipmap-*/ic_launcher.png` and
  `ic_launcher_round.png` (the tool writes them from `icon-only.png`).
Regenerate with
`bunx @capacitor/assets generate --ios --android`, then
`git checkout android/app/src/main/AndroidManifest.xml`.

Need another size? `pdftocairo -png -r <72 × scale> -singlefile -transp file.ai out`
renders any .ai/.pdf artboard at any resolution, no Illustrator needed.

## Source files (`source/`)

- `PIF-brand-assets.pdf` — the logo sheet from Illustrator (8 A3 pages: the mark, logo
  variants in all four colours, the wordmark, the "path" illustration). Vector, so any part
  can be cut out and rendered with `pdftocairo` (`-svg`, or `-png` with `-x/-y/-W/-H` crop
  and `-r` scale). Replaces the earlier "PIF work in progress 2.pdf" (2026-11-28).
