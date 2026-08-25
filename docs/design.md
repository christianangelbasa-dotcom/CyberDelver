# CYBERDELVER — Master Design Context

PROJECT: CYBERDELVER — an ASCII roguelike dungeon crawler with a
cyberpunk skin, mechanically parallel to Dungeon Crawl Stone Soup (DCSS).

## Core Mechanical Parallels to DCSS

- **Species/Background → "Chassis" + "Origin"**
  Chassis = body type (Meat / Cyborg / Full-Conversion). Origin = class-like
  background (Street Samurai, Netrunner, Corpo Defector, etc.). Each
  combination gives starting stat spreads and skill aptitudes, chosen at
  character creation.

- **Skill system**
  XP allocated across skills (Melee, Gunplay, Hacking, Augment Handling,
  Stealth, Evasion) with per-origin aptitude multipliers, same as DCSS's
  skill training model.

- **God system → "Corp/Faction Patronage"**
  Factions grant piety-like "Standing" for aligned behavior (e.g. a
  ripper-doc faction rewards augment use; a purist faction punishes it)
  and grant abilities/boons at Standing thresholds. Losing Standing can
  trigger faction retaliation (parallel to DCSS god wrath).

- **Item identification**
  Augment chips and weapon mods start "uncalibrated" (unidentified); using
  them or scanning them with a Diagnostic Kit reveals true stats, echoing
  DCSS's unidentified scrolls/potions.

- **Stat drain / corruption → "Cyber-corruption"**
  A corruption meter rises with aggressive augment stacking, causing stat
  drain or glitch effects — parallel to DCSS's stat drain / mutation
  systems.

- **Branches**
  Dungeon has a main line (Undercity levels) plus optional branches
  (Server Vaults, Corpo Tower, Black Clinic) with their own
  themes/hazards, parallel to DCSS branches (Lair, Vaults, Snake Pit, etc.).

- **Autoexplore & monster memory**
  Player can autoexplore cleared floors; previously-seen enemies are
  remembered (type/danger) even off-screen.

- **Turn-based tactical combat**
  Discrete turns, positioning matters (cover/line-of-sight for ranged &
  hacking), no real-time elements.

- **Hunger-clock analog → "Heat"**
  A meter (from combat/hacking noise) that attracts stronger enemies the
  longer a floor is lingered on, replacing DCSS's food clock as the
  pressure-to-descend mechanic.

## Tone

Grimy corpo-dystopia. ASCII glyphs use color (ANSI) to convey neon
signage, chrome, blood, static. Enemies and item names should feel
lived-in and desperate, not sanitized sci-fi.

## Data Format

All content (enemies, items, augments, factions, vaults) defined in
JSON/YAML under `/data`, never hardcoded, so balance changes don't
require touching game logic.

## Rule for all agents

Read this file before starting any task. If a decision conflicts with
another agent's domain, flag it rather than resolving it unilaterally.
