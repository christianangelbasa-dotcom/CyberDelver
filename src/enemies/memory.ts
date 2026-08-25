import type { EntityId, FloorId, MonsterDefId, ThreatBand } from '../core/types.js';
import type {
  MemoryComponent,
  MonsterSighting,
  MonsterTypeMemory,
  UniqueSpawnLog,
} from '../entities/components.js';
import type { EnemyDefinition } from './types.js';

export function createEmptyMemoryComponent(): MemoryComponent {
  return {
    kind: 'memory',
    knownTypes: [],
    sightings: [],
    uniqueSpawnLog: emptyUniqueSpawnLog(),
  };
}

export function emptyUniqueSpawnLog(): UniqueSpawnLog {
  return { spawned: [], killed: [] };
}

/** Record that the player has seen this species; threat stays known off-screen. */
export function rememberType(
  memory: MemoryComponent,
  def: EnemyDefinition,
  floorId: FloorId,
  aut: number,
): MonsterTypeMemory {
  const existing = memory.knownTypes.find((k) => k.defId === def.id);
  if (existing) {
    existing.timesSeen += 1;
    existing.threat = def.threat.band;
    existing.threatRank = def.threat.rank;
    existing.glyph = def.glyph;
    existing.color = def.color;
    return existing;
  }
  const entry: MonsterTypeMemory = {
    defId: def.id,
    threat: def.threat.band,
    threatRank: def.threat.rank,
    glyph: def.glyph,
    color: def.color,
    name: def.name,
    firstSeenFloorId: floorId,
    firstSeenAut: aut,
    timesSeen: 1,
    timesKilled: 0,
  };
  memory.knownTypes.push(entry);
  return entry;
}

export function rememberSighting(
  memory: MemoryComponent,
  args: {
    entityId: EntityId;
    def: EnemyDefinition;
    floorId: FloorId;
    x: number;
    y: number;
    aut: number;
  },
): MonsterSighting {
  rememberType(memory, args.def, args.floorId, args.aut);
  const existing = memory.sightings.find((s) => s.entityId === args.entityId);
  if (existing) {
    existing.lastKnownX = args.x;
    existing.lastKnownY = args.y;
    existing.lastSeenAut = args.aut;
    existing.floorId = args.floorId;
    existing.threat = args.def.threat.band;
    existing.alive = true;
    return existing;
  }
  const sighting: MonsterSighting = {
    entityId: args.entityId,
    defId: args.def.id,
    floorId: args.floorId,
    lastKnownX: args.x,
    lastKnownY: args.y,
    lastSeenAut: args.aut,
    threat: args.def.threat.band,
    glyph: args.def.glyph,
    color: args.def.color,
    alive: true,
  };
  memory.sightings.push(sighting);
  return sighting;
}

/** Player saw the kill — keep last tile until UI forgets, and lock uniques. */
export function rememberDeath(
  memory: MemoryComponent,
  entityId: EntityId,
  def: EnemyDefinition,
): void {
  const sighting = memory.sightings.find((s) => s.entityId === entityId);
  if (sighting) sighting.alive = false;
  const type = memory.knownTypes.find((k) => k.defId === def.id);
  if (type) type.timesKilled += 1;
  if (def.unique) markUniqueKilled(memory, def.id);
}

export function knownThreat(memory: MemoryComponent, defId: MonsterDefId): ThreatBand | undefined {
  return memory.knownTypes.find((k) => k.defId === defId)?.threat;
}

export function wasUniqueSpawned(memory: MemoryComponent, defId: MonsterDefId): boolean {
  const log = memory.uniqueSpawnLog;
  return log.spawned.includes(defId) || log.killed.includes(defId);
}

export function markUniqueSpawned(memory: MemoryComponent, defId: MonsterDefId): void {
  if (!memory.uniqueSpawnLog.spawned.includes(defId)) {
    memory.uniqueSpawnLog.spawned.push(defId);
  }
}

export function markUniqueKilled(memory: MemoryComponent, defId: MonsterDefId): void {
  if (!memory.uniqueSpawnLog.killed.includes(defId)) {
    memory.uniqueSpawnLog.killed.push(defId);
  }
}

/** UI helper: remembered glyph for a fog tile, or undefined if none. */
export function sightingAt(
  memory: MemoryComponent,
  floorId: FloorId,
  x: number,
  y: number,
): MonsterSighting | undefined {
  return memory.sightings.find(
    (s) => s.alive && s.floorId === floorId && s.lastKnownX === x && s.lastKnownY === y,
  );
}
