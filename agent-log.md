# CYBERDELVER — Agent log

Command Center snapshot of **what the files support**, not chat claims.

**Last full sync:** 2026-08-25 (post-fix wave — all builder agents reported done). See **`docs/qa-report.md`**.

---

## Sync summary (2026-08-25 — fix wave complete)

| Agent | Deliverable | Status |
|-------|-------------|--------|
| Balance/Combat | `IHeatRules` (`src/combat/heat-rules.ts`) + passive drift in pipeline | ✓ `heat:smoke` |
| Items | Chip-required install; duplicate defId block; hooks → `IFactionRules` | ✓ |
| Combat | `random_stun`, `stat_flicker` revert, generic `permanent_stat_drain` | ✓ |
| UI + Architect | `docs/ui.md` synced to Q1/Q3 + shipped HUD | ✓ |
| Integration | `src/bootstrap/game-deps.ts`, `play:smoke` | ✓ |
| Factions | `neon_church.json` added; `applyAugmentFactionHooks` on Items path | ✓ |
| Gen | Player `@` → `neon_cyan` in debug renderer | ✓ |
| Enemies | Regression guard — no changes required | ✓ |
| QA | Re-run → **`docs/qa-report.md`** updated | ✓ |

**Playable loop:** **Partial yes** — `play:smoke` passes (move/wait/attack + heat drift). No interactive REPL, save round-trip, or floor-descent loop yet.

---

## Smoke scripts (verified Command Center 2026-08-25)

| Script | Result |
|--------|--------|
| `npm run typecheck` | PASS |
| `npm run play:smoke` | PASS — heat `0.00 → 4.48`, 5 turns |
| `npm run heat:smoke` | PASS — passive drift 5.00/50 waits; all thresholds cross |
| `npm run map:smoke` | PASS (per QA) |
| `npm run gen:sample` | PASS (per QA) |
| `npm run content:load` | PASS (per QA) |
| `npm run ui:demo` | PASS (per QA) |

---

## Product decisions (user — 2026-08-25)

| Q | Decision |
|---|----------|
| Q1 | Single active patron |
| Q2 | Add `killteam_captain` |
| Q3 | `StatsComponent.credits` |
| Q4 | Defer netrunning deck map |

---

## What shipped (cumulative)

### Content / data
- `killteam_captain` + lockdown heatPack aligned across catalog/spawn-tables/heat-spawn
- `data/factions/` — **7 defs** incl. `neon_church.json`
- `data/balance/heat.json` consumed by `HeatRules`
- Retargeted `data/floors/heat-spawn.json`

### Code modules
- `src/combat/` — resolver, scheduler, **heat-rules**, corruption-combat
- `src/content/` — ContentLoader + validation
- `src/items/` — ItemResolver, AugmentRules (IFactionRules injection)
- `src/factions/` — FactionRules, content loader (split from IContentLoader)
- `src/enemies/ai/` — behaviors + registry
- `src/ui/` — hud (credits + single PATRON line), compositor, menus, demo
- `src/bootstrap/` — `game-deps.ts`, `play-smoke.ts`
- `src/core/turn-pipeline.ts` — passive heat drift wired

### npm scripts
- `content:load`, `map:smoke`, `play:smoke`, `heat:smoke`, `ui:demo`, `gen:sample`, `typecheck`

---

## Open issues (remaining — see docs/qa-report.md)

| Sev | Issue | Owner |
|-----|-------|-------|
| MEDIUM | No save/load round-trip smoke | Integration |
| MEDIUM | No interactive stdin → render loop | Integration |
| LOW | Faction defs not in `IContentLoader.loadAll()` (documented split) | Content |
| LOW | No `factions:smoke` for two-patron-chip assertion | Factions |
| LOW | Stun gate message always "Stunned (EMP)" even for `random_stun` | Combat |

---

## Recommended next work

1. **Integration** — `save:smoke` + interactive bootstrap (stdin REPL)
2. **Factions** — `factions:smoke` (install ripper → purist → assert one patron)
3. **Combat** — fix stun message copy for `random_stun`
4. **Content** — fold faction load into `IContentLoader` or document split in loader header
5. **QA** — human playtest once interactive loop exists

---

## Agent history (abbreviated)

- **2026-08-25** — Initial wave + architect harmonization + Q1–Q4
- **2026-08-25** — Integration wave: combat, content, items, factions, AI, UI, map resolve
- **2026-08-25** — QA pass #1 → BLOCKERs identified (heat, augment exploit, faction bypass)
- **2026-08-25** — Fix wave: all agents briefed + reported done
- **2026-08-25** — QA pass #2 → **partial playable**; `docs/qa-report.md` + this log synced
