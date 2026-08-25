# CYBERDELVER — Dungeon Generation

Map/gen agent. Contracts: `IDungeonGenerator`, `IMapQuery`, `IHeatSpawnHandler`.
Does not spawn entities (Ambiguity **A4**); does not instantiate ground items (**A2**).

## Pipeline (one floor)

1. **Load content** — `data/floors/tiles.json`, `branches.json`, `heat-spawn.json`, `data/vaults/*.yaml`.
2. **BSP rooms** — recursive split, place rooms in leaves, L-corridors along the BSP tree, extra loops (`extraLoopChance`).
3. **Vault overlay** — weighted pick among YAML vaults matching `branch`, `depth`, and `vaultTags`. Unique vaults fire once per run. Stamp legend tiles; tunnel from `connectGlyph` if the vault is walled off.
4. **Connectivity repair** — flood from room 0; carve to any stranded passable cell.
5. **Features** — `stairs_up` / `stairs_down` in distinct rooms. Child **branch portals** on the main line use `placement: first_eligible` (Server Vaults at Undercity 2, Black Clinic at 3, Corpo Tower at 4).
6. **Furnish** — cover + hazards from the branch table, scaled by depth. Vault cells are left intact.
7. **Bake** `FloorState` — tile ids + flags from the catalog. Loot stays as `loot_cache` tiles + `FloorGenMeta.lootSlots` (items agent instantiates).
8. **Spawn budget** — depth table slots + vault-guaranteed monsters in `FloorGenMeta.spawnSlots`. Combat/AI instantiates.

`IDungeonGenerator.generateFloor` returns `FloorState` only. Use `generateDetailed` for meta.

## Branches

| Branch | Role | Tileset / hazards |
|--------|------|-------------------|
| Undercity | Main line 1–12 | chrome walls, toxic runoff, sparking cable |
| Server Vaults | Entry from Undercity 2 | cyan ICE, spark hazards, server racks |
| Black Clinic | Entry from Undercity 3 | blood tiles, toxic, gurneys |
| Corpo Tower | Entry from Undercity 4 | gold tiles, spark, enforcer density |

Each branch has its own `mapSize`, BSP params, hazard table, vault tags, and `spawn.heatResponse`.

## Fog of war / autoexplore

`ExploredTileSet` encoding `bitset` with two packed maps:

| State | Meaning | ASCII |
|-------|---------|-------|
| `unexplored` | never in LOS | space |
| `seen` | mapped from LOS, not stepped | `fogGlyph` (floor → `,`) color `static` |
| `visited` | stood on or autoexplored | full `glyph` + color |

Autoexplore frontier: passable, not visited, 4-adjacent to a visited passable tile (`listAutoexploreFrontier`).

## Heat spawn density (tick model)

Heat is floor-scoped and checked at **TurnPipeline step 5** after NPC ticks (`ARCHITECTURE.md` §2.4). Generation uses heat = 0.

```
baseCount     = branch.baseCount + (depth - 1) * branch.perDepth
densityMul    = lerp inside the heat band (data/floors/heat-spawn.json)
adjustedCount = round(baseCount * densityMul * branch.heatResponse)
extraFromHeat = adjustedCount - baseCount
```

| Heat | Band | densityMul | IHeatRules effectId |
|------|------|------------|---------------------|
| 0–199 | calm | 1.0 | — |
| 200–499 | patrol_ping | 1.15 → 1.5 | `spawn_patrol_drone` |
| 500–799 | elite_response | 1.5 → 2.25 | `spawn_elite_squad` |
| 800–1000 | lockdown | 2.25 → 3.25 | `floor_lockdown_alarm` |

`HeatSpawnPlacer` (map) handles `HeatSpawnRequest`: prefers **unexplored** tiles, min Manhattan gap from `minEmptyTilesBetweenSpawns`. It enqueues `PendingSpawn`; it does not create entities.

Passive heat (`passiveHeatPer100Aut` in `data/balance/heat.json`) still belongs to `IHeatRules`. This module only converts crossed thresholds into placement slots.

## Branch re-entry (A7)

`onBranchReentry` returns the saved `FloorState` if present; otherwise regenerates. Floors are persisted in `WorldState.floors`.

## Vault schema

See `data/vaults/_schema.yaml`. Author rooms as YAML; `#` in `map: \|` is a wall, not a comment.

## Sample output

```
npm run gen:sample
```

Writes `data/floors/samples/undercity-{1,2,3}.txt` (seed `neon-rain-01`).
