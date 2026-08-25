# CYBERDELVER — QA Report

> **Run date:** 2026-08-25 (post-integration fix pass)  
> **Agent:** QA / Playtest Agent  
> **Method:** Static review + local smoke scripts (`npm run typecheck`, `content:load`, `gen:sample`, `map:smoke`, `play:smoke`, `ui:demo`, `heat:smoke`)  
> **Rule:** Report only — no code fixes in this pass.

---

## Verdict

**Playable loop:** **Partial yes** — full-resolver `play:smoke` passes (move / wait / attack + heat drift); no interactive session REPL, save round-trip, or floor-descent loop shipped yet.

---

## Disk snapshot (2026-08-25)

| Path | Status |
|------|--------|
| `src/combat/` | 11 files — `CombatResolver`, `HeatRules`, scheduler, corruption-combat |
| `src/content/` | Loader + validate + `content:load` CLI |
| `src/items/resolver.ts` | `ItemResolver` + chip-required install |
| `src/factions/` | `rules.ts`, `standing.ts`, `content.ts` + `data/factions/` (7 JSON, incl. `neon_church`) |
| `src/enemies/ai/` | 8 files — behaviors + `registry.ts` |
| `src/ui/` | 11 files — hud, compositor, renderer, menus, `demo.ts` |
| `src/bootstrap/` | `game-deps.ts`, `play-smoke.ts` |
| `data/floors/heat-spawn.json` | Retargeted — all ids ∈ catalog |
| `docs/ui.md` | Synced to Q1/Q3 + shipped HUD |

---

## Smoke script results

| Script | Exit | Result |
|--------|------|--------|
| `npm run typecheck` | 0 | PASS |
| `npm run content:load` | 0 | PASS — 25 items, 15 augments, 11 enemies, 3 heat packs |
| `npm run gen:sample` | 0 | PASS — undercity 1–3; stairs + D2/D3 portals; no INVARIANT FAIL |
| `npm run map:smoke` | 0 | PASS — move (2,2)→(3,2); `floorHeat=0.10` after one move |
| `npm run play:smoke` | 0 | PASS — 5 turns; heat `0.00 → 4.48`; combat events emitted |
| `npm run ui:demo` | 0 | PASS — ANSI frame renders to stdout |
| `npm run heat:smoke` | 0 | PASS — passive drift `5.00` after 50 waits; thresholds cross |

---

## Findings

### Prior FAIL re-verification

| Ref | Issue | Severity | Result | File refs | Owner |
|-----|-------|----------|--------|-----------|-------|
| **8d** | `IHeatRules` — heat rises on wait/combat | — | **PASS** | `src/combat/heat-rules.ts`, `src/core/turn-pipeline.ts` (passive drift), `play-smoke` heat `0→4.48`, `heat:smoke` drift `5.00/50 waits | Balance/Combat |
| **8a** | Free augment install | — | **PASS** | `src/items/resolver.ts` — `canInstallAugment()` rejects missing `target.kind === 'item'` / chip not in inventory | Items |
| **5b** | Faction bypass — single patron after two patron chips | — | **PASS** (static) | `src/factions/rules.ts` `applyAugmentFactionHooks()` + `assertSinglePatronInvariant()`; `src/items/augment-rules.ts` routes hooks via `IFactionRules` | Factions + Items |
| **7b** | `random_stun` applies stun not emp | — | **PASS** | `src/combat/corruption-combat.ts` applies `random_stun`; `src/combat/status.ts` `STUN_STATUS` → `stunTurns` | Combat |
| **7c** | `stat_flicker` no permanent inflation | — | **PASS** | `src/combat/corruption-combat.ts` `revertStatFlicker()`; `src/combat/scheduler.ts` reverts on expiry | Combat |
| **3b / 9c** | `docs/ui.md` matches Q1/Q3 + `hud.ts` | — | **PASS** | `docs/ui.md` §1.2/§2/§5/§6; `src/ui/hud.ts` credits + single `PATRON:` line | UI |

### Prior PASS — regression check

| # | Area | Result | File refs | Owner |
|---|------|--------|-----------|-------|
| 1 | heat-spawn IDs ⊆ catalog | **PASS** | `data/floors/heat-spawn.json`, `data/enemies/catalog.json` (8 unique monsterIds) | Gen |
| 2 | `killteam_captain` + lockdown heatPack | **PASS** | `catalog.json`, `spawn-tables.json` `heatPacks`, `heat-spawn.json` `thresholdEffects` | Enemies |
| 3 | `StatsComponent.credits` | **PASS** | `src/entities/components.ts`, `src/save/schema.ts` | Architect |
| 4 | combat-consumption (no `baseProperties`) | **PASS** | `src/combat/` — 0× `baseProperties` grep | Combat |
| 9 | UI code exists | **PASS** | `src/ui/*`, `npm run ui:demo` exit 0 | UI |
| 6 | Gen samples — stairs + branch portals | **PASS** | `data/floors/samples/undercity-{1,2,3}.txt`; live `gen:sample` exit 0 | Gen |

### New / remaining findings

| # | Severity | Area | Finding | Result | File refs | Owner |
|---|----------|------|---------|--------|-----------|-------|
| 5a | LOW | Factions | Single-patron **type** still `Map<FactionId, …>`; runtime enforced via `assertSinglePatronInvariant` + `clearPatronEntries` | PASS (by convention) | `src/factions/standing.ts`, `src/factions/rules.ts` | Architect |
| 5c | LOW | Factions | No dedicated smoke for “install ripper chip → install purist chip → one patron entry” | **GAP** | — | Factions (add `factions:smoke`) |
| 5d | LOW | Content | Faction defs loaded via `loadFactionDefinitions()` in bootstrap, not `IContentLoader.loadAll()` | OPEN | `src/factions/content.ts`, `src/bootstrap/game-deps.ts` | Balance/Content |
| 7d | LOW | Corruption | `permanent_stat_drain` now picks random stat (was might-only) | **PASS** | `src/combat/corruption-combat.ts` `tickPermanentStatDrain()` | Combat |
| 8b | LOW | Items | Duplicate same `defId` blocked (`Same chip already installed`) | **PASS** | `src/items/augment-rules.ts` | Items |
| 8c | LOW | Combat | Zero-cost hack loop — not found (min autCost 11) | **PASS** | `data/items/weapons.json`, `src/combat/balance.ts` | — |
| 10 | MEDIUM | Integration | No save/load round-trip smoke; no interactive run loop beyond smokes | **OPEN** | `src/save/schema.ts` | Integration |
| 11 | LOW | Combat | Stun gate message always `"Stunned (EMP)"` even for `random_stun` | **OPEN** | `src/combat/resolver.ts`, `src/gen/map-query.ts` | Combat |
| 12 | LOW | Process | `agent-log.md` sync summary still lists pre-fix BLOCKERs (heat/augment/faction bugs) | **STALE** | `agent-log.md` | Command Center |

---

## Numbered summary (all items)

1. **LOW — PASS** — heat-spawn monsterIds ⊆ catalog — `data/floors/heat-spawn.json` — Gen  
2. **LOW — PASS** — killteam_captain + lockdown pack — `catalog.json`, `spawn-tables.json` — Enemies  
3. **LOW — PASS** — `StatsComponent.credits` — `components.ts` — Architect  
4. **LOW — PASS** — combat-consumption shapes — `src/combat/` — Combat  
5. **LOW — PASS** (static) — single patron enforced — `factions/rules.ts`, `augment-rules.ts` — Factions  
6. **LOW — PASS** — gen samples stairs/portals — `samples/`, `gen:sample` — Gen  
7. **LOW — PASS** — corruption thresholds aligned — `corruption-combat.ts` — Combat  
8. **LOW — PASS** — augment install requires chip — `items/resolver.ts` — Items  
9. **LOW — PASS** — UI + docs synced — `src/ui/`, `docs/ui.md` — UI  
10. **BLOCKER — PASS** — `IHeatRules` implemented — `heat-rules.ts`, smokes — Balance/Combat  
11. **MEDIUM — OPEN** — no full session / save smoke — Integration  
12. **LOW — OPEN** — faction loader split from `IContentLoader` — Content  
13. **LOW — GAP** — no automated two-patron-chip test — Factions  

---

## Recommended next QA gates

1. Add `factions:smoke` — install two patron-hook chips; assert `entries.size === 1` for patron factions.  
2. Add `save:smoke` — serialize / deserialize `WorldState`; assert heat, credits, patron preserved.  
3. Wire interactive bootstrap (stdin → `ActionIntent` → render) for human playtest.  
4. Refresh `agent-log.md` verdict line to match this report.

---

*QA Agent — integration re-run complete. Do not fix code in this pass.*
