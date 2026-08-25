import type {
  AIStateMachine,
  EnemyArchetype,
  EnemyArchetypeId,
  EnemyDefinition,
  EnemySpawnTable,
  HeatSpawnPack,
  IEnemyCatalog,
} from '../enemies/types.js';
import type { MonsterDefId } from '../core/types.js';

export type EnemyContentBundle = {
  enemies: Map<MonsterDefId, EnemyDefinition>;
  archetypes: Map<EnemyArchetypeId, EnemyArchetype>;
  spawnTables: Map<string, EnemySpawnTable>;
  heatPacks: Map<string, HeatSpawnPack>;
  stateMachine: AIStateMachine;
};

function spawnTableKey(branchId: string, depth: number): string {
  return `${branchId}:${depth}`;
}

export class EnemyCatalog implements IEnemyCatalog {
  constructor(private readonly bundle: EnemyContentBundle) {}

  get(id: MonsterDefId): EnemyDefinition | undefined {
    return this.bundle.enemies.get(id);
  }

  all(): readonly EnemyDefinition[] {
    return [...this.bundle.enemies.values()];
  }

  archetype(id: EnemyArchetypeId): EnemyArchetype | undefined {
    return this.bundle.archetypes.get(id);
  }

  spawnTable(branchId: string, depth: number): EnemySpawnTable | undefined {
    return this.bundle.spawnTables.get(spawnTableKey(branchId, depth));
  }

  heatPack(effectId: string): HeatSpawnPack | undefined {
    return this.bundle.heatPacks.get(effectId);
  }

  stateMachine(): AIStateMachine {
    return this.bundle.stateMachine;
  }
}

export function buildEnemyCatalog(bundle: EnemyContentBundle): EnemyCatalog {
  return new EnemyCatalog(bundle);
}

export { spawnTableKey };
