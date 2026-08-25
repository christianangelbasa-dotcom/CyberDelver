import type { IEnemyAI } from '../../interfaces/ai.js';
import type { AIDeps } from './context.js';
import { createStandardAI } from './base-behavior.js';
import {
  CLINIC_EXPERIMENT_PROFILE,
  CORPO_MERC_PROFILE,
  CYBER_DOG_PROFILE,
  NETRUNNER_PROFILE,
  SECURITY_DRONE_PROFILE,
  UNIQUE_HUNTER_PROFILE,
} from './profiles.js';

export function createSecurityDroneAI(deps: AIDeps): IEnemyAI {
  return createStandardAI(deps, SECURITY_DRONE_PROFILE);
}

export function createCyberDogAI(deps: AIDeps): IEnemyAI {
  return createStandardAI(deps, CYBER_DOG_PROFILE);
}

export function createCorpoMercAI(deps: AIDeps): IEnemyAI {
  return createStandardAI(deps, CORPO_MERC_PROFILE);
}

export function createNetrunnerAI(deps: AIDeps): IEnemyAI {
  return createStandardAI(deps, NETRUNNER_PROFILE);
}

export function createClinicExperimentAI(deps: AIDeps): IEnemyAI {
  return createStandardAI(deps, CLINIC_EXPERIMENT_PROFILE);
}

export function createUniqueHunterAI(deps: AIDeps): IEnemyAI {
  return createStandardAI(deps, UNIQUE_HUNTER_PROFILE);
}
