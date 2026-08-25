# CYBERDELVER — Combat Data Consumption Contract

> **Authority:** Architect Agent (contract harmonization pass).  
> **Supersedes:** [`docs/combat.md`](combat.md) §2 (Items/Augment consumption).  
> **Combat Agent:** Implement `ICombatResolver` against **this document**, not `baseProperties` bags.

---

## 1. Source of truth

| Data | Location | Combat reads |
|------|----------|--------------|
| Weapons | `ItemDefinition.weapon` | `WeaponProperties` |
| Hacking tools | `ItemDefinition.hack` | `HackToolProperties` |
| Weapon mods | `ItemDefinition.weaponMod` + instance `properties.mods` | merged `ContentEffect[]` |
| Augment passives | `AugmentDefinition.passives` | `AugmentPassive` union (generic mods) |
| Augment actives | `AugmentDefinition.actives` | via `ActionKind: invoke_augment` or `use_item` payload |
| Augment triggers | `AugmentDefinition.triggers` | on event hooks during combat resolution |
| Corruption bands | `data/augments/corruption.json` | `CyberCorruptionComponent.level` + threshold `ContentEffect[]` |
| Combat logic flags | `data/items/combat-flags.json` | `ContentEffect.needsCombatLogic` |
| Enemies | `data/enemies/catalog.json` | stats, attacks (identity/range/tags — combat adds damage math) |

**Do not read** `ItemDefinition.baseProperties` or `AugmentDefinition.baseProperties` — those fields do not exist on shipped content.

Type definitions: `src/items/item.ts`, `src/items/augment.ts`, `src/items/effects.ts`.

---

## 2. Weapon resolution

Read equipped primary (or secondary) weapon from `EquipmentComponent` → `ItemInstance` → `ItemDefinition`.

### 2.1 Fields (`WeaponProperties`)

| Field | Combat use |
|-------|------------|
| `skill` | `SkillId` for attack stat (`melee` / `gunplay`) and training |
| `damage: DiceRoll` | Roll `{ dice, sides, bonus }` — **not** `damageMin`/`damageMax` |
| `damageType` | resist lookup (`physical`, `energy`, `thermal`, `emp`, …) |
| `toHitBonus` | flat to-hit modifier |
| `autCost` | `ActionDescriptor.autCost` / `autCostOverride` |
| `range` | max tiles for `fire`; melee uses 1 |
| `minSkill` | below this level: apply to-hit penalty / delay (balance table) |
| `noiseLevel` | AI noise + descriptor |
| `heatGenerated` | floor **Heat** via `IHeatRules` (see §8) |
| `handed` | two-handed blocks secondary slot |
| `effects: ContentEffect[]` | procs — resolve per §6 |

### 2.2 ActionKind mapping

| Player intent | Weapon check |
|---------------|--------------|
| `attack` | `weapon.skill === 'melee'` (or `hack_as_melee` effect overrides) |
| `fire` | ranged weapon (`category: ranged` or `weapon.range > 1`) |

Merge mod effects: for each `ItemInstance.properties.mods`, load mod def and append `weaponMod.effects`.

---

## 3. Hacking tools

Read `ItemDefinition.hack` (`HackToolProperties`):

| Field | Combat use |
|-------|------------|
| `iceDamage: DiceRoll` | opposed hack damage / ICE erosion |
| `range` | LOS check via `IMapQuery` |
| `autCost`, `minSkill`, `noiseLevel` | as weapons |
| `heatGenerated` | heat on **success** margin tiers |
| `heatOnFail` | heat when hack fails (maps to legacy `hack_fail` key — see §8) |
| `effects: ContentEffect[]` | e.g. `ice_pierce`, `silent_hack`, `hack_as_melee` |

**Ambiguity A1 (deferred):** v1 assumes **tactical overlay** — hack target is entity/tile on current floor in LOS. No separate deck map.

---

## 4. Augments

### 4.1 Passives (`AugmentPassive`)

Applied in derived-stat pass **before** rolls:

| Kind | Combat use |
|------|------------|
| `stat_mod` | ± might/finesse/tech |
| `skill_mod` | ± skill levels |
| `armor_mod` | +AC (see §5) |
| `damage_mod` / `to_hit_mod` | scoped by `against` |
| `aut_cost_mod`, `heat_mod`, `speed_mod`, `hp_max_mod` | action/economy |
| `corruption_resist` | Items/`IAugmentRules` only — not combat math |

Collect all installed augments from `AugmentSlotsComponent.slots` (keys per A8 — §7).

### 4.2 Actives

- Preferred: `ActionKind: invoke_augment` with `payload: { slotKey, abilityId }`.
- Fallback: `use_item` with `payload: { source: 'augment', slotKey, abilityId }`.
- Read `AugmentDefinition.actives[]` matching `abilityId` for `autCost`, `cooldownAut`, `heatGenerated`, `effect`.

### 4.3 Triggers

On combat events (`on_hit`, `on_crit`, `on_damage_taken`, `on_hack`, `on_kill`), roll `chance`, respect `cooldownAut` on `InstalledAugment.cooldowns`, apply `effect`.

---

## 5. Armor & evasion (no armor items yet)

**Current v1:** No `armor` category in `data/items/`. Do not read armor item blocks.

| Stat | v1 source | Future (Items adds armor category) |
|------|-----------|-------------------------------------|
| **EVASION** | `finesse` + `skillLevel('evasion')*2` + augment `to_hit_mod`/`stat_mod` + status + **cover EV** (§9) | + `ItemDefinition.armor.evasion - armor.evasionPenalty` |
| **ARMOR_CLASS** | sum of augment `armor_mod` passives + status (`shield_boost`) | + `ItemDefinition.armor.armorClass` |

When Items adds armor, expect:

```typescript
type ArmorProperties = {
  armorClass: number;
  evasion: number;
  evasionPenalty: number;
  resistTags?: string[];
};
```

on `ItemDefinition.armor`, equipped via `EquipmentSlotKind: 'armor'`.

---

## 6. ContentEffect resolution

Read `ContentEffect` from weapons, mods, augments, corruption thresholds:

```typescript
type ContentEffect = {
  id: EffectId;
  needsCombatLogic: boolean;
  target?: EffectTarget;
  params?: EffectParams;
};
```

- `needsCombatLogic: false` → apply generic stat/skill mod from `params` (Items vocabulary).
- `needsCombatLogic: true` → implement handler per `data/items/combat-flags.json` and handoff table in [`items-combat-handoff.md`](items-combat-handoff.md).

**Effect id `overheat` (weapon):** per-weapon cook-off meter on the **weapon instance** — **not** floor Heat, **not** status DoT `overheat`. See glossary in [`ARCHITECTURE.md`](../ARCHITECTURE.md) §2.4.

**Effect id `emp_burst`:** not `emp` — use shipped id `emp_burst`.

---

## 7. Augment slot keys (A8)

`AugmentSlotsComponent.slots` is `Partial<Record<string, InstalledAugment>>`:

| Capacity | Key convention | Example |
|----------|----------------|---------|
| 1 | bare slot kind | `neural` |
| >1 | `{kind}_{index}` zero-based | `neural_0`, `neural_1` |

Capacity from chassis → `slotCapacity` (see `data/augments/slots.json`).

---

## 8. Floor Heat vs action heat (`IHeatRules`)

`IHeatRules.heatForAction` keys off **`ActionKind` + `payload`**, not parallel string keys in `data/balance/heat.json`.

Legacy `actionHeat` key → resolution:

| `heat.json` key | Resolution |
|-----------------|------------|
| `move` | `ActionKind: move` |
| `wait` | `ActionKind: wait` |
| `attack_melee` | `ActionKind: attack` |
| `fire_gun` | `ActionKind: fire` |
| `hack_fail` | `ActionKind: hack` + `payload.outcome === 'failed'` **or** hack margin ≤ −1 |
| `break_door` | `ActionKind: break_door` |

Weapon heat: use `weapon.heatGenerated` / `hack.heatGenerated` when present; balance `actionHeat` is fallback defaults only.

---

## 9. Cover → EV bonus

**Decision:** Combat uses **`IMapQuery.coverAt` only** — no separate `coverModifier` API.

Read cover at **defender tile**:

| `coverAt` | EV bonus |
|-----------|----------|
| `none` | 0 |
| `half` | 8 |
| `full` | 15 |

```typescript
const cover = map.coverAt(world, floorId, targetX, targetY);
const coverEv = cover === 'full' ? 15 : cover === 'half' ? 8 : 0;
evadeTotal += coverEv;
```

Ranged attacks only; melee ignores cover unless content adds `ignoreCover` later.

---

## 10. Cyber-corruption in combat

**Authoritative model:** `data/augments/corruption.json` thresholds — **retire** ratio bands from `combat.md` §5.

1. `IAugmentRules` / Items compute `CyberCorruptionComponent.level` from installed augments.
2. Combat reads `level` and active threshold via `thresholdFor(level, config)` (`src/items/corruption.ts`).
3. Apply threshold `ContentEffect[]` where `needsCombatLogic: true`:

| Threshold id | Shipped combat effects |
|--------------|------------------------|
| `stable` | none |
| `flicker` | `stat_flicker` |
| `drain` | `stat_drain` |
| `glitch` | `glitch_misfire`, `random_stun` |
| `critical` | `forced_glitch_uninstall`, `permanent_stat_drain` |

**Do not duplicate** flat `corruptionHitDelta` / `corruptionDamageMultiplier` bands from old combat.md — derive fumble/hit penalties from the active threshold effects (`glitch_misfire` chance, etc.).

Corruption **meter accumulation** remains Items/`IAugmentRules` only.

---

## 11. Status effect `overheat` (DoT)

Distinct from weapon effect id `overheat`:

| Name | Owner | Meaning |
|------|-------|---------|
| **floor Heat** | `IHeatRules` / `WorldState.heat` | descend pressure meter |
| **weapon overheat** | weapon `ContentEffect` | per-weapon cook-off / misfire |
| **status `overheat`** | `StatusEffectsComponent` | DoT on actor (`stacks * magnitude`, thermal) |

Combat applies status `overheat` via `IStatusEffectScheduler` — never adds to `floorHeat`.

---

## 12. Enemy data

Load `MonsterDefId` from `data/enemies/catalog.json` only ([`id-registry.md`](id-registry.md)).

Combat adds damage dice to `attacks[]` — catalog ships identity, `kind`, `range`, `tags`, `autCost`, `noiseLevel` only.

For hack targets: use `stats.tech` as ICE baseline unless content adds `ice` field later (combat.md C3 — default `tech/2` fallback).

**Electronics flag:** use archetype / AI `flags` (e.g. `security_drone` archetype) for `emp_burst` / `hijack_drone` — not hardcoded defIds.

---

## 13. Derived stat formulas (unchanged intent)

```
MELEE_ATTACK  = might + skillLevel('melee') * 2 + passives/to_hit mods
GUN_ATTACK    = finesse + skillLevel('gunplay') * 2 + passives/to_hit mods
EVASION       = finesse + skillLevel('evasion') * 2 + coverEv + status + augment mods
ARMOR_CLASS   = sum(armor_mod passives) + status shield_boost
HACK_ATTACK   = tech + skillLevel('hacking') * 2 + hack tool bonuses + passives
ICE_DEFENSE   = tech + passives + status (target)
```

To-hit / damage pipeline: see `combat.md` §4 — formulas stand; **inputs** come from this contract.

---

## 14. Events combat must emit

Standard `GameEvent` union plus combat-driven:

- `EntityDamaged`, `EntityDied`, `MessageLog`
- `CorruptionChanged` — when threshold band changes (or coordinate with Items resolver)
- Heat via `CombatResult.heatOverride` — floor Heat only

---

*Architect harmonization pass — 2026-08-25.*
