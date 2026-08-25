# CYBERDELVER Content Data

JSON definitions loaded via `IContentLoader`. Do not hardcode stats in `src/`.

JSON Schema: `data/schemas/`. TypeScript mirrors: `src/items/`.

```
balance/            clock & heat tuning
chassis/            body types (Meat, Cyborg, Full-Conversion)
origins/            backgrounds (Street Samurai, Netrunner, …)
enemies/
items/
  weapons.json      15 starter weapons (melee / ranged / hacking_tool)
  consumables.json  Diagnostic Kit (identification)
  ammo.json
  weapon_mods.json  uncalibrated mods
  identification.json
  combat-flags.json Combat Agent handoff (machine-readable)
augments/
  slots.json        slot kinds + proposed chassis capacity (A8)
  corruption.json   stacking formula + glitch thresholds
  chips.json        15 starter augment chips
factions/
floors/             tiles.json, branches.json, heat-spawn.json, samples/
vaults/             YAML mini-vaults + _schema.yaml  (see docs/generation.md)
schemas/            JSON Schema for item/augment catalogs
```

Combat-resolution effects that are not generic stat mods: [`docs/items-combat-handoff.md`](../docs/items-combat-handoff.md).

See `ARCHITECTURE.md` §8 for ID and cross-reference conventions.
