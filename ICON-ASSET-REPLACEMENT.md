# Ward Sync icon asset integration

Ward Sync uses the monochrome **WS Monogram + ECG Pulse** icon suite: obsidian `#09090B` launcher tiles with crisp white artwork, paired with a canonical Pure White (`#FFFFFF`) launch splash and Option C initial loading screen.

## Canonical files under `icons/`

- `icon-192.png` — 192 × 192 standard PWA icon (white WS mark on `#09090B`)
- `icon-192-maskable.png` — 192 × 192 Android maskable launcher icon (safe-area WS mark on `#09090B`)
- `icon-512.png` — 512 × 512 standard PWA icon (white WS mark on `#09090B`)
- `icon-512-maskable.png` — 512 × 512 Android launch splash artwork (`#09090B` WS mark inside `#E4E4E7` hairline seal on opaque `#FFFFFF`)
- `apple-touch-icon.png` — 180 × 180 iOS/iPadOS icon
- `icon-180.png` — 180 × 180 Apple touch compatibility alias
- `favicon-16.png` and `favicon-32.png` — browser favicons
- `icon-notif-192.png` and `badge-96.png` — transparent-alpha white WS silhouettes for push notifications and Android status bar badges
- `ward-sync-icon-master.png` — 1024 × 1024 opaque master asset

Matching root-level compatibility files are also kept in sync: `icon-192.png`, `icon-512.png`, `icon-180.png`, `icon-192-maskable.png`, `icon-512-maskable.png`, `apple-touch-icon.png`, `root-icon-192.png`, `root-icon-512.png`, `favicon-16.png`, `favicon-32.png`, `icon-notif-192.png`, `badge-96.png`, and `ward-sync-icon-master.png`.

## Platform requirements

- Launcher and splash PNGs are square and opaque (`color_type=2`, no alpha).
- Notification and status-badge PNGs (`icon-notif-192.png`, `badge-96.png`) are pure-white RGBA silhouettes on a transparent background (`color_type=6`).
- Manifest `background_color` and `theme_color` stay `#ffffff` to match `icon-512-maskable.png` and the Option C initial loading screen.

## Cache and refresh

Bump `VERSION` in `sw.js` after icon changes. If an installed Android WebAPK continues showing cached launcher/splash artwork, uninstall and reinstall the Home Screen app from Chrome.
