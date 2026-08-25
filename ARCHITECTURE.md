# CYBERDELVER — System Architecture

> **Audience:** All implementation agents (map, combat, items/augments, factions, UI, AI, generation, balance).  
> **Authority:** This document owns the game loop, entity-component contracts, save/load schema, and subsystem boundaries.  
> **Design source:** [`docs/design.md`](docs/design.md)

---

## 1. Architectural Overview

CYBERDELVER is a discrete turn-based roguelike. Game logic lives in **`src/`** (TypeScript). All tunable content lives in **`data/`** (JSON/YAML) and is loaded through content interfaces — never hardcoded in logic.

```
┌─────────────────────────────────────────────────────────────┐
│                         GameEngine                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌─────────────┐ │
│  │GameClock │  │ WorldState│  │ EventBus │  │ SaveManager │ │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └─────────────┘ │
│       │             │             │                          │
│  ┌────▼─────────────▼─────────────▼──────────────────────┐ │
│  │                    TurnPipeline                          │ │
│  └────┬─────────────┬─────────────┬─────────────┬─────────┘ │
│       │             │             │             │           │
│  ┌────▼───┐   ┌─────▼────┐  ┌─────▼────┐  ┌────▼─────┐      │
│  │ Map    │   │ Combat   │  │ Items/   │  │ Factions │      │
│  │ Subsys │   │ Subsys   │  │ Augments │  │ Subsys   │      │
│  └────────┘   └──────────┘  └──────────┘  └──────────┘      │
│       ▲             ▲             ▲             ▲           │
│       └─────────────┴─────────────┴─────────────┘           │
│              Interfaces (stubs in src/interfaces/)           │
└─────────────────────────────────────────────────────────────┘
                              │
                       ┌──────▼──────┐
                       │  UI Layer   │  (renders EventBus, sends ActionIntent)
                       └─────────────┘
```

**Principle:** Subsystems do not call each other directly. They communicate through **`WorldState`** mutations and **`GameEvent`** emissions orchestrated by **`TurnPipeline`**.

---

## 2. Turn / Tick Model

### 2.1 DCSS Parallel: Energy + Aut

CYBERDELVER uses DCSS's **energy-based turn model**, not a strict "everyone moves once" round robin.

| Concept | DCSS | CYBERDELVER |
|---------|------|-------------|
| Time unit | `aut` (arbitrary units) | `aut` |
| Actor speed | monster/player speed | `TurnActor.speed` (100 = baseline) |
| Action cost | weapon/move/spell cost in aut | `ActionDescriptor.autCost` |
| Energy gain per aut | `speed * 10` (DCSS internal) | `speed * ENERGY_PER_AUT` (see `clock.ts`) |
| Player turn | player acts when `energy >= action cost` | same |

**Baseline constants** (tunable in `data/balance/clock.json`, stub defaults in code):

- `ENERGY_PER_AUT = 10`
- `BASELINE_SPEED = 100`
- `BASE_MOVE_COST = 10 aut` (equivalent to DCSS quick blade baseline; balance agent owns final values)

An entity with `speed 200` accumulates energy twice as fast and therefore acts more often per wall-clock "world time."

### 2.2 World Clock vs Player Turn Counter

Two counters serve different purposes:

| Field | Scope | Advances when |
|-------|-------|---------------|
| `worldAut` | Global, monotonic | Every resolved action (player or NPC) |
| `playerTurnIndex` | Run-scoped | Only when the **player** completes an action |
| `floorHeat` | Per-floor | See §2.4; resets on floor change |

`worldAut` drives NPC scheduling. `playerTurnIndex` drives UI turn count, some cooldowns, and analytics.

### 2.3 Turn Pipeline (single player action)

```
Player submits ActionIntent
        │
        ▼
┌─ 1. Validate intent ─────────────────────────────────────────┐
│  Route by ActionKind → owning resolver (§2.3.1)                │
│  Stun / turn_actor gates checked by owner or pipeline first    │
└──────────────────────────┬─────────────────────────────────────┘
                           ▼
┌─ 2. Resolve immediate effects ──────────────────────────────┐
│  Same owner as step 1 — only that resolver's resolve() runs  │
│  Mutates: WorldState, Entity components                      │
│  Emits: GameEvent[] (damage, pickup, identify, etc.)         │
└──────────────────────────┬─────────────────────────────────────┘
                           ▼
┌─ 3. Advance clock for player action ────────────────────────┐
│  worldAut += action.autCost                                  │
│  player.energy -= action.autCost * ENERGY_PER_AUT / speed   │
│  playerTurnIndex++                                           │
│  floorHeat += action.heatGenerated (via IHeatRules)          │
└──────────────────────────┬─────────────────────────────────────┘
                           ▼
┌─ 4. NPC energy tick loop ─────────────────────────────────────┐
│  Repeat until player.energy >= cheapest available action:    │
│    - Each NPC gains energy proportional to elapsed aut       │
│    - NPCs with energy >= next action cost act via IEnemyAI   │
│    - Each NPC action advances worldAut & may generate Heat   │
│  Safety cap: MAX_NPC_ACTIONS_PER_PLAYER_TURN (default 500)   │
└──────────────────────────┬─────────────────────────────────────┘
                           ▼
┌─ 5. Post-tick housekeeping ─────────────────────────────────┐
│  - IHeatRules.checkThresholds → HeatThresholdCrossed +       │
│    HeatSpawnRequest → IHeatSpawnHandler (A4)                 │
│  - Status effect ticks (DoT, stun countdown) at aut boundaries│
│  - IFactionRules.onTurnEnd()                                 │
│  - Restore player energy floor to 0 (carry overflow)         │
└──────────────────────────┬─────────────────────────────────────┘
                           ▼
                  Emit TurnComplete event → UI
```

#### 2.3.1 ActionKind → validator / resolver routing

| ActionKind | Owner | Validates via |
|------------|-------|---------------|
| `move`, `wait`, `autoexplore_step` | Map | `IMapQuery.canPerform` |
| `attack`, `fire`, `hack`, `jack_in`, `jack_out`, `break_door` | Combat | `ICombatResolver.canPerform` |
| `use_item`, `equip`, `unequip`, `pickup`, `drop`, `install_augment`, `remove_augment`, `invoke_augment` | Items | `IItemResolver.canPerform` |
| `invoke_boon` | Factions | `IFactionRules` (via combat/items stub until dedicated hook) |

**Rule:** Turn pipeline validates and resolves through **one owner** per intent. An intent is rejected only if its **owner** rejects — not when unrelated resolvers reject.

Move validation: passability, bounds, occupancy, stun — Map agent via `IMapQuery.canPerform`.

**Autoexplore / repeat:** UI sends a *sequence* of `ActionIntent`s; each intent runs the full pipeline. The engine does not batch-skip validation.

**Wait / rest:** Valid action with `autCost` and optional `heatGenerated: 0`.

### 2.4 Heat Clock (Hunger Analog)

Heat is **floor-scoped pressure to descend**, separate from but coupled to `worldAut`.

```
floorHeat ∈ [0, HEAT_MAX]   // default HEAT_MAX = 1000, content-tuned
```

| Source | Owner | Notes |
|--------|-------|-------|
| Action heat deltas | `IHeatRules` | Combat, gunfire, failed hack, breaking doors |
| Passive floor drift | `IHeatRules` | Optional per-floor `idleHeatPer100Aut` |
| Reduction | `IHeatRules` | Stealth consumables, certain augments (balance) |
| Threshold effects | `IHeatRules` | Stronger spawns, faction patrols, alarms |

Heat does **not** consume aut by itself. It accrues as a side effect of actions and passive drift while the player remains on a floor.

**Scheduling note:** Heat threshold checks run at step 5 of the pipeline, after NPC ticks for that player action.

#### 2.4.1 Glossary — three "Heat / overheat" terms

| Term | Subsystem | Meaning |
|------|-----------|---------|
| **floor Heat** | `IHeatRules`, `WorldState.heat`, HUD meter | Descend-pressure clock (DCSS hunger analog). Range `0..HEAT_MAX`. |
| **weapon overheat** | weapon `ContentEffect` id `overheat` | Per-weapon cook-off / misfire track on the item instance. **Never** modifies floor Heat. |
| **status overheat** | `StatusEffectsComponent`, combat DoT | Actor DoT effect id `overheat` (stacks × magnitude, thermal). **Never** modifies floor Heat. |

Combat must not apply weapon overheat or status overheat to `floorHeat`. See [`docs/combat-consumption.md`](docs/combat-consumption.md).

#### 2.4.2 Heat action lookup (`IHeatRules`)

`IHeatRules.heatForAction` resolves from **`ActionKind` + optional `payload`**, not parallel string keys. Legacy `data/balance/heat.json` `actionHeat` keys map as:

| Legacy key | Resolution |
|------------|------------|
| `attack_melee` | `ActionKind: attack` |
| `fire_gun` | `ActionKind: fire` |
| `hack_fail` | `ActionKind: hack` with failed outcome |
| `break_door` | `ActionKind: break_door` |

Weapon/hack defs may override via `weapon.heatGenerated` / `hack.heatGenerated` / `hack.heatOnFail`.

### 2.5 Simultaneous Effects & Priority

When multiple entities act within one player turn, ordering is:

1. Player action (always first)
2. NPC actions in ascending `entityId` order (deterministic; same on save/load)
3. Within one NPC: AI chooses one action atomically

Environmental effects (DoT, cloud damage) resolve at aut boundaries via `IStatusEffectScheduler` (combat agent implements).

---

## 3. Entity-Component Model

CYBERDELVER uses a **typed component map** (not a full archetype ECS). Entities are bags of components keyed by `ComponentKind`. Systems query via `WorldState` helpers.

### 3.1 Identity

```typescript
EntityId = string   // UUID v4, stable across save/load
```

Every actor, projectile anchor, and interactable tile entity has an `EntityId`. Items **on the ground** are `ItemInstance` records in `FloorCell.items[]` (**A2 resolved** — not loot entities).

### 3.2 Core Components

| Component | On | Purpose |
|-----------|-----|---------|
| `PositionComponent` | actors, some objects | `floorId`, `x`, `y` |
| `RenderableComponent` | visible things | ASCII glyph + ANSI color tokens |
| `StatsComponent` | actors | HP, stats, derived combat values |
| `TurnActorComponent` | turn-taking entities | speed, energy, stun, action blockers |
| `PlayerTag` | player | marker |
| `MonsterTag` + `MonsterDefRef` | enemies | links to `data/enemies/*.json` |
| `InventoryComponent` | actors w/ inventory | item instance IDs |
| `EquipmentComponent` | actors | slot → item instance ID |
| `AugmentSlotsComponent` | player (others TBD) | slot → installed augment |
| `FactionAffiliationComponent` | NPCs | optional faction + hostility mask |
| `AIComponent` | NPCs | `behaviorId` + blackboard |
| `MemoryComponent` | player | discovered enemy types (autoexplore memory) |
| `SkillsComponent` | player | DCSS-style skill levels + XP debt |
| `StatusEffectsComponent` | actors | timed effects |
| `NetrunnerComponent` | optional | jack-in state (see Ambiguities) |

Full TypeScript definitions: `src/entities/components.ts`.

### 3.3 Entity Record

```typescript
interface Entity {
  id: EntityId;
  components: Partial<Record<ComponentKind, Component>>;
  // 'partial' allows sparse entities; systems must guard absence
}
```

### 3.4 Item Model

Items exist as **`ItemInstance`** (runtime) separate from **`ItemDefinition`** (content).

| Layer | Location | Contains |
|-------|----------|----------|
| Definition | `data/items/*.json` | base stats, slots, tags |
| Instance | `WorldState.itemInstances` | defId, quantity, identification, mods, durability |
| Ground placement | `FloorCell.items[]` | `ItemInstanceId[]` on cell (A2) |
| Inventory | `InventoryComponent.itemIds` | ordered list |

**Identification:** `ItemInstance.identified: boolean | 'partial'` — full rules owned by items agent via `IItemResolver`.

### 3.5 Augment Model

Augments are **`AugmentDefinition`** (content) + **`InstalledAugment`** (runtime).

- Installed in `AugmentSlotsComponent.slots` keyed by slot ref (`neural`, or `neural_0`, `neural_1` when capacity > 1 — **A8 resolved**, see §3.5.1).
- Contribute to **`CyberCorruptionComponent`** (player) via `IAugmentRules` (items/augments agent).
- May grant active abilities (cooldowns tracked on instance).

#### 3.5.1 Augment slot keys (A8)

`slotCapacity` per kind from chassis content (`data/augments/slots.json`). Install keys:

| `slotCapacity[kind]` | Key in `slots` |
|----------------------|----------------|
| 1 | bare kind, e.g. `neural` |
| n > 1 | `{kind}_{index}` zero-based, e.g. `neural_0`, `neural_1` |

Save schema stores `slots` as flat string keys — no migration needed for v1.

#### 3.5.2 Credits (resolved — Q3)

Player **`StatsComponent.credits: number`** — spendable currency for shops/loot economy. Default 0 at run start; Balance/Items agents own sources and sinks. UI reads from player stats (see `docs/ui.md`). Not a separate inventory item in v1.

### 3.6 Faction Standing

Player has **`FactionStandingState`** (singleton on `WorldState`, not a component):

```typescript
interface FactionStandingEntry {
  factionId: FactionId;
  standing: number;          // piety analog, 0..MAX
  wrath: WrathState;         // none | simmering | active
  unlockedBoonIds: string[];
}
```

Faction **definitions** (`data/factions/*.json`) declare thresholds, boons, wrath triggers. Behavior via `IFactionRules` interface.

---

## 4. World State

`WorldState` is the authoritative in-memory snapshot:

```
WorldState
├── meta            RunMeta (seed, schemaVersion, playTimeMs)
├── clock           GameClock (worldAut, playerTurnIndex)
├── playerId        EntityId
├── entities        Map<EntityId, Entity>
├── itemInstances   Map<ItemInstanceId, ItemInstance>
├── floors          Map<FloorId, FloorState>
├── currentFloorId  FloorId
├── heat            Map<FloorId, number>
├── factionStandings FactionStandingState
├── skillState      (embedded in player SkillsComponent)
├── exploredMemory  Map<FloorId, ExploredTileSet>
└── rngStreams      SerializableRNG (seed + counters per domain)
```

Map topology, vault placement, and branch portals live in `FloorState`, produced by `IDungeonGenerator`.

#### 4.1 Fog-of-war rendering (canonical)

Authoritative fog glyphs come from **`data/floors/tiles.json` legend**, not hardcoded UI choices:

| Fog state | Glyph | Color |
|-----------|-------|-------|
| `unexplored` | `legend.unexploredGlyph` (default: space) | `legend.unexploredColor` |
| `seen` | tile `fogGlyph` (default: `,`) | `legend.seenColor` |
| `visited` | tile `glyph` | tile `color` |

UI (`src/ui/`) and gen debug renderer (`src/gen/renderer.ts`) **must match** this content-driven rule. Do not use `#` in `dim` for unexplored unless `tiles.json` legend is updated.

Autoexplore frontier: passable, not visited, 4-adjacent to visited passable tile (`docs/generation.md`).

---

## 5. Subsystem Interfaces (Do Not Implement Here)

| Interface | Agent | Responsibility |
|-----------|-------|----------------|
| `IDungeonGenerator` | Map/Gen | Create `FloorState`, branches, stairs |
| `IMapQuery` | Map | Passability, LOS, cover, tile queries |
| `IEnemyAI` | AI | Choose `ActionIntent` for NPC |
| `ICombatResolver` | Combat | Hit/miss, damage, deaths |
| `IItemResolver` | Items | Use, equip, identify, augment install |
| `IAugmentRules` | Items/Augments | Corruption, slot validation |
| `IFactionRules` | Factions | Standing deltas, boons, wrath |
| `IHeatRules` | Balance/Combat | heat deltas, thresholds, spawns |
| `IContentLoader` | Balance | Load & validate `data/` |
| `IStatusEffectScheduler` | Combat | DoT/HoT per aut |

Stub files under `src/interfaces/`. **Implementations must not change these contracts without architect review.**

---

## 6. Action Model

All gameplay verbs express as **`ActionIntent`**:

```typescript
interface ActionIntent {
  actorId: EntityId;
  kind: ActionKind;           // 'move' | 'attack' | 'use_item' | 'hack' | ...
  target?: ActionTarget;      // entity, tile, item instance
  payload?: Record<string, unknown>;  // kind-specific; typed wrappers encouraged
}
```

Each `ActionKind` maps to an **`ActionDescriptor`** (aut cost, noise/heat, legal requirements). Descriptors come from content + actor state via resolver queries.

**Augment actives:** prefer `ActionKind: invoke_augment` with `payload: { slotKey, abilityId }`. Fallback: `use_item` with `payload: { source: 'augment', slotKey, abilityId }`.

**Routing table:** §2.3.1.

---

## 7. Save / Load Schema

### 7.1 Format

- **Encoding:** JSON, UTF-8
- **Filename:** `cyberdelver_save_<slot>.json` (UI agent owns paths)
- **Versioning:** Semantic `schemaVersion` in save root; migrations in `src/save/migrations/`

### 7.2 Root Document (`SaveFileV1`)

See `src/save/schema.ts` for full typed schema. Summary:

```json
{
  "schemaVersion": 1,
  "meta": { "seed": "...", "createdAt": "ISO-8601", "playTimeMs": 0 },
  "clock": { "worldAut": 0, "playerTurnIndex": 0 },
  "playerId": "uuid",
  "currentFloorId": "undercity:3",
  "entities": [ /* serialized Entity[] */ ],
  "itemInstances": [ /* serialized ItemInstance[] */ ],
  "floors": [ /* serialized FloorState[] */ ],
  "heat": { "undercity:3": 120 },
  "factionStandings": { "entries": [ /* ... */ ] },
  "exploredMemory": { /* per-floor bitsets or RLE */ },
  "rng": { "masterSeed": "...", "streams": { "combat": 42, "spawn": 17 } }
}
```

**Rules:**

1. Maps serialize as arrays of entries; loader rebuilds `Map`.
2. `EntityId` / `ItemInstanceId` preserved exactly — no renumbering.
3. Unidentified items save `{ identified: false, appearanceSeed: N }` only; no leaking true stats.
4. Saves rejected if `schemaVersion` > engine supported version.

### 7.3 What Is Not Saved

- UI transient state (menus, animations)
- Computed pathfinding caches
- Dead entities (stripped on save unless corpse mechanic added later)

---

## 8. Content Layout (`data/`)

```
data/
├── balance/        clock.json, heat.json
├── chassis/        meat.json, cyborg.json, ...
├── origins/        street_samurai.json, ...
├── enemies/
├── items/
├── augments/
├── factions/
├── floors/         floor blueprints, branch configs
└── vaults/
```

Loaded through `IContentLoader`. Validation schemas (JSON Schema or zod) are the balance agent's responsibility; architect defines **IDs and cross-reference shape** only.

---

## 9. Event Bus

`GameEvent` union type (`src/events/events.ts`) is the UI's subscription contract:

- `TurnComplete`
- `EntityMoved`, `EntityDamaged`, `EntityDied`
- `ItemPickedUp`, `ItemIdentified`
- `AugmentInstalled`, `AugmentRemoved`, `CorruptionChanged`
- `StandingChanged`, `WrathTriggered`
- `HeatThresholdCrossed`
- `MessageLog` (flavor / feedback)
- `ActionRejected`

Events are **facts after resolution**, not commands.

**Combat data contract:** [`docs/combat-consumption.md`](docs/combat-consumption.md) — supersedes `docs/combat.md` §2.

**ID authority:** [`docs/id-registry.md`](docs/id-registry.md).

---

## 10. Ambiguities — resolved / deferred

| ID | Status | Decision |
|----|--------|----------|
| **A1** | **DEFERRED** | v1 assumes **tactical overlay** hacking on current floor (LOS entity/tile). `NetrunnerComponent` tracks jack-in state only. **Separate netrunning deck map deferred** (Q4 — no v1 work). |
| **A2** | **RESOLVED** | Ground loot = `FloorCell.items: ItemInstanceId[]`. No loot entities in v1. |
| **A3** | **RESOLVED** | **Single active patron** (DCSS god analog). `FactionStandingState` tracks one patron `FactionStandingEntry` at a time; switching patron replaces the entry. NPC hostility factions (`municipal_watch`, etc.) use `FactionAffiliationComponent` only — no player standing. UI shows one patron line + wrath, not a multi-faction strip. |
| **A4** | **RESOLVED** | `IHeatRules.checkThresholds` emits `HeatThresholdCrossed`; spawn placement via `HeatSpawnRequest` → `IHeatSpawnHandler` (Gen `HeatSpawnPlacer`). No direct entity spawn in heat rules. |
| **A5** | **DEFERRED** | v1: **no corpse entities**. Death strips `turn_actor`/`ai`; loot drops to ground items (A2). |
| **A6** | **RESOLVED** | **Train-on-use** (DCSS default). Successful combat/hack actions call skill training in owning resolver. |
| **A7** | **RESOLVED** | Branch floors **persist** in `WorldState.floors`; `onBranchReentry` restores saved state or regenerates if absent (`docs/generation.md`). |
| **A8** | **RESOLVED** | Indexed slot keys: `{kind}` when capacity 1, `{kind}_{n}` when capacity > 1. See §3.5.1. |

### Product decisions (Command Center — 2026-08-25)

| # | Decision |
|---|----------|
| Q1 | **Single active patron** — one patron standing at a time; UI patron strip not multi-faction. |
| Q2 | **Add `killteam_captain`** to `data/enemies/catalog.json`; use for `floor_lockdown_alarm` heat spawn. |
| Q3 | **`StatsComponent.credits: number`** on player — UI displays numeric credits (not `¤ ---`). |
| Q4 | **Defer separate netrunning deck map** — v1 stays tactical overlay (A1 unchanged). |

**Follow-up (builder agents):** Enemies Agent adds `killteam_captain`; Architect adds `credits` to `StatsComponent` type; Factions Agent implements single-patron rules; UI Agent simplifies HUD faction row per A3.

---

## 11. File Index

| Path | Role |
|------|------|
| `src/core/types.ts` | Branded IDs, shared enums |
| `src/core/clock.ts` | GameClock, energy math |
| `src/core/world.ts` | WorldState container |
| `src/core/turn-pipeline.ts` | Pipeline orchestration (stub) |
| `src/entities/entity.ts` | Entity type + helpers |
| `src/entities/components.ts` | All component interfaces |
| `src/items/item.ts` | ItemInstance, definitions ref |
| `src/items/augment.ts` | Augment types |
| `src/factions/standing.ts` | Faction standing types |
| `src/save/schema.ts` | SaveFileV1 schema |
| `src/events/events.ts` | GameEvent union |
| `src/interfaces/*.ts` | Subsystem contracts |
| `src/index.ts` | Public exports |

---

## 12. Implementation Order (Suggested)

1. `WorldState` + component types + save schema
2. `TurnPipeline` skeleton wired to clock
3. `IMapQuery` mock + player move action end-to-end
4. `IContentLoader` + one sample JSON per category
5. UI reads `GameEvent`s
6. Parallel agent work against interfaces

---

## 13. Cross-agent contract index

| Topic | Authoritative doc / type |
|-------|-------------------------|
| Combat reads items/augments | [`docs/combat-consumption.md`](docs/combat-consumption.md) |
| Monster & faction IDs | [`docs/id-registry.md`](docs/id-registry.md) |
| Item/augment shapes | `src/items/item.ts`, `src/items/augment.ts`, `src/items/effects.ts` |
| Corruption thresholds | `data/augments/corruption.json` + `src/items/corruption.ts` |
| Cover → EV | `IMapQuery.coverAt` + mapping in combat-consumption §9 |
| Heat spawn flow | A4: `IHeatRules` → `IHeatSpawnHandler` |
| Fog glyphs | `data/floors/tiles.json` legend + §4.1 |
| Turn validation routing | §2.3.1 |
| Gen spawn tables (wrong ids) | id-registry §1.2 — Gen agent retargets |
| Enemies heat packs | `data/enemies/spawn-tables.json` `heatPacks` |
| UI ColorTokens | `src/core/types.ts` + `src/gen/tiles.ts` |
| Stale combat item shape | `docs/combat.md` §2 — **deprecated**; use combat-consumption |

---

*Last updated: architect contract harmonization pass.*
