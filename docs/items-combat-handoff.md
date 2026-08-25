# Items → Combat / Architect / Factions handoff

Items & Augments agent. Read with `data/items/combat-flags.json` (machine list).

## Combat Agent — new resolution logic required

Do **not** special-case `defId`. Read `needsCombatLogic: true` effects from weapon/hack/augment/mod/corruption JSON.

| Effect | Starter sources | What to implement |
|--------|-----------------|-------------------|
| `emp_burst` | Pulse Probe, Overclock Core, EMP Coil | AOE stun vs electronic/augmented; `selfRisk` on Overclock Core |
| `overheat` | Hydro-Maul, Gutter SMG, Weeping Plasma, Overclocked Capacitor | Per-weapon heat meter, misfire, optional self-damage. **Not** floor Heat |
| `stun_on_hit` | Warranty-Void Baton | Chance stun |
| `knockback` | Rebar Club, Hydro-Maul | Push if tile passable |
| `cone_attack` | Riot Scattergun | Facing cone + falloff |
| `burst_fire` | Gutter SMG | N to-hit rolls, N ammo |
| `armor_pierce` | Corpo Marksman, Targeting Link | Ignore N armor |
| `bleed` | Mono-Edge, Chrome Katana | DoT |
| `hack_as_melee` | Jury ICE-Pick | Melee swing using `hacking` skill |
| `hijack_drone` | Black ICE Needle | Temporary control of `electronic` targets |
| `ice_pierce` | Deck Spike | Ignore N ICE/hack defense |
| `silent_hack` | Deck Spike | Force silent / skip noise aggro |
| `cloak` | Subdermal Cloak | Stealth status, breaks on attack |
| `speed_overclock` | Adrenal Spike | Haste then crash-slow |
| `weakspot` | Targeting Link | On-hit crit + pierce proc |
| `ice_shield` | Black ICE Wetware | Temporary hack defense |
| `damage_reduction` | Pain Editor | Flat DR, min 1 |
| `regeneration` | Chrome Heart | HoT while installed + burst on kill |
| `stat_flicker` / `stat_drain` / `glitch_misfire` / `random_stun` / `forced_glitch_uninstall` / `permanent_stat_drain` | `data/augments/corruption.json` | Corruption thresholds (DCSS drain/mutation analog) |

**Generic (no per-item code):** `stat_mod`, `skill_mod`, `armor_mod`, `damage_mod`, `to_hit_mod`, `aut_cost_mod`, `heat_mod`, `hp_max_mod`, `speed_mod`, `noise_mod`, `durability_mod`, `corruption_resist`, plus `minSkill` to-hit/delay penalty.

Active augments: until Architect adds `invoke_augment`, resolve via `use_item` with `payload: { source: "augment", slot, abilityId }`.

Hacking tools use `ActionKind: hack`. Ambiguity **A1** (netrunning plane) is unresolved — tools assume **LOS target on the current floor**.

`emp_burst` / `hijack_drone` need an electronics bit on monsters. Enemies agent archetypes include `security_drone`; ask them for a stable `electronic` (or similar) flag rather than hardcoding defIds.

## Architect Agent — contract gaps

- `AugmentSlotsComponent.slots` is one chip per slot *kind*, but `slotCapacity` can be >1 (`full_conversion` neural: 2). Needs an array (or `neural_0` / `neural_1` keys).
- Proposed chassis slot counts live in `data/augments/slots.json` (A8). Chassis agent should own the final copy.
- Suggested events: `AugmentInstalled`, `AugmentRemoved`, `CorruptionChanged` (UI currently only has `ItemIdentified`).
- Suggested `ActionKind: invoke_augment`.
- Unidentified appearance is `hash(masterSeed + defId)` into `data/items/identification.json` pools — no extra save field. True stats must never be written on unidentified `ItemInstance` (already in save rules).
- `IContentLoader` / `ContentCatalog` now includes `augments`, `augmentSlots`, `corruption`, `identification`, and `getAugment()`.

## Factions Agent — proposed ids

Starter chips hook `ripper_doc` (positive on install/use) and `purist` (negative, stronger on `purist_banned`). Not a faction-spec — just stable strings to bind to.
