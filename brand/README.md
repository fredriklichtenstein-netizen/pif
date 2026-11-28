# PIF brand assets

## Colours (from Fredrik, 2026-11-28)

| Name      | HEX       | Tailwind token      |
|-----------|-----------|---------------------|
| Turquoise | `#00CC99` | `brand-turquoise`   |
| Pink      | `#FF9999` | `brand-pink`        |
| Blue      | `#0066CC` | `brand-blue`        |
| Yellow    | `#FFCC66` | `brand-yellow`      |

Also in `colors.json`. The app's `primary` (`#00D1A0`, tailwind.config.ts) and the
logo files (`#00DAB0`) are close to, but not exactly, the brand turquoise.

## Logos (`logo/`)

- `pif-icon.svg` / `pif-icon-1024.png` — the square logo without tagline, rounded
  corners, transparent outside. Vector, from `PIF-favicon.ai` (Drive, hej@pif.community,
  2022-12-01; artboard 1024×1024), converted with `pdftocairo` (an .ai file is a PDF inside).
- `pif-app-icon.svg` / `pif-app-icon-1024.png` — the same logo full-bleed (square corners,
  no transparency), for the App Store / Play Store and `assets/icon-only.png`. The stores
  round the corners themselves.
- `pif-mark-small.png` — the mark alone, turquoise on transparent (small, ~170 px).
- `pif-logo-tagline-small.png` — the square logo with "Pay it Forward" (small, ~170 px).

Need another size? `pdftocairo -png -r <72 × scale> -singlefile -transp file.ai out`
renders any .ai/.pdf artboard at any resolution, no Illustrator needed.

## Source files (`source/`)

- `PIF-work-in-progress-2.pdf` — the 2022 logo sheet from Illustrator (16 A3 pages: the
  mark, logo variants in all four colours, the wordmark, the "path" illustration). Vector,
  so any part can be cut out and rendered with `pdftocairo` (`-x/-y/-W/-H` crop, `-r` scale).
  Same file as "PIF work in progress 2.pdf" in hej@pif.community's Drive.
