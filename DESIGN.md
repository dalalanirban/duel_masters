---
version: "2.3"
name: kaijudo-arena
description: >-
  A tactical tabletop TCG battle arena design system built around a dark Obsidian & Brass
  palette (#101416 canvas, #181C1E/#1C2022 layered mats, #81D1F0 luminous teal primary,
  #FFB68E burnished brass secondary) with muted civilization gem accents (civ-fire, civ-water,
  civ-nature, civ-light, civ-darkness). Uses fluid screen-proportional sizing (dvh/vw/clamp),
  a Split Command & Board layout with a right Tactical Command Rail, and whole-creature
  Battle Zone artwork crops with icon-only ability emblems below the image.

colors:
  # Obsidian & Brass Surfaces
  canvas: "#101416"
  surface-lowest: "#0B0F11"
  surface-low: "#181C1E"
  surface-container: "#1C2022"
  surface-high: "#272B2C"
  surface-highest: "#313537"

  # Borders & Dividers
  outline: "#899297"
  outline-variant: "#3F484C"

  # Ink & Typography
  on-surface: "#E0E3E5"
  on-surface-variant: "#BEC8CD"

  # Brand & Primary Actions
  primary: "#81D1F0"
  on-primary: "#003544"
  primary-container: "#0E7490"
  on-primary-container: "#D3F1FF"
  secondary: "#FFB68E"
  on-secondary: "#532200"
  secondary-container: "#AB4C00"
  on-secondary-container: "#FFE2D5"
  tertiary: "#FFB86F"
  error: "#FFB4AB"
  on-error: "#690005"
  error-container: "#93000A"
  on-error-container: "#FFDAD6"

  # Five Core Civilizations (Arena gem tokens)
  civ-light: "#CA8A04"
  civ-water: "#0284C7"
  civ-darkness: "#6D28D9"
  civ-fire: "#C2410C"
  civ-nature: "#15803D"

typography:
  font-family-display: "'Mona Sans', Inter, sans-serif"
  font-family-body: "'Commissioner', Inter, sans-serif"
  font-family-mono: "'Fragment Mono', ui-monospace, monospace"
  # Applied globally across Arena, Arena modals, Explorer, Deck Builder, Store/Gacha, Match History, PvP Lobby, and Profile/Auth.

layout:
  viewportLock: "100dvh"
  overflowPolicy: "Zero vertical/horizontal page or playmat scroll across 1280×720, 1440×900, and 1920×1080"
  scalingStrategy: "Fluid CSS variables on .kaijudo-arena using dvh, vw, and clamp() — never fixed breakpoint card widths"

  # Split Command & Board
  topHeader: "ArenaHeader — Brand, 1v1 PvP / vs AI mode switcher, Turn/Phase pill & clock, Audio/Settings/Leave"
  leftBoard: "flex-1 Tabletop Battlefield Mat (Opponent Identity/Hand, Flanked Mana+Shields, Unified Battle Zone, Flanked Shields+Mana, Hand Dock)"
  rightRail: "TacticalCommandRail — w-[clamp(260px,22vw,420px)] (collapsible to w-10) with Inspector | Duel Log tabs and anchored Turn Controls"

  # Fluid Variables (.kaijudo-arena in web/src/index.css)
  fluidVars:
    --arena-rail-w: "clamp(260px, 22vw, 420px)"
    --arena-header-h: "clamp(42px, 5.2dvh, 56px)"
    --arena-opp-hand-h: "clamp(24px, 3.6dvh, 44px)"
    --arena-opp-mana-h: "clamp(26px, 4.4dvh, 54px)"
    --arena-player-mana-h: "clamp(38px, 6.2dvh, 80px)"
    --arena-shield-h: "clamp(36px, 6.8dvh, 86px)"
    --arena-opp-pile-h: "clamp(62px, 10.6dvh, 134px)"
    --arena-player-pile-h: "clamp(66px, 11.4dvh, 144px)"
    --arena-hand-h: "clamp(74px, 13.4dvh, 174px)"

components:
  battleZoneCreature:
    artworkCrop: "aspect-[394/333] projecting 14.5%..94.8% × 13.0%..61.8% of 491×682 Duel Masters card scans"
    imageOverlays: "None at rest (transient targeting crosshairs only)"
    widthFormula: "clamp(54px, min(calc((26dvh - 118px) * 1.18), calc(66vw / max(count, 4) - 12px)), 190px)"
    detailsBelowArt: "Fluid clamp(14px,1.9dvh,18px) official wiki/custom Duel Masters ability emblems, dynamic civ-colored *B breaker chips, state chips (Tap, zZz, Atk, +N), civilization dot, and tabular power"
  inspectorPane:
    artworkDisplay: "flex-1 object-contain full card scan (scales fluidly within rail height)"
    abilityBadges: "Icon + label pills (AbilityBadgeChip variant='pill')"
    clearance: "Retrieval modals clear the right rail via right-0 lg:right-[clamp(260px,22vw,420px)] / lg:right-10"
---

# Duel Masters / Kaijudo Arena Design System

Authoritative visual and layout specification for the **entire Duel Masters web application** (`web/src/` — global shell, Card Explorer & Deck Builder, Store & Gacha, Match History, PvP Lobby, Profile & Auth, Duel Arena modals, and the **Duel Masters Battle Arena**), derived from the Stitch *Duel Masters Battle Arena* reference (`Kaijudo Arena`) and adapted for fluid screen-proportional desktop and mobile rendering.

## Core Design Tenets

1. **Zero-Scroll Fluid Viewport Lock:** All Arena sections scale continuously with viewport height (`dvh`) and width (`vw`) via `clamp()` CSS custom properties on `.kaijudo-arena` — never rigid fixed-pixel boxes locked to one design snapshot.
2. **Unified Battlefield Mat (No Midline Bar):** Opponent and player creature rows share one continuous central mat with no permanent turn/phase controls between them; `Turn Controls` stay anchored at the bottom of the right `TacticalCommandRail` (and bottom bar on `< lg`).
3. **Whole-Creature Artwork Without Overlap:** Battle Zone creature tiles display the cropped Duel Masters illustration box (`aspect-[394/333]`) free of title bars, race bars, `illus.` footers, or resting overlay badges. Ability emblems (icon-only), state indicators (`Tap`, `Zz`, `Atk`, `+N`), civilization dots, and tabular power sit cleanly beneath the image.
4. **Full Scanned Card Fidelity in Inspector:** Hovering or clicking any card updates the right-rail `CardInspectorPane` with the full uncropped card scan, cost orb, power (including live continuous/attacking modifiers), rules text, icon + label ability pills, and contextual play/attack actions.
5. **Tactile Card-First Proportions:** Hand, Shield, Mana, Graveyard, and Deck slots preserve `5:7` ratios with flush mana docks, fading horizontal gradient dividers (`via-dark-outline`), and unmistakable tapped states.
6. **Accessible High-Contrast Controls:** Keyboard access (`Enter`/`Space`, `Escape` dismissal on `CardModal` and `TestDrawModal`, roving `tabIndex` + arrow keys on rail tabs), `focus-visible` rings, non-nested landmarks, and `>= 4.5:1` contrast (e.g. `text-dark-on-error` on `bg-dark-error`).

## App-Wide Rollout Patterns (v2.1)

- **Global Shell (`index.html`, `index.css`, `App.tsx`, `ChunkErrorBoundary.tsx`):** Obsidian canvas, `Mona Sans` / `Commissioner` / `Fragment Mono` defaults, custom Obsidian scrollbars, and responsive `AppHeader` (`Active Deck` pill shown at `2xl:` to prevent clipping at `1280×720`).
- **Portaled Modals & Stacking:** Modals launched from sticky containers (e.g. `TestDrawModal` inside `DeckPanel`) must portal to `document.body` so headers and grids never occlude them.
- **Unclipped Data Labels:** Store starter-pack rows stack single-column with mono set-code badges (`DM-01`–`DM-12`) beside full untruncated set names; starter deck buttons resolve canonical names via `getStarterDeckLabel()` (`PRESET_DECK_RECIPES`); `CardInspectorPane` stacks the `AI Deck` label and `RANDOM` badge above a full-width `<select>`; `ArenaHeader` labels `preset-*` decks and `STANDARD` mode sessions as `Standard Format • Best of 1`.
- **Semantic Preservations:** Five-civilization colors (`civ-light`, `civ-water`, `civ-darkness`, `civ-fire`, `civ-nature`), deck-legality emerald indicators, match win/loss/online badges, and favourite rose icons remain intentionally preserved alongside Obsidian & Brass chrome.

## Official Ability Emblems & Dynamic Breaker Chips (v2.2)

- **Reusable Asset Library (`web/public/icons/abilities/`):** Normalized `96×96` RGBA PNGs for official Duel Masters wiki symbols (`blocker`, `shield_trigger`, `tap_ability`, `survivor` with `#F8FAFC` disc behind cutout, CSS `mask-image`-tinted `silent_skill` / `turbo_rush` / `wave_striker` / `evolution`, and all 5 civilization crests `civ_fire` / `civ_light` / `civ_water` / `civ_darkness` recolored darkish purple / single-motif `civ_nature`), plus `mandatory_attacker.png` (Blood Angels Armorial) and standalone custom SVGs (`slayer.svg` unfilled single-stroke 5-point star outline; `sleep_zz.svg` `28×28` stacked rising `zZz`). Full provenance lives in `web/public/icons/abilities/README.md`.
- **Strikethrough Overlays & Dynamic Breakers:** `unblockable` overlays a diagonal top-left → bottom-right red slash (`#EF4444` with `#0B0F11` halo) on `blocker.png`; `<civ> stealth` overlays the same slash on `civ_<civ>.png`. *Duel Masters PLAY'S* breaker PNGs are replaced by dynamic civilization-colored `*B` badges (`2B`, `3B`, `4B`, `5B`, ...) backed by real-time `getCreatureBreakerCount(...)` (including Crew Breaker and attack-threshold power bonuses) with `min-w` growth for double-digit counts.
- **Proportion & Noise Reduction:** Battle Zone ability and state chips share a fluid `clamp(14px, 1.9dvh, 18px)` box scaled to creature cutout width (`~9.5–17%` across `720p–1080p`); redundant `power_attacker`, `speed_attacker`, `charger`, `mana_1`, and `draw_1` badges are removed.

## Mobile Browser & Touch Ergonomics (v2.3)

- **Safe Areas & Viewport Meta (`index.html`, `index.css`):** Uses `viewport-fit=cover`, safe-area inset utilities (`env(safe-area-inset-*)`), `-webkit-tap-highlight-color: transparent`, `overflow-x: clip`, `overscroll-behavior-y: none`, `touch-action: manipulation`, and mobile portrait (`< 640px`) + short landscape (`max-height: 500px`, `max-width: 1023.98px`) `.kaijudo-arena` variable overrides without changing desktop rules.
- **Navigation, Explorer & Deck Sheet (`App.tsx`, `FilterBar`, `ExplorerWorkspace`, `DeckPanel`):** Compact mobile header with overflow drawer and safe-area `MobileBottomNav` (`Explorer` / `Play` / `Store` / `Profile`, `>= 56px` tabs); collapsible `< lg` `FilterBar` with active count badge and viewport-clamped `RaceFilterSelect`; `DeckPanel` mounted as a slide-over `100dvh` sheet on `< lg` launched from a floating `X/40` Deck Bar.
- **Touch-First Duel Arena & Modals:** `ArenaHeader` compact `T# • Phase` pill and Settings popover (`>= 40px` targets, Audio Mute on `< sm`); scrollable playmat and `flex-auto min-h-fit` `#battlefield-mat` in `844×390` landscape so creatures never overlap Player Shields/Mana; single-row scrollable 5-shield dock on portrait phones; `touch-pan-x` hand/mana scrolling (touch mana toggles defer to `click` `<= 8px`); tappable `DeckPile` and `hand-selected-action-bar`; sticky action footer in `CardInspectorPane`; all 10 Arena modals plus `CardModal`, `SaveDeckModal`, `TestDrawModal`, `PvpLobbyModal`, and `MatchLogViewer` use `100dvh` flex shells with pinned headers/footers, scrollable bodies, and `text-base` inputs/selects on `< sm` to prevent iOS auto-zoom.
- **Responsive Meta Screens:** Stacked `DM-01`–`DM-12` starter-pack rows with `40×40` `−`/`+` steppers, 2-col mobile pull grids, stacked `< sm` Match/Rankings rows, `3`-col avatar grids, scroll-safe Auth centering, and `>= 40–44px` tap targets.
