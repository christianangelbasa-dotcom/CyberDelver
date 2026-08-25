# CYBERDELVER — UI / Rendering Agent Spec

Design authority: [`docs/design.md`](design.md), [`ARCHITECTURE.md`](../ARCHITECTURE.md).  
This spec consumes existing `WorldState`, components, and `GameEvent` shapes only — see [§1.2](#12-data-sources-no-new-state) and [§6](#6-resolved--open-flags).

**Implementation:** `src/ui/` (shipped). Product decisions: [ARCHITECTURE.md §3.5.2](../ARCHITECTURE.md#352-credits-resolved--q3) (credits), [ARCHITECTURE.md A3 / Q1](../ARCHITECTURE.md#10-flagged-ambiguities-need-productlead-decision) (single patron).

---

## 1. Rendering Approach

### 1.1 Layer model (per frame)

The UI is **read-only over `WorldState`**, driven by **`EventBus`** subscriptions. It never mutates game state; it emits `ActionIntent` back to the engine.

```
┌─────────────────────────────────────────────────────────┐
│  Status bar (HUD)                                       │
├─────────────────────────────────────────────────────────┤
│  Message log (last N MessageLog events)                 │
├─────────────────────────────────────────────────────────┤
│  Map viewport (WxH cells, camera on player)             │
│    Layer 0: floor tiles (FloorCell.tileId → glyph/color)│
│    Layer 1: items on ground (FloorCell.items[])         │
│    Layer 2: entities (RenderableComponent)              │
│    Layer 3: fog-of-war (exploredMemory)                 │
│    Layer 4: cursor / target reticle (UI transient)      │
├─────────────────────────────────────────────────────────┤
│  Input hint line                                        │
└─────────────────────────────────────────────────────────┘
```

**Refresh triggers**

| Event | UI action |
|-------|-----------|
| `TurnComplete` | Full map + HUD redraw (authoritative snapshot) |
| `EntityMoved` / `EntityDamaged` / `EntityDied` | Patch affected cells + HP bar |
| `HeatThresholdCrossed` | Flash Heat meter, log message |
| `StandingChanged` / `WrathTriggered` | Update patron line (+ wrath flash) |
| `AugmentInstalled` / `AugmentRemoved` / `CorruptionChanged` | Update augment strip + corruption meter |
| `ItemPickedUp` / `ItemIdentified` | Patch cell + inventory if open |
| `MessageLog` | Append to log ring buffer |
| `ActionRejected` | Flash input line in `warning` color |

Menus (inventory, augments, char creation) **pause map input** but still subscribe to events so HP/Heat can update if the pipeline runs (e.g. DoT ticks — combat agent owns that).

### 1.2 Data sources (no new state)

| HUD element | Source |
|-------------|--------|
| HP | `StatsComponent.hp` / `maxHp` on player entity |
| Heat | `getFloorHeat(world.heat, world.currentFloorId)` — max from `DEFAULT_CLOCK_CONSTANTS.HEAT_MAX` or `data/balance/heat.json` |
| Credits | `StatsComponent.credits` on player entity — formatted `¤ {n}` via `formatCredits()` ([ARCHITECTURE.md §3.5.2](../ARCHITECTURE.md#352-credits-resolved--q3)) |
| Turn # | `GameClock.playerTurnIndex` |
| Floor | `FloorState.branchId` + `depth` via `getCurrentFloor(world)` |
| Augment slots | `AugmentSlotsComponent.slots` + `slotCapacity` |
| Corruption | `CyberCorruptionComponent.level` / `max` |
| Patron standing | Single active entry in `FactionStandingState.entries` — `getActivePatron()` ([ARCHITECTURE.md A3](../ARCHITECTURE.md#10-flagged-ambiguities-need-productlead-decision)) |
| Map tiles | `FloorState.cells[].tileId` → content loader glyph/color |
| Entities | `PositionComponent` + `RenderableComponent` |
| Fog | `exploredMemory.get(currentFloorId)` |
| Chassis / Origin | `RunMeta.chassisId`, `RunMeta.originId` (char creation sets these) |

### 1.3 Tile & entity coloring

Two paths, both architect-aligned:

1. **Entities** — `RenderableComponent.color: ColorToken` (already defined).
2. **Tiles** — `data/floors/tiles.json` entries should expose `{ glyph, color: ColorToken }` (content loader responsibility; UI only maps tokens → ANSI).

**Compositing rules**

- One glyph per cell; **entity wins** over ground item over tile.
- Multiple ground items: show top-of-stack glyph + `*` suffix in `corpo_gold` if count > 1.
- Unexplored cells: **`tiles.json` legend** — default **space** + `unexploredColor` (see ARCHITECTURE.md §4.1). Not `#` in `dim`.
- Explored-but-unseen: tile `fogGlyph` (default `,`) at `seenColor` / `static`.
- Visible + in LOS: full color.
- `TileFlag.hazard`: force `sickly_green` overlay on tile glyph (proposed token).
- Player `@` always `neon_cyan`; augment glow on adjacent slots uses `neon_magenta` pulse on `TurnComplete` when corruption > 50%.

### 1.4 ANSI output

Terminal backend wraps each cell as `\x1b[<SGR>m<glyph>\x1b[0m`. A **`ColorPalette`** module maps `ColorToken → SGR string`. Background colors sparingly (Heat critical = reverse video on meter only).

Shipped module layout (`src/ui/`):

```
src/ui/
  palette.ts      // ColorToken → ANSI
  compositor.ts   // layers → CellGrid
  viewport.ts     // camera, bounds
  hud.ts          // status bar builders (credits, single patron)
  menus/          // inventory, augments, char-create
  renderer.ts     // WorldState + events → terminal string
```

### 1.5 Input → intent

UI maps keys to `ActionIntent` using existing `ActionKind` values. Menus emit `install_augment`, `remove_augment`, `equip`, `use_item`, etc. Character creation is **pre-run**: writes `RunMeta.chassisId` / `originId` before first `WorldState` spawn (engine/bootstrap agent wires this).

---

## 2. HUD Mockup (ASCII sketch)

Typical viewport: **79×21** map cells + chrome. Example mid-run state:

```
╔══════════════════════════════════════════════════════════════════════════════╗
║ HP ████████░░ 42/55  │ HEAT ▓▓▓▓▓▓░░░░ 312/1000 │ ¤ 1,240 │ T:847 │ UN-3 ║
║ AUG [N]◆ [O]░ [C]◆ [S]░ [D]◆ [V]░  CORRUPT ▓▓▓░░ 18/40  │ PATRON: RIP +12 ║
╠══════════════════════════════════════════════════════════════════════════════╣
║ The patrol drone sparks as your blade finds its power cell.                  ║
║ Heat rises. Something heavier is routing toward your grid.                   ║
╠══════════════════════════════════════════════════════════════════════════════╣
║  ################################################################################
║  #....................#...........#....................#....................#
║  #..####....####......#..####.....#....####..>..........#....####............#
║  #..#..#....#..#......#..#..#.....#....#..#............#....#..#....####...#
║  #..#..#....#..#..g...#..#..#..@..#....#..#....####.....#....#..#....#..#...#
║  #..####....####......#..####.....#....####....#..#.....#....####....#..#...#
║  #....................#...........#............#..#.....#............####...#
║  #....####............#....####...#............####.....#...................#
║  #....#..#..h.........#....#..#...#.......................#....####.........#
║  #....####............#....####...#.......................#....#..#..r......#
║  #....................#...........#.......................#....####.........#
║  ################################################################################
╠══════════════════════════════════════════════════════════════════════════════╣
║ [i]nv  [a]ugments  [e]quip  [.] wait  [f]ire  [h]ack  [>] descend  [?] help ║
╚══════════════════════════════════════════════════════════════════════════════╝
```

**HUD key**

| Field | Meaning |
|-------|---------|
| `HP ████░░` | `StatsComponent` bar; `blood` when <25% |
| `HEAT ▓▓░░` | `floorHeat / HEAT_MAX`; `warning` at 200/500/800 thresholds |
| `¤ 1,240` | `StatsComponent.credits` — locale-formatted (`formatCredits`) |
| `T:847` | `playerTurnIndex` |
| `UN-3` | Branch abbrev + depth (`undercity` → `UN`) |
| `AUG [N]◆` | Neural slot occupied (`◆` = installed augment); letters N/O/C/S/D/V per [`id-registry.md`](id-registry.md) §4 |
| `[O]░` | Ocular slot empty |
| `CORRUPT ▓▓▓` | `CyberCorruptionComponent.level/max` |
| `PATRON: RIP +12` | Active patron standing — abbrev from [`id-registry.md`](id-registry.md) §2.2; no patron → `PATRON: ---` |
| `PATRON: …⚠` | Wrath `simmering` suffix; `!!` when `active` |

**Map glyphs (content-defined; examples)**

| Glyph | Role | Color token |
|-------|------|-------------|
| `#` | Wall | `chrome` |
| `.` | Floor | `default` |
| `>` | Stairs down | `neon_cyan` |
| `@` | Player | `neon_cyan` |
| `g` | Drone (enemy) | `neon_magenta` |
| `r` | Corp security | `corpo_gold` |
| `h` | Hazard tile | `sickly_green` |
| `$` | Loot (item) | `corpo_gold` |

---

## 3. Color Legend

### 3.1 Architect tokens (`ColorToken` in `src/core/types.ts`)

| Token | ANSI (approx) | Hex ref | Use |
|-------|---------------|---------|-----|
| `default` | `\x1b[37m` | `#b0b0b0` | Baseline concrete, unseen fog |
| `neon_cyan` | `\x1b[96m` | `#00f0ff` | Player, stairs, friendly UI chrome, netrunner accents |
| `neon_magenta` | `\x1b[95m` | `#ff00aa` | Augment glow, illegal tech, high-tier enemies |
| `chrome` | `\x1b[97m` | `#e8e8f0` | Walls, metal surfaces, menu borders |
| `blood` | `\x1b[91m` | `#ff2244` | Damage, critical HP, melee hit flash |
| `static` | `\x1b[90m` | `#5a5a6a` | Glitch/corruption flicker, unidentified items |
| `warning` | `\x1b[93m` | `#ffd000` | Heat mid-tier, wrath simmering, low ammo |
| `corpo_gold` | `\x1b[33m` | `#c9a227` | Credits, corps, branded gear, shop UI |

### 3.2 Approved UI tokens (architect sign-off ✅)

Added to `ColorToken` in `src/core/types.ts` and validated in `src/gen/tiles.ts`:

| Token | ANSI | Hex ref | Use |
|-------|------|---------|-----|
| `sickly_green` | `\x1b[92m` + dim | `#66aa44` | Hazard tiles, corruption meter fill, toxic zones |
| `dim` | `\x1b[2;37m` | `#606068` | Disabled menu options, faint chrome |
| `netrunner_blue` | `\x1b[94m` | `#4488ff` | Jack-in overlay, hack target highlights |

### 3.3 Semantic color rules

```
Tile terrain     → content tile color (usually default/chrome)
Tile + hazard    → sickly_green (overrides)
Item unidentified→ static + "?" prefix in inventory
Item identified  → corpo_gold (gear) or neon_magenta (augment chip)
Player damaged   → flash blood on @ for 1 frame (EntityDamaged)
Heat ≥ threshold → meter shifts: default → warning → blood
Wrath active     → patron line pulses blood; simmering = warning (+ ⚠ suffix)
Augment illegal  → slot border neon_magenta; purist_banned tag = static strikethrough in menu
```

---

## 4. Menu Sketches

### 4.1 Inventory (`[i]`)

Reads `InventoryComponent.itemIds` → resolves `ItemInstance` + `ItemDefinition` via content loader.

```
┌─ INVENTORY (14/20) ─────────────────────────────┐
│ > a) Smartlink MkII        [weapon mod]  ?     │  ← identified: false → static
│   b) Trauma patch x2       [consumable]        │
│   c) Unmarked chip         [augment_chip]  ?   │
│   d) Diagnostic kit        [scanner]           │
├────────────────────────────────────────────────┤
│ [Enter] use/equip  [d]rop  [q]uit              │
└────────────────────────────────────────────────┘
```

Unidentified: show `unknownName` from `ItemDefinition`, `?` suffix, `static` color.

### 4.2 Augment install / remove (`[a]`)

Reads `AugmentSlotsComponent` + `CyberCorruptionComponent`. Install/remove emits `ActionIntent` `{ kind: 'install_augment' | 'remove_augment' }`.

```
┌─ AUGMENT SLOTS ────────────────────────────────────────────┐
│ CORRUPTION  ████████░░░░░░░░░░  18 / 40                    │
├──────────┬─────────────────────────────────────────────────┤
│ NEURAL   │ ◆ Black ICE dampener     (+4 corrupt) [rm]     │
│ COMBAT   │ ◆ Reflex booster         (+6 corrupt) [rm]     │
│ SKELETAL │ ░ empty                  [install chip]         │
│ DERMAL   │ ◆ Subdermal plating      (+3 corrupt) [rm]     │
├──────────┴─────────────────────────────────────────────────┤
│ Chips in bag: [1] Ghostwire v3  [2] Synapse burn  (+8!)    │
│ [1-9] install  [r] remove  [q] back                          │
└────────────────────────────────────────────────────────────┘
```

`(+N corrupt)` from `AugmentDefinition.corruptionCost`. Slot capacity from `slotCapacity` (A8 — per-chassis layout from content).

### 4.3 Character creation (pre-run)

Sets `RunMeta.chassisId` + `RunMeta.originId`. Loads `data/chassis/*.json`, `data/origins/*.json`.

```
┌─ CHASSIS ──────────────────────────────────────────────────┐
│ > [1] MEAT          high HP, fewer augment slots           │
│   [2] CYBORG        balanced slots, +corruption resist     │
│   [3] FULL-CONV     max slots, low HP, +heat on move       │
├─ ORIGIN ───────────────────────────────────────────────────┤
│ > [1] Street Samurai   melee/gunplay apt                     │
│   [2] Netrunner        hacking apt, jack-in starter        │
│   [3] Corpo Defector   stealth, corpo_gold rep penalty     │
├────────────────────────────────────────────────────────────┤
│ Preview: HP 45  Slots N:1 C:1 S:0 D:1  Skills: ...         │
│ [Enter] confirm   [Esc] back                               │
└────────────────────────────────────────────────────────────┘
```

---

## 5. Patron standing UI (A3 — single active patron)

**Decision (Q1 / A3):** One active patron at a time (DCSS god analog). `FactionStandingState.entries` holds a **single** `FactionStandingEntry`; switching patron replaces it. NPC hostility factions use `FactionAffiliationComponent` only — no player standing row.

**HUD (line 2, shipped in `src/ui/hud.ts`):**

```
PATRON: RIP +12          wrath none
PATRON: RIP +12⚠         wrath simmering
PATRON: RIP +12!!        wrath active
PATRON: ---              no patron chosen
```

Abbrev map: [`id-registry.md`](id-registry.md) §2.2 — implemented as `FACTION_ABBREV` in `hud.ts` (`RIP` → `ripper_doc`, `PUR` → `purist`, `NEO` → `neon_church`, `CRP` → `corpo`, `MUN` → `municipal_watch`; fallback: first 3 chars of `factionId`).

**Do not** render a multi-faction strip (`FACTIONS: RIP … │ PUR …`).

Optional full panel (`[p]` patronage — future stub):

```
┌─ PATRONAGE ────────────────────────────────────────────────┐
│ Ripper Collective    ████████░░  12/20   boons: 2          │
│ WRATH: none                                                │
└────────────────────────────────────────────────────────────┘
```

`WrathTriggered` / `StandingChanged` → update patron line; flash on wrath (`colorizeReverse` in `formatPatronLine`).

---

## 6. Resolved & open flags

| ID | Issue | UI impact | Status |
|----|-------|-----------|--------|
| **Credits (Q3)** | Currency schema | HUD shows `¤ {StatsComponent.credits}` | **Resolved** — [ARCHITECTURE.md §3.5.2](../ARCHITECTURE.md#352-credits-resolved--q3), `src/ui/hud.ts` |
| **A3 (Q1)** | Single vs multi patron | One `PATRON:` line, not multi-faction strip | **Resolved** — [ARCHITECTURE.md A3](../ARCHITECTURE.md#10-flagged-ambiguities-need-productlead-decision), `getActivePatron()` |
| **A8** | Chassis slot counts | Char-create + augment menu | **Resolved** — indexed slot keys |
| **ColorToken** | `sickly_green`, `dim`, `netrunner_blue` | Hazard/corruption/hack UI | **Resolved** — in `types.ts` |
| **Fog glyph** | UI vs gen unexplored | Must match `tiles.json` legend | **Resolved** — space default (§1.3) |
| **tiles.json** | Map content | `data/floors/tiles.json` exists | **Resolved** |

---

## 7. Summary

- **Pipeline:** Event-driven, layered compositor, `ColorToken` → ANSI, camera on player, fog from `exploredMemory` + `tiles.json` legend.
- **HUD:** HP, Heat, **credits** (`StatsComponent.credits`), turn, floor, augment strip (N/O/C/S/D/V), corruption, **single patron line**, message log, input hints.
- **Palette:** Eleven `ColorToken` values (eight base + three UI-approved).
- **Menus:** Inventory, augments, and char creation are overlays that read `WorldState` and emit standard `ActionIntent`s.
- **Demo:** `npm run ui:demo` — see `src/ui/demo.ts`.
