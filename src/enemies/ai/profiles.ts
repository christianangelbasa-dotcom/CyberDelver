import type { BehaviorId } from '../../core/types.js';
import { ENEMY_BEHAVIOR_IDS } from '../types.js';

export type BehaviorProfile = {
  id: BehaviorId;
  preferHack?: boolean;
  erratic?: boolean;
  packHunter?: boolean;
};

export const SECURITY_DRONE_PROFILE: BehaviorProfile = {
  id: ENEMY_BEHAVIOR_IDS.securityDrone,
};

export const CYBER_DOG_PROFILE: BehaviorProfile = {
  id: ENEMY_BEHAVIOR_IDS.cyberDog,
  packHunter: true,
};

export const CORPO_MERC_PROFILE: BehaviorProfile = {
  id: ENEMY_BEHAVIOR_IDS.corpoMerc,
};

export const NETRUNNER_PROFILE: BehaviorProfile = {
  id: ENEMY_BEHAVIOR_IDS.netrunner,
  preferHack: true,
};

export const CLINIC_EXPERIMENT_PROFILE: BehaviorProfile = {
  id: ENEMY_BEHAVIOR_IDS.clinicExperiment,
  erratic: true,
};

export const UNIQUE_HUNTER_PROFILE: BehaviorProfile = {
  id: ENEMY_BEHAVIOR_IDS.uniqueHunter,
};
