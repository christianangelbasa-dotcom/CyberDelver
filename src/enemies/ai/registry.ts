import type { BehaviorId, EntityId } from '../../core/types.js';
import type { IAIRegistry, IEnemyAI } from '../../interfaces/ai.js';
import { getComponent } from '../../entities/entity.js';
import type { WorldState } from '../../core/world.js';
import { ENEMY_BEHAVIOR_IDS } from '../types.js';
import type { AIDeps } from './context.js';
import {
  createClinicExperimentAI,
  createCorpoMercAI,
  createCyberDogAI,
  createNetrunnerAI,
  createSecurityDroneAI,
  createUniqueHunterAI,
} from './behaviors.js';

export class EnemyAIRegistry implements IAIRegistry {
  private readonly map = new Map<BehaviorId, IEnemyAI>();

  constructor(deps: AIDeps) {
    this.map.set(ENEMY_BEHAVIOR_IDS.securityDrone, createSecurityDroneAI(deps));
    this.map.set(ENEMY_BEHAVIOR_IDS.cyberDog, createCyberDogAI(deps));
    this.map.set(ENEMY_BEHAVIOR_IDS.corpoMerc, createCorpoMercAI(deps));
    this.map.set(ENEMY_BEHAVIOR_IDS.netrunner, createNetrunnerAI(deps));
    this.map.set(ENEMY_BEHAVIOR_IDS.clinicExperiment, createClinicExperimentAI(deps));
    this.map.set(ENEMY_BEHAVIOR_IDS.uniqueHunter, createUniqueHunterAI(deps));
  }

  get(behaviorId: BehaviorId): IEnemyAI | undefined {
    return this.map.get(behaviorId);
  }

  /** Fan out noise/shout to all NPCs with onNoise (ally propagation). */
  notifyNoise(
    world: WorldState,
    sourceId: EntityId,
    noiseLevel: 'silent' | 'quiet' | 'loud' | 'deafening',
  ): void {
    for (const entity of world.entities.values()) {
      if (entity.id === sourceId) continue;
      const aiComp = getComponent(entity, 'ai');
      if (!aiComp) continue;
      const behavior = this.get(aiComp.behaviorId);
      behavior?.onNoise?.(world, entity.id, noiseLevel, sourceId);
    }
  }
}

export function createEnemyAIRegistry(deps: AIDeps): EnemyAIRegistry {
  return new EnemyAIRegistry(deps);
}
