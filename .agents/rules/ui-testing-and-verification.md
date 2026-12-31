# UI Feature Testing & Design Verification Standard

> **MANDATORY FOR ALL UI TASKS**: Whenever building, refactoring, or polishing any UI feature, proactively apply our installed design standards (`design-taste-frontend`, `game-ui-ux`, `web-design-guidelines`, and root `DESIGN.md`) by default.

## 1. Proactive Design Standards Enforcement
- **Anti-Slop (`design-taste-frontend`)**: Eliminate generic/templated aesthetics, noisy subtitles, nested gradient cards, and bloated wrappers. Keep branding crisp and copy authentic.
- **Arena Design System (`DESIGN.md` — Kaijudo Arena)**:
  - Surfaces: Obsidian `#101416` canvas, `#0B0F11` lowest, `#181C1E` / `#1C2022` / `#272B2C` layered mats, `#3F484C` / `#899297` borders.
  - Accents: Luminous teal primary (`#81D1F0`), burnished brass secondary (`#FFB68E`), muted civilization gem tokens (`civ-light`, `civ-water`, `civ-darkness`, `civ-fire`, `civ-nature`).
  - Typography: `Mona Sans` (headers/titles via `font-display`), `Commissioner` (body/labels via `font-body`), `Fragment Mono` (tabular stats/timers/counts via `font-arena-mono tabular-nums`). Applied globally across the entire web UI (shell, Explorer, Deck Builder, Store/Gacha, Match History, PvP Lobby, Profile/Auth, Arena, and all Arena modals); semantic 5-civilization colors (`civ-*`) and win/loss status accents remain preserved.
- **Game UI/UX Architecture (`game-ui-ux`, `card-game`)**:
  - Card-first visual hierarchy, authentic TCG zones, event-driven HUD updates, keyboard/mouse focus, and Tailwind v3.4-valid utilities only (no `backdrop-blur-xs`, `saturate-75`, `shadow-xs`, etc.).
- **Web Interface Guidelines (`web-design-guidelines`)**:
  - Semantic controls, `focus-visible` rings, roving `tabIndex` + arrow keys on `tablist`, accessible names on icon/image buttons, and WCAG AA contrast (`text-dark-on-error` on `bg-dark-error`).

## 2. Verification Gate
No UI feature may be declared done without:
1. TypeScript typecheck & production build passing (`npm run build --prefix web`).
2. UI seam contract tests passing (`node --test web/src/components/duel/uiSeamContracts.test.mjs`).
3. Live browser verification with screenshot evidence across desktop (`1280×720`, `1440×900`, `1920×1080`) and mobile (`360×740`, `390×844`, `844×390`) viewports.
4. When raising or sharing a PR, verify live PR status via `gh pr view` per `pr-workflow-and-status-checks.md`.

## 3. Mandatory Arena Layout Guardrails
- [ ] **Fluid Right Command Rail (no fixed pixel lock)**:
  - `TacticalCommandRail` uses `w-[clamp(260px,22vw,420px)]` (collapsible to `w-10`) on the **right**, containing `Inspector` | `Duel Log` tabs and bottom-anchored `Turn Controls`.
  - Retrieval modals (`DeckSearchModal`, `ZoneSelectionModal`, `GraveyardModal`, `SilentSkillModal`) and floating bars/toasts stay clear via `right-0 lg:right-[clamp(260px,22vw,420px)]` (or `lg:right-10` collapsed).
- [ ] **Fluid Screen-Proportional Zone Scaling**:
  - Never fix Hand, Shield, Mana, Graveyard, Deck, or Battle Zone card sizes to static breakpoint pixel values. Derive them from `.kaijudo-arena` fluid CSS variables (`dvh`, `vw`, `clamp()`).
  - Verify monotonic scaling and zero vertical/horizontal overflow (`playmat` non-scrolling, `handBottom <= H`, `endTurnBottom <= H`, Battle Zone row gap `> 0`) at `1280×720`, `1440×900`, and `1920×1080`.
- [ ] **Whole-Creature Battle Zone Artwork & Zero Overlap**:
  - Crop `491×682` Duel Masters card scans to the illustration frame (`aspect-[394/333]`, `14.5%..94.8%` × `13.0%..61.8%`) with zero card titles, race bars, or `illus.` text.
  - Keep ALL ability emblems (icon-only fluid `clamp(14px,1.9dvh,18px)` chips sourced from `web/public/icons/abilities/` + dynamic civ-colored `*B` breaker chips, no extra text), state chips (`Tap`, `zZz` via `sleep_zz.svg`, `Atk`, `+N`), civilization dots, and tabular power cleanly **below** the artwork. Only transient combat targeting crosshairs overlay the art.
- [ ] **Live Visual Verification Gate**:
  - Verify live in the browser: initial turn/coin toss, card hover/click inspection with action buttons, mana charge & right-click non-toggle guard, Battle Zone creature cards with both rows populated, and rail collapse/expand.
- [ ] **Mobile Browser Guardrails (`360×740`, `390×844`, `844×390`)**:
  - Zero horizontal page overflow (`AppHeader` + `MobileBottomNav`, Store/Gacha, Explorer, Profile, Auth, PvP Lobby, Duel Arena).
  - `#battlefield-mat` stays `flex-auto shrink-0 min-h-fit` below `lg` so short landscape never overlaps Player Shields/Mana; portrait shows 5 shields in one scrollable row.
  - `100dvh` modals with pinned headers/footers, `>= 40–44px` touch targets, `text-base` inputs/selects on `< sm` (no iOS auto-zoom), and `touch-pan-x` hand/mana scrolling.
