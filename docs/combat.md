# CYBERDELVER — Combat Resolution Spec

> **Owner:** Combat Agent  
> **Authority:** Turn resolution, damage formulas, status effects, hacking-duel mechanics.  
> **Reads:** [`docs/design.md`](design.md), [`ARCHITECTURE.md`](../ARCHITECTURE.md)  
> **Item/augment consumption:** **[`docs/combat-consumption.md`](combat-consumption.md)** — authoritative. **§2 below is deprecated.**

> ⚠️ **Amendment (architect harmonization):** Do not implement against §2 `baseProperties` shapes. Shipped content uses `ItemDefinition.weapon`, `.hack`, `AugmentDefinition.passives/actives/triggers`, and `corruption.json` thresholds. Cover uses `IMapQuery.coverAt` → EV mapping. Corruption ratio bands in §5 are **retired** — use items threshold effects.

---

## 1. Boundaries

| Owns | Does not own |
|------|----------------|
| To-hit and damage rolls | Weapon/armor/augment base stat values in `data/` |
| Status effect application & tick rules | Augment install validation, corruption **meter** accumulation (`IAugmentRules`) |
| Hacking-duel opposed rolls | Hack target ICE stat **definitions** in enemy JSON |
| Corruption **combat effect resolution** (`needsCombatLogic` from thresholds) | Corruption delta on install (`corruptionDelta`) |
| `ICombatResolver`, `IStatusEffectScheduler` behavior | Heat threshold spawn content (`IHeatRules`) |

**Effect consumption contract:** See **[`docs/combat-consumption.md`](combat-consumption.md)**.

---

## 2. Items / Augment Data Consumption — DEPRECATED

**Superseded by [`docs/combat-consumption.md`](combat-consumption.md).** Retained for historical reference only; do not implement.

<details>
<summary>Deprecated §2 content (click to expand)</summary>

### 2.1 Weapons (`ItemDefinition.baseProperties`)

| Key | Type | Combat use |
|-----|------|------------|
| `damageMin`, `damageMax` | number | Base damage roll bounds |
| `accuracy` | number | Added to attacker's to-hit |
| `skill` | `'melee' \| 'gunplay'` | Which `SkillId` trains and contributes |
| `autCost` | number | Action time (override descriptor) |
| `noiseLevel` | ActionDescriptor['noiseLevel'] | Heat / AI hooks |
| `armorPenetration` | number | Reduces effective target AC (min 0) |
| `onHit` | `CombatEffectRef[]` | Proc status effects on hit |

### 2.2 Armor (`ItemDefinition.baseProperties`)

| Key | Type | Combat use |
|-----|------|------------|
| `armorClass` | number | Flat damage reduction (AC) |
| `evasion` | number | Added to defender EV |
| `evasionPenalty` | number | Subtracted from wearer EV when equipped |

### 2.3 Augments (`AugmentDefinition.baseProperties`)

| Key | Type | Combat use |
|-----|------|------------|
| `combatModifiers` | object | Flat bonuses applied in derived stat pass (see §3) |
| `onHit` | `CombatEffectRef[]` | Procs while augment installed |
| `overheatContribution` | number | Adds to overheat stack rate when augment actives fire |
| `hackBonus` | number | Added to hacking attack total |
| `iceBonus` | number | Added to ICE when entity is hack target |

```typescript
/** Items Agent defines effectId strings; combat resolves behavior via §6 table. */
type CombatEffectRef = {
  effectId: string;
  chance?: number;        // default 1.0
  durationAut?: number;   // default from status table
  stacks?: number;        // default 1
  magnitude?: number;     // effect-specific scalar
};
```

**Augment actives** (cooldowns on `InstalledAugment.cooldowns`) are invoked via `use_item` / payload; combat reads `activeCombat` from augment def:

| Key | Type | Combat use |
|-----|------|------------|
| `activeCombat.damageMin/Max` | number | Direct attack if applicable |
| `activeCombat.onHit` | `CombatEffectRef[]` | Procs on active use |
| `activeCombat.overheatStacks` | number | Overheat stacks added per use |

</details>

---

## 3. Derived Combat Stats

Computed at resolution time (cache optional on `StatsComponent`):

```
MELEE_ATTACK  = might + skillLevel('melee') * 2 + sum(combatModifiers.mightBonus)
GUN_ATTACK    = finesse + skillLevel('gunplay') * 2 + sum(combatModifiers.finesseBonus)
EVASION       = finesse + skillLevel('evasion') * 2 + armor.evasion - armor.evasionPenalty
                + sum(combatModifiers.evasionBonus)
ARMOR_CLASS   = sum(armor.armorClass) + sum(combatModifiers.armorBonus)
HACK_ATTACK   = tech + skillLevel('hacking') * 2 + sum(hackBonus) + sum(combatModifiers.hackBonus)
ICE_DEFENSE   = tech + sum(iceBonus) + sum(combatModifiers.iceBonus)   // target-side
```

Corruption modifiers (§5) apply **after** derived stats, only on the acting entity's offensive/defensive rolls.

---

## 4. To-Hit & Damage (DCSS Parallel)

Constants live in `data/balance/combat.json` (Balance Agent); defaults shown.

| Constant | Default | DCSS analog |
|----------|---------|-------------|
| `HIT_BASE` | 50 | Base hit % before skills |
| `HIT_SLOPE` | 2 | Per-point attack vs EV delta |
| `MIN_HIT` | 5 | Floor hit chance % |
| `MAX_HIT` | 95 | Cap hit chance % |
| `AC_PER_POINT` | 0.05 | Fractional damage retained per AC |

### 4.1 To-hit (melee & ranged)

```
attackStat  = (skill == 'melee') ? MELEE_ATTACK : GUN_ATTACK
attackTotal = attackStat + weapon.accuracy + situationalMods(attacker, target)
evadeTotal  = EVASION(target) + coverBonus(target) + situationalMods(target)

hitChance   = clamp(HIT_BASE + (attackTotal - evadeTotal) * HIT_SLOPE, MIN_HIT, MAX_HIT)
hitChance  += corruptionHitDelta(attacker)   // §5

roll        = rng('combat', 1..100)
hit         = roll <= hitChance
```

**Cover:** `IMapQuery.coverAt` at defender tile → EV bonus (none=0, half=8, full=15). See [`combat-consumption.md`](combat-consumption.md) §9.

**Situational mods:** flanking (+3 attack), stunned target (+10 attack), blind attacker (−10 attack) — from status table (§6).

### 4.2 Damage

```
if not hit:
  emit miss; optionally apply on-miss corruption glitch (§5)
  return

rawDamage = uniform(weapon.damageMin, weapon.damageMax)
rawDamage += floor(attackStat / 4)                    // skill-weighted bonus
rawDamage *= sumMultipliers(combatModifiers.damageMultiplier, statusMultipliers)
rawDamage *= corruptionDamageMultiplier(attacker)     // §5

effectiveAC = max(0, ARMOR_CLASS(target) - weapon.armorPenetration)
damage      = max(1, floor(rawDamage * (1 - effectiveAC * AC_PER_POINT)))

applyDamage(target, damage, damageType)
applyOnHitProcs(attacker, target, weapon.onHit + augment.onHit)
```

**Damage types** (`physical`, `energy`, `emp`, `thermal`) may modify AC effectiveness via content flags on armor (`resistTags`) — Items Agent defines tags; combat applies lookup table from `data/balance/resists.json` when present.

---

## 5. Cyber-Corruption Combat Modifiers — DEPRECATED

**Superseded by [`combat-consumption.md`](combat-consumption.md) §10** and `data/augments/corruption.json` threshold effects. Do not implement ratio bands below.

<details>
<summary>Deprecated §5 ratio bands (click to expand)</summary>

| Band | ρ | Combat effect |
|------|---|---------------|
| Clean | 0.00–0.25 | None |
| Glitch | 0.26–0.50 | `corruptionHitDelta = -2`; 5% **glitch fumble** on attack (action consumed, no damage) |
| Degraded | 0.51–0.75 | `corruptionHitDelta = -4`; overheat DoT ×1.5; 8% glitch fumble |
| Critical | 0.76–1.00 | `corruptionHitDelta = -8`; `corruptionDamageMultiplier = 0.85`; 12% glitch fumble; 5% **feedback** (attacker takes 25% of rolled damage on hit) |

```typescript
function corruptionHitDelta(actor: Entity): number { /* band lookup */ }
function corruptionDamageMultiplier(actor: Entity): number { /* 1.0 or 0.85 */ }
function rollGlitchFumble(actor: Entity): boolean { /* band % */ }
```

**Stat drain analog:** At Degraded+, each **player turn** (not NPC), 2% chance per 0.1 ρ above 0.5 to apply `corruption_drain` status (−1 might/finesse/tech, 500 aut, refreshes).

</details>

---

## 6. Status Effect Table

| effectId | Category | On apply | Per tick (each `tickThroughAut` boundary) | On expire | Stacks |
|----------|----------|----------|---------------------------------------------|-----------|--------|
| `emp` | CC | `turn_actor.stunTurns += ceil(durationAut / BASE_MOVE_AUT_COST)`; block `hack`, `fire`, `attack` | — | — | Refresh duration; max 1 |
| `overheat` | DoT (self) | — | `damage = stacks * magnitude` (default mag 2, thermal); target = host | — | Additive, max 10 |
| `burn` | DoT | — | `damage = stacks * 3` (thermal) | — | Additive, max 5 |
| `bleed` | DoT | — | `damage = stacks * 2` (physical) | — | Additive, max 5 |
| `hacked` | Debuff | −5 EV, −3 ICE; flag `netrunner.compromised` | — | Restore stats | Refresh |
| `hacked_lock` | CC | As `emp` but only from hack success tier 2+ | — | — | No stack |
| `trace` | Debuff | Next failed hack by target +15 heat | — | — | Max 1 |
| `shield_boost` | Buff | +5 AC | — | Remove AC | Refresh |
| `evasion_boost` | Buff | +8 EV | — | — | Refresh |
| `corruption_drain` | Debuff | −1 might, finesse, tech | — | Restore 1 each | Replaces |
| `augment_overclock` | Buff/self-harm | +20% damage dealt | Add 1 overheat stack | — | Max 3 |
| `glitch` | Flavor/combat | Next attack −15 hit | — | — | Max 1 |

**Duration:** Unless overridden by `CombatEffectRef.durationAut`, defaults:

| effectId | Default durationAut |
|----------|---------------------|
| `emp`, `hacked_lock` | 30 |
| `hacked`, `trace`, buffs | 100 |
| `overheat`, `burn`, `bleed` | 50 (tick every 10 aut) |
| `corruption_drain` | 500 |

**Tick rule:** `IStatusEffectScheduler.tickThroughAut(world, fromAut, toAut)` walks aut in steps of `STATUS_TICK_INTERVAL` (default 10). DoTs fire at each step; `remainingAut -= elapsed`. Expired effects removed. Emit `EntityDamaged` for DoT ticks.

**Overheat source:** Each augment active use adds `overheatStacks` (from augment data). Passive: if `installedAugmentCount(combat-tagged) > overheatThreshold` (from balance, default 3), add 1 overheat stack per 100 aut (accelerated × corruption band).

---

## 7. Hacking Duel Resolution

Hacking uses `ActionKind: 'hack'` with target entity or ICE-bearing object. **Tactical overlay** assumed until Ambiguity A1 resolves (architecture default).

### 7.1 Preconditions

- Attacker has `skillLevel('hacking') >= 1` or netrunner origin bonus
- LOS to target (`IMapQuery.hasLineOfSight`)
- Attacker not `emp` / `hacked_lock` stunned
- Target has `ICE_DEFENSE` > 0 **or** `MonsterDef.hacking` block in content

### 7.2 Opposed roll

```
hackAttack  = HACK_ATTACK(attacker) + utilityItemHackBonus + payload.bonus
hackDefense = ICE_DEFENSE(target) + statusMods(target) + floorNetworkBonus(tile)

attackRoll  = hackAttack + d1d20 + corruptionHackDelta(attacker)
defenseRoll = hackDefense + d1d20

margin = attackRoll - defenseRoll
```

| Margin | Outcome |
|--------|---------|
| ≤ −10 | **Catastrophic fail** — heat += `hack_fail` (40), apply `trace` to attacker, optional ICE counter: `emp` 15 aut on attacker (30% chance) |
| −9 … −1 | **Fail** — heat += 20, no effect |
| 0 … 9 | **Partial** — apply `hacked` (100 aut) |
| 10 … 19 | **Success** — apply `hacked` + one `onHit` from hack tool/augment; disable 1 random augment slot on target (Items callback) |
| ≥ 20 | **Dominate** — apply `hacked_lock` (30 aut) + `hacked`; steal loot table roll (Items/Map) |

```typescript
/** Items Agent supplies tool bonuses via baseProperties */
hackToolBonus = item.baseProperties.hackBonus ?? 0
hackPayload   = intent.payload?.effectId  // optional forced effect tier cap
```

Train `hacking` skill on successful margin ≥ 0 (subject to A6 skill training rule).

---

## 8. Combat Resolution Pseudocode

### 8.1 `ICombatResolver.resolve(world, intent)`

```
function resolve(world, intent):
  events = []
  actor = world.entities[intent.actorId]

  if intent.kind in ['attack', 'fire']:
    return resolvePhysicalAttack(world, intent, events)

  if intent.kind == 'hack':
    return resolveHack(world, intent, events)

  if intent.kind == 'use_item' and payload.useKind == 'combat_active':
    return resolveAugmentActive(world, intent, events)

  return { events, consumed: false }

function resolvePhysicalAttack(world, intent, events):
  attacker = entity(intent.actorId)
  target   = entity(intent.target.entityId)

  if not canAttack(attacker, target): return fizzle

  weapon   = getEquippedWeapon(attacker)
  skill    = weapon.baseProperties.skill ?? 'melee'
  desc     = weaponAutDescriptor(weapon)

  if rollGlitchFumble(attacker):
    events.push(MessageLog("Neural glitch — attack whiffs"))
    return { events, consumed: true, autCostOverride: desc.autCost }

  hitChance = computeHitChance(attacker, target, weapon)
  if rng('combat', 1..100) > hitChance:
    events.push(MessageLog("Miss"))
    return { events, consumed: true, autCostOverride: desc.autCost }

  damage = computeDamage(attacker, target, weapon)
  if rollCorruptionFeedback(attacker):
    damageToSelf = floor(damage * 0.25)
    applyDamage(attacker, damageToSelf, 'feedback', events)

  applyDamage(target, damage, skill == 'gunplay' ? 'physical' : 'physical', events)
  applyEffectProcs(attacker, target, collectOnHit(attacker, weapon), events)

  if target.hp <= 0:
    handleDeath(target, attacker, events)

  trainSkill(attacker, skill, 1)
  return { events, consumed: true, autCostOverride: desc.autCost, heatOverride: desc.heatGenerated }

function resolveHack(world, intent, events):
  attacker, target = ...
  if not canHack(attacker, target): return fizzle

  margin = opposedHackRoll(attacker, target)
  outcome = hackOutcomeTable(margin)
  events.push(MessageLog(outcome.flavor))

  applyHackOutcome(attacker, target, outcome, events)
  if margin >= 0: trainSkill(attacker, 'hacking', 1)

  heat = outcome.heatDelta
  return { events, consumed: true, autCostOverride: HACK_AUT_COST, heatOverride: heat }

function applyDamage(entity, amount, damageType, events):
  stats = entity.stats
  stats.hp = max(0, stats.hp - amount)
  events.push(EntityDamaged { entityId, amount, damageType })

function handleDeath(entity, killer, events):
  events.push(EntityDied { entityId: entity.id, killerId: killer?.id })
  stripLivingComponents(entity)  // AI/turn_actor removed; corpse policy A5
```

### 8.2 `IStatusEffectScheduler.tickThroughAut(world, fromAut, toAut)`

```
function tickThroughAut(world, fromAut, toAut):
  events = []
  step = STATUS_TICK_INTERVAL
  t = fromAut

  while t < toAut:
    t += step
    for each entity with status_effects:
      for each effect in entity.status_effects.effects:
        if effect.effectId in DOT_EFFECTS and shouldTick(effect, t):
          dmg = computeDotDamage(effect)
          applyDamage(entity, dmg, dotDamageType(effect), events)

        if effect.effectId == 'overheat':
          dmg = effect.stacks * (effect.magnitude ?? 2)
          dmg *= overheatCorruptionMultiplier(entity)
          applyDamage(entity, dmg, 'thermal', events)

        effect.remainingAut -= step
        if effect.remainingAut <= 0:
          removeEffect(entity, effect)
          applyOnExpire(entity, effect, events)

  return { events, autConsumed: toAut - fromAut }
```

### 8.3 `canPerform` / stun gate

```
function canPerform(world, intent):
  actor = entity(intent.actorId)
  if actor.turn_actor.stunTurns > 0:
    return { ok: false, reason: "Stunned (EMP)" }
  if intent.kind == 'attack' and not hasValidTarget(...): ...
  return { ok: true }
```

---

## 9. Events & Integration

| Hook | When |
|------|------|
| `EntityDamaged` | Every damage application (attacks, DoT, overheat, feedback) |
| `EntityDied` | HP ≤ 0 |
| `MessageLog` | Miss, hack tiers, corruption fumble |
| Heat | Via `CombatResult.heatOverride` or descriptor defaults (`attack_melee`, `fire_gun`, hack outcomes) |

Post-tick: Turn pipeline step 5 calls `IStatusEffectScheduler.tickThroughAut` for `[prevWorldAut, worldAut]`.

---

## 10. Open Flags (Combat)

| ID | Question |
|----|----------|
| C1 | Confirm `AC_PER_POINT` linear formula vs flat `-AC` subtraction — tune against Balance Agent |
| C2 | Should `emp` set only `stunTurns` or also a status row for UI icons? (Recommend both) |
| C3 | ICE on non-netrunner enemies: universal `tech/2` baseline or content-only? (Default: `MonsterDef.ice` with fallback `tech/2`) |

---

*Combat Agent initial pass. Tune constants in `data/balance/combat.json`; do not duplicate item/augment stat blocks here.*
