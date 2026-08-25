export { DEFAULT_COMBAT_BALANCE, mergeCombatBalance, type CombatBalance } from './balance.js';
export {
  HeatRules,
  createHeatRules,
  loadHeatConfig,
  type HeatConfig,
  type HeatRulesDeps,
} from './heat-rules.js';
export { rollDice, rollD20, rollPercent } from './dice.js';
export { deriveCombatStats, getSkillLevel, iceDefenseFor, isElectronicTarget } from './stats.js';
export {
  applyStatus,
  applyStunFromAut,
  computeDotDamage,
  defaultDuration,
  hasStatus,
  isDotEffect,
  removeStatus,
} from './status.js';
export { CombatResolver, createCombatResolver, type CombatResolverDeps } from './resolver.js';
export {
  StatusEffectScheduler,
  createStatusEffectScheduler,
  type StatusEffectSchedulerDeps,
} from './scheduler.js';
