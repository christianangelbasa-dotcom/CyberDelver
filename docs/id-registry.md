# CYBERDELVER — ID Registry

> **Authority:** Architect Agent.  
> **Rule:** New content IDs must not collide with entries here. Cross-reference this file from spawn tables, heat packs, faction hooks, and UI display maps.

---

## 1. Monster definitions (`MonsterDefId`)

**Canonical source:** `data/enemies/catalog.json`

Convention: **snake_case** string matching `enemies[].id`.

### 1.1 Valid catalog IDs (current)

| defId | Depth (native) | Notes |
|-------|----------------|-------|
| `watcher_drone` | 1–2 | municipal security drone |
| `scrap_hound` | 1–2 | pack cyber-dog |
| `alley_stickman` | 1–2 | street gig merc |
| `jackrat` | 1–2 | netrunner |
| `patrol_drone` | 2–3 | heavier municipal drone |
| `corpo_contractor` | 2–3 | licensed corpo muscle |
| `vat_escapee` | 2–3 | black clinic experiment |
| `razor_hound` | 2–3 | corpo cyber-dog |
| `signal_witch` | 3 | netrunner |
| `killteam_captain` | 4–6 | corpo rapid-response lead; lockdown heat spawn |
| `weld_9` | 3 | **unique** municipal hunter |

**Spawn tables:** `data/enemies/spawn-tables.json` — already uses catalog IDs.

---

### 1.2 Invalid IDs — Gen agent must retarget (`data/floors/heat-spawn.json`)

These appear in `depthTables` but **not** in catalog. Gen agent updates JSON; architect does not edit gen data.

| Invalid id | Suggested catalog retarget | Confidence |
|------------|---------------------------|------------|
| `gutter_punk` | `alley_stickman` | high |
| `scrap_drone` | `watcher_drone` | high |
| `chem_rat` | `scrap_hound` | medium — or new entry |
| `boosted_thug` | `alley_stickman` | medium |
| `corpo_enforcer` | `corpo_contractor` | **high** — same role |
| `netghost` | `signal_witch` | medium |
| `ice_daemon` | `signal_witch` | low — Server Vaults may need new def |
| `sec_turret` | `watcher_drone` | low — may need new stationary def |
| `killteam_captain` | *(catalog)* | **resolved** — see §1.4 |
| `ripper_orderly` | `vat_escapee` | medium |
| `failed_chrome` | `vat_escapee` | medium |

---

### 1.3 Heat threshold `effectId` → catalog spawn mapping

| effectId | Current gen (`heat-spawn.json`) | **Authoritative mapping** |
|----------|--------------------------------|---------------------------|
| `spawn_patrol_drone` | `patrol_drone` | `patrol_drone` ✓ |
| `spawn_elite_squad` | `corpo_enforcer` | `corpo_contractor` ×2 + `patrol_drone` ×1 (matches `spawn-tables.json` `heatPacks`) |
| `floor_lockdown_alarm` | `killteam_captain` + extra `patrol_drone` | `killteam_captain` ×1 + `patrol_drone` ×1 (`spawn-tables.json` `heatPacks`; gen may add extra drones per `thresholdEffects`) |

Gen agent: update `thresholdEffects` in `data/floors/heat-spawn.json` to match the authoritative column.

Enemies agent: add `heatPacks` entry for `floor_lockdown_alarm` when catalog id exists.

---

### 1.4 Lockdown spawn — **RESOLVED (Q2, 2026-08-25)**

**Decision:** Add **`killteam_captain`** to `data/enemies/catalog.json` (Enemies Agent).

| effectId | Authoritative spawn |
|----------|---------------------|
| `floor_lockdown_alarm` | `killteam_captain` ×1 + extra `patrol_drone` ×[2,3] (per gen `thresholdEffects`) |

Enemies Agent: catalog entry + `heatPacks` row in `spawn-tables.json`. **Done (2026-08-25).**  
Gen Agent: retarget all invalid ids in `heat-spawn.json` per §1.2–1.3 (including `corpo_enforcer` → `corpo_contractor`).

---

## 2. Faction definitions (`FactionId`)

**Canonical convention:** **snake_case** (matches enemy `factionId` and item augment hooks).

**Canonical source:** `data/factions/*.json` (loaded via `src/factions/content.ts`).

### 2.1 Registered faction IDs

| FactionId | Used by | UI abbrev (display only) | Status |
|-----------|---------|--------------------------|--------|
| `ripper_doc` | Items augment hooks | `RIP` | patron def ✓ |
| `purist` | Items augment hooks | `PUR` | patron def ✓ |
| `neon_church` | UI patronage | `NEO` | patron def ✓ |
| `municipal_watch` | enemy catalog | `MUN` | NPC def ✓ |
| `corpo` | enemy catalog | `CRP` | NPC def ✓ |
| `black_clinic` | enemy catalog | `BLK` | NPC def ✓ |
| `street_gig` | enemy catalog | `GIG` | NPC def ✓ |
| `unaffiliated` | enemy catalog | — | **non-patron** — hostility only, no standing |

### 2.2 UI display map

UI shows 3-letter abbrev → full name from `data/factions/*.json` when loaded. Hardcoded mock names in `docs/ui.md` are **examples**, not authority.

| Abbrev | FactionId |
|--------|-----------|
| `RIP` | `ripper_doc` |
| `PUR` | `purist` |
| `NEO` | `neon_church` |
| `CRP` | `corpo` |
| `MUN` | `municipal_watch` |

### 2.3 Minimum faction defs (Factions Agent)

On disk (`data/factions/`):

**Patron factions (A3 — one active at a time):**

- `ripper_doc`
- `purist`
- `neon_church`

**NPC-only (FactionAffiliationComponent; no player standing):**

- `municipal_watch`
- `corpo`
- `black_clinic`
- `street_gig`

Do **not** invent boons/wrath numbers here — ids and namespace only.

---

## 3. Heat / balance effect IDs

| effectId | Subsystem | Purpose |
|----------|-----------|---------|
| `spawn_patrol_drone` | IHeatRules → IHeatSpawnHandler | threshold @ 200 heat |
| `spawn_elite_squad` | same | threshold @ 500 |
| `floor_lockdown_alarm` | same | threshold @ 800 |

---

## 4. Augment slot kinds

**Canonical source:** `data/augments/slots.json` → `slots[].id`

| Slot kind | HUD letter (UI convention) |
|-----------|----------------------------|
| `neural` | N |
| `ocular` | O |
| `combat` | C |
| `skeletal` | S |
| `dermal` | D |
| `cardiovascular` | V |

---

## 5. ActionKind registry

See `src/core/types.ts`. Heat-relevant kinds documented in [`combat-consumption.md`](combat-consumption.md) §8.

---

*Architect harmonization pass — 2026-08-25.*
