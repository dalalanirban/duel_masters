# Official Duel Masters & Custom Ability Icons

Fetched from the [Duel Masters Fandom Wiki](https://duelmasters.fandom.com/wiki/Template:Icon) (plus the user-specified Blood Angels emblem for `mandatory_attacker`) for use in `web/src/components/duel/AbilityBadges.tsx`.

| File | Ability | Source | Normalized Output | Render Mode |
| --- | --- | --- | --- | --- |
| `blocker.png` | Blocker / Unblockable | `https://duelmasters.fandom.com/wiki/File:Blocker.png` | 96×96 RGBA PNG | Direct `<img>` (Unblockable adds diagonal red slash) |
| `shield_trigger.png` | Shield Trigger | `https://duelmasters.fandom.com/wiki/File:Shield_Trigger.png` | 96×96 RGBA PNG | Direct `<img>` (original colors) |
| `tap_ability.png` | Tap Ability | `https://duelmasters.fandom.com/wiki/File:Tap.png` | 96×96 RGBA PNG | Direct `<img>` (white-on-black disc) |
| `survivor.png` | Survivor | `https://duelmasters.fandom.com/wiki/File:Survivorold.png` | 96×96 RGBA PNG (baked `#F8FAFC` inner disc behind cutout) | Direct `<img>` (original DM-05 white-on-black disc) |
| `silent_skill.png` | Silent Skill | `https://duelmasters.fandom.com/wiki/File:Silent_Skill.png` | 96×96 RGBA PNG (2px pad) | CSS `mask-image` tinted `violet-300` |
| `turbo_rush.png` | Turbo Rush | `https://duelmasters.fandom.com/wiki/File:Turbo_Rush.png` | 96×96 RGBA PNG (2px pad) | CSS `mask-image` tinted `dark-secondary` |
| `wave_striker.png` | Wave Striker | `https://duelmasters.fandom.com/wiki/File:Wave_Striker.png` | 96×96 RGBA PNG (2px pad) | CSS `mask-image` tinted `dark-primary` |
| `evolution.png` | Evolution | `https://duelmasters.fandom.com/wiki/File:Evolution_icon.png` | 96×96 RGBA PNG (2px pad, downscaled from 2503×2710) | CSS `mask-image` tinted `dark-tertiary` |
| `civ_fire.png` | Fire Stealth | `https://duelmasters.fandom.com/wiki/File:Fire.png` | 96×96 RGBA PNG (downscaled from 2700×2700) | Direct `<img>` + diagonal red slash |
| `civ_light.png` | Light Stealth | `https://duelmasters.fandom.com/wiki/File:Light.png` | 96×96 RGBA PNG (downscaled from 2676×2658) | Direct `<img>` + diagonal red slash |
| `civ_water.png` | Water Stealth | `https://duelmasters.fandom.com/wiki/File:Water.png` | 96×96 RGBA PNG (downscaled from 2732×1227) | Direct `<img>` + diagonal red slash |
| `civ_darkness.png` | Darkness Stealth | `https://duelmasters.fandom.com/wiki/File:Darkness.png` | 96×96 RGBA PNG (recolored darkish purple, preserving split shading) | Direct `<img>` + diagonal red slash |
| `civ_nature.png` | Nature Stealth | `https://duelmasters.fandom.com/wiki/File:Nature.png` | 96×96 RGBA PNG (single lattice diamond motif) | Direct `<img>` + diagonal red slash |
| `mandatory_attacker.png` | Must Attack | `https://static.wikia.nocookie.net/wh40khomebrew/images/1/1a/Blood_Angels_Armorial.png/revision/latest/scale-to-width-down/250?cb=20220207031517` | 96×96 RGBA PNG | Direct `<img>` |

| `slayer.svg` | Slayer | Custom reusable SVG | 24×24 outline SVG (unfilled circle + single-stroke 5-point star) | Direct `<img>` |
| `sleep_zz.svg` | Summoning Sickness | Custom reusable SVG | 28×28 rising stacked `zZz` sleeping SVG (non-overlapping caps) | Direct `<img>` (in `BattleZoneView.tsx`) |

## Dynamic Badges, Overlays & Removed Badges

- **Breakers** (`breaker`): Dynamic numeric text chip (`2B`, `3B`, `4B`, `5B`, ...) styled in the creature's civilization color using real-time `getCreatureBreakerCount(...)` (covers Double/Triple Breaker, Crew Breaker, Survivor, Wave Striker, Turbo Rush, and attack-threshold power breakers). *DM Play's* breaker PNGs have been removed.
- **Unblockable** (`unblockable`): `blocker.png` + diagonal red top-left to bottom-right strike-through.
- **Stealth** (`stealth_<civ>`): Matching civilization emblem (`civ_*.png`) + diagonal red top-left to bottom-right strike-through.
- **Removed badges**: `power_attacker` (shown via calculated power), `speed_attacker` (no `zZz` badge), `charger` (spells don't stay on field), `mana_1`, `draw_1`, and *DM Play's* `double_breaker.png` / `triple_breaker.png`.
