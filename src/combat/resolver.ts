import type { WorldState } from '../core/world.js';
import type { EntityId, SkillId } from '../core/types.js';
import type { Entity } from '../entities/entity.js';
import { getComponent, requireComponent, setComponent } from '../entities/entity.js';
import type { GameEvent, ActionIntent, ActionDescriptor } from '../events/events.js';
import type { CombatResult } from '../interfaces/combat.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { IMapQuery } from '../interfaces/dungeon.js';
import type { ItemDefinition, ItemInstance, WeaponProperties } from '../items/item.js';
import type { HackToolProperties } from '../items/item.js';
import { DEFAULT_COMBAT_BALANCE, type CombatBalance } from './balance.js';
import { rollPercent, rollDice, rollD20 } from './dice.js';
import {
  deriveCombatStats,
  getSkillLevel,
  iceDefenseFor,
  stunnedTargetBonus,
} from './stats.js';
import {
  applyStatus,
  defaultDuration,
  removeStatus,
} from './status.js';
import {
  armorPierceFromEffects,
  mergeWeaponEffects,
  resolveContentEffects,
  weaponOverheatMisfire,
} from './effects.js';
import {
  enemyAttackDamageType,
  enemyAttackSkill,
  findEnemyAttack,
  rollEnemyDamage,
} from './enemy-attacks.js';
import { rollGlitchMisfire, rollRandomStun } from './corruption-combat.js';

export type CombatResolverDeps = {
  map: IMapQuery;
  catalog: ContentCatalog;
  balance?: CombatBalance;
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function targetEntityId(intent: ActionIntent): EntityId | null {
  if (intent.target?.kind === 'entity') return intent.target.entityId;
  return null;
}

function getEquippedWeapon(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
  preferRanged: boolean,
): { def: ItemDefinition; instance: ItemInstance; weapon: WeaponProperties } | null {
  const equip = getComponent(entity, 'equipment');
  if (!equip) return null;
  const slotOrder: Array<'primary' | 'secondary'> = preferRanged
    ? ['primary', 'secondary']
    : ['primary', 'secondary'];
  for (const slot of slotOrder) {
    const itemId = equip.slots[slot];
    if (!itemId) continue;
    const instance = world.itemInstances.get(itemId);
    if (!instance) continue;
    const def = catalog.items.get(instance.defId);
    if (!def?.weapon) continue;
    const isRanged = def.weapon.range > 1 || def.category === 'ranged';
    if (preferRanged && !isRanged) continue;
    if (!preferRanged && isRanged && def.weapon.skill !== 'melee') continue;
    return { def, instance, weapon: def.weapon };
  }
  return null;
}

function getHackTool(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
): { def: ItemDefinition; hack: HackToolProperties } | null {
  const equip = getComponent(entity, 'equipment');
  if (!equip) return null;
  for (const slot of ['utility_1', 'utility_2', 'implant_aux', 'primary', 'secondary'] as const) {
    const itemId = equip.slots[slot];
    if (!itemId) continue;
    const instance = world.itemInstances.get(itemId);
    if (!instance) continue;
    const def = catalog.items.get(instance.defId);
    if (def?.hack) return { def, hack: def.hack };
  }
  return null;
}

function coverEv(
  map: IMapQuery,
  world: WorldState,
  floorId: import('../core/types.js').FloorId,
  x: number,
  y: number,
): number {
  const cover = map.coverAt(world, floorId, x, y);
  if (cover === 'full') return 15;
  if (cover === 'half') return 8;
  return 0;
}

function trainSkill(entity: Entity, skill: SkillId, balance: CombatBalance): void {
  const skills = getComponent(entity, 'skills');
  if (!skills) return;
  const entry = skills.skills[skill] ?? { level: 0, progress: 0 };
  entry.progress += balance.SKILL_TRAIN_PROGRESS;
  while (entry.progress >= balance.SKILL_LEVEL_THRESHOLD) {
    entry.progress -= balance.SKILL_LEVEL_THRESHOLD;
    entry.level += 1;
  }
  skills.skills[skill] = entry;
}

function applyDamage(
  events: GameEvent[],
  entity: Entity,
  amount: number,
  sourceId: EntityId | undefined,
  damageType: string,
): void {
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  stats.hp = Math.max(0, stats.hp - amount);
  events.push({
    type: 'EntityDamaged',
    entityId: entity.id,
    amount,
    sourceId,
    damageType,
  });
  if (stats.hp <= 0) {
    events.push({ type: 'EntityDied', entityId: entity.id, killerId: sourceId });
  }
}

export class CombatResolver {
  private readonly balance: CombatBalance;

  constructor(private readonly deps: CombatResolverDeps) {
    this.balance = deps.balance ?? DEFAULT_COMBAT_BALANCE;
  }

  describeAction(world: WorldState, intent: ActionIntent): ActionDescriptor | null {
    const actor = world.entities.get(intent.actorId);
    if (!actor) return null;

    switch (intent.kind) {
      case 'attack': {
        const w = getEquippedWeapon(world, actor, this.deps.catalog, false);
        if (w) {
          return {
            kind: intent.kind,
            autCost: w.weapon.autCost,
            heatGenerated: w.weapon.heatGenerated,
            noiseLevel: w.weapon.noiseLevel,
          };
        }
        return this.enemyDescribe(intent, actor);
      }
      case 'fire': {
        const w = getEquippedWeapon(world, actor, this.deps.catalog, true);
        if (w) {
          return {
            kind: intent.kind,
            autCost: w.weapon.autCost,
            heatGenerated: w.weapon.heatGenerated,
            noiseLevel: w.weapon.noiseLevel,
          };
        }
        return this.enemyDescribe(intent, actor);
      }
      case 'hack': {
        const tool = getHackTool(world, actor, this.deps.catalog);
        return {
          kind: intent.kind,
          autCost: tool?.hack.autCost ?? this.balance.HACK_AUT_COST,
          heatGenerated: tool?.hack.heatGenerated ?? 0,
          noiseLevel: tool?.hack.noiseLevel ?? 'quiet',
        };
      }
      case 'jack_in':
        return { kind: intent.kind, autCost: this.balance.JACK_IN_AUT_COST, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'jack_out':
        return { kind: intent.kind, autCost: this.balance.JACK_OUT_AUT_COST, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'break_door':
        return {
          kind: intent.kind,
          autCost: this.balance.BREAK_DOOR_AUT_COST,
          heatGenerated: this.balance.BREAK_DOOR_HEAT,
          noiseLevel: 'loud',
        };
      default:
        return null;
    }
  }

  private enemyDescribe(intent: ActionIntent, actor: Entity): ActionDescriptor | null {
    const attackId = typeof intent.payload?.attackId === 'string' ? intent.payload.attackId : null;
    if (!attackId) return null;
    const found = findEnemyAttack(actor, attackId, this.deps.catalog);
    if (!found) return null;
    return {
      kind: intent.kind,
      autCost: found.attack.autCost,
      heatGenerated: found.attack.noiseLevel === 'loud' ? 25 : 5,
      noiseLevel: found.attack.noiseLevel,
    };
  }

  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    const actor = world.entities.get(intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const turn = getComponent(actor, 'turn_actor');
    if (turn && turn.stunTurns > 0) return { ok: false, reason: 'Stunned (EMP)' };

    switch (intent.kind) {
      case 'attack':
      case 'fire':
        return this.canPerformAttack(world, actor, intent);
      case 'hack':
        return this.canPerformHack(world, actor, intent);
      case 'jack_in':
        if (getComponent(actor, 'netrunner')?.jackedIn) return { ok: false, reason: 'Already jacked in' };
        return { ok: true };
      case 'jack_out':
        if (!getComponent(actor, 'netrunner')?.jackedIn) return { ok: false, reason: 'Not jacked in' };
        return { ok: true };
      case 'break_door':
        return { ok: true };
      default:
        return { ok: false, reason: `Combat cannot perform ${intent.kind}` };
    }
  }

  private canPerformAttack(
    world: WorldState,
    actor: Entity,
    intent: ActionIntent,
  ): { ok: true } | { ok: false; reason: string } {
    const targetId = targetEntityId(intent);
    if (!targetId) return { ok: false, reason: 'Attack requires entity target' };
    const target = world.entities.get(targetId);
    if (!target) return { ok: false, reason: 'Target not found' };

    const apos = requireComponent(actor, 'position');
    const tpos = requireComponent(target, 'position');
    if (apos.floorId !== tpos.floorId) return { ok: false, reason: 'Target on another floor' };

    const attackId = typeof intent.payload?.attackId === 'string' ? intent.payload.attackId : null;
    if (attackId) {
      const found = findEnemyAttack(actor, attackId, this.deps.catalog);
      if (!found) return { ok: false, reason: 'Unknown attack' };
      const dist = Math.max(Math.abs(apos.x - tpos.x), Math.abs(apos.y - tpos.y));
      if (dist > found.attack.range) return { ok: false, reason: 'Out of range' };
      if (
        found.attack.kind !== 'hack' &&
        !this.deps.map.hasLineOfSight(world, apos.floorId, apos, tpos)
      ) {
        return { ok: false, reason: 'No line of sight' };
      }
      return { ok: true };
    }

    const ranged = intent.kind === 'fire';
    const weapon = getEquippedWeapon(world, actor, this.deps.catalog, ranged);
    if (!weapon) return { ok: false, reason: ranged ? 'No ranged weapon equipped' : 'No melee weapon equipped' };

    const dist = Math.max(Math.abs(apos.x - tpos.x), Math.abs(apos.y - tpos.y));
    if (dist > weapon.weapon.range) return { ok: false, reason: 'Out of range' };
    if (ranged && !this.deps.map.hasLineOfSight(world, apos.floorId, apos, tpos)) {
      return { ok: false, reason: 'No line of sight' };
    }
    return { ok: true };
  }

  private canPerformHack(
    world: WorldState,
    actor: Entity,
    intent: ActionIntent,
  ): { ok: true } | { ok: false; reason: string } {
    const targetId = targetEntityId(intent);
    if (!targetId) return { ok: false, reason: 'Hack requires entity target' };
    const target = world.entities.get(targetId);
    if (!target) return { ok: false, reason: 'Target not found' };

    if (getSkillLevel(actor, 'hacking') < 1 && !getHackTool(world, actor, this.deps.catalog)) {
      return { ok: false, reason: 'Insufficient hacking skill' };
    }

    const apos = requireComponent(actor, 'position');
    const tpos = requireComponent(target, 'position');
    if (apos.floorId !== tpos.floorId) return { ok: false, reason: 'Target on another floor' };

    const tool = getHackTool(world, actor, this.deps.catalog);
    const range = tool?.hack.range ?? 3;
    const dist = Math.max(Math.abs(apos.x - tpos.x), Math.abs(apos.y - tpos.y));
    if (dist > range) return { ok: false, reason: 'Out of range' };
    if (!this.deps.map.hasLineOfSight(world, apos.floorId, apos, tpos)) {
      return { ok: false, reason: 'No line of sight' };
    }
    return { ok: true };
  }

  resolve(world: WorldState, intent: ActionIntent): CombatResult {
    switch (intent.kind) {
      case 'attack':
      case 'fire':
        return this.resolvePhysicalAttack(world, intent);
      case 'hack':
        return this.resolveHack(world, intent);
      case 'jack_in':
        return this.resolveJackIn(world, intent);
      case 'jack_out':
        return this.resolveJackOut(world, intent);
      case 'break_door':
        return this.resolveBreakDoor(intent);
      default:
        return { events: [], consumed: false };
    }
  }

  private resolvePhysicalAttack(world: WorldState, intent: ActionIntent): CombatResult {
    const events: GameEvent[] = [];
    const attacker = world.entities.get(intent.actorId);
    const targetId = targetEntityId(intent);
    if (!attacker || !targetId) return { events, consumed: false };
    const target = world.entities.get(targetId);
    if (!target) return { events, consumed: false };

    const attackId = typeof intent.payload?.attackId === 'string' ? intent.payload.attackId : null;
    if (attackId) {
      return this.resolveEnemyAttack(world, intent, attacker, target, attackId, events);
    }

    const ranged = intent.kind === 'fire';
    const equipped = getEquippedWeapon(world, attacker, this.deps.catalog, ranged);
    if (!equipped) return { events, consumed: false };

    const { def, instance, weapon } = equipped;
    const effects = mergeWeaponEffects(def, instance, this.deps.catalog);
    const skill = weapon.skill;

    if (rollRandomStun(world, attacker, this.deps.catalog, this.balance)) {
      events.push({ type: 'MessageLog', message: 'Seizure — you lock up.', severity: 'danger' });
      return { events, consumed: true, autCostOverride: weapon.autCost, heatOverride: weapon.heatGenerated };
    }
    if (rollGlitchMisfire(world, attacker, this.deps.catalog)) {
      events.push({ type: 'MessageLog', message: 'Neural glitch — attack whiffs.', severity: 'warning' });
      return { events, consumed: true, autCostOverride: weapon.autCost, heatOverride: weapon.heatGenerated };
    }
    if (weaponOverheatMisfire(instance, effects)) {
      events.push({ type: 'MessageLog', message: 'Weapon too hot — misfire!', severity: 'danger' });
      return { events, consumed: true, autCostOverride: weapon.autCost, heatOverride: weapon.heatGenerated };
    }

    const tpos = requireComponent(target, 'position');
    const useCover = ranged;
    const evBonus = useCover
      ? coverEv(this.deps.map, world, tpos.floorId, tpos.x, tpos.y)
      : 0;

    const atkStats = deriveCombatStats(attacker, this.deps.catalog, this.balance);
    const defStats = deriveCombatStats(target, this.deps.catalog, this.balance, evBonus);

    const attackStat = skill === 'gunplay' ? atkStats.gunAttack : atkStats.meleeAttack;
    let attackTotal =
      attackStat + weapon.toHitBonus + atkStats.toHitBonus + stunnedTargetBonus(target, this.balance);

    const skillLvl = getSkillLevel(attacker, skill);
    if (skillLvl < weapon.minSkill) {
      attackTotal -= (weapon.minSkill - skillLvl) * this.balance.MIN_SKILL_HIT_PENALTY;
    }

    const hitChance = clamp(
      this.balance.HIT_BASE + (attackTotal - defStats.evasion) * this.balance.HIT_SLOPE,
      this.balance.MIN_HIT,
      this.balance.MAX_HIT,
    );

    if (rollPercent(world.rng, 'combat_hit') > hitChance) {
      events.push({ type: 'MessageLog', message: 'Miss.', severity: 'info' });
      return { events, consumed: true, autCostOverride: weapon.autCost, heatOverride: weapon.heatGenerated };
    }

    let raw = rollDice(world.rng, 'combat_damage', weapon.damage) + Math.floor(attackStat / 4);
    raw = Math.floor(raw * atkStats.damageMultiplier);

    const pierce = armorPierceFromEffects(effects);
    const effectiveAc = Math.max(0, defStats.armorClass - pierce);
    const damage = Math.max(1, Math.floor(raw * (1 - effectiveAc * this.balance.AC_PER_POINT)));

    applyDamage(events, target, damage, attacker.id, weapon.damageType);
    removeStatus(attacker, 'glitch');

    resolveContentEffects(
      {
        world,
        catalog: this.deps.catalog,
        map: this.deps.map,
        balance: this.balance,
        attacker,
        target,
        weapon,
        weaponInstance: instance,
        events,
      },
      effects,
    );

    trainSkill(attacker, skill, this.balance);
    return { events, consumed: true, autCostOverride: weapon.autCost, heatOverride: weapon.heatGenerated };
  }

  private resolveEnemyAttack(
    world: WorldState,
    intent: ActionIntent,
    attacker: Entity,
    target: Entity,
    attackId: string,
    events: GameEvent[],
  ): CombatResult {
    const found = findEnemyAttack(attacker, attackId, this.deps.catalog);
    if (!found) return { events, consumed: false };

    const { attack } = found;
    const actionKind = attack.kind === 'ranged' || attack.kind === 'fire' ? 'fire' : 'attack';

    if (attack.kind === 'hack') {
      return this.resolveHack(world, {
        ...intent,
        kind: 'hack',
        actorId: attacker.id,
        target: { kind: 'entity', entityId: target.id },
      });
    }

    if (attack.kind === 'signal') {
      events.push({ type: 'MessageLog', message: `${attack.id} blares — backup incoming.`, severity: 'warning' });
      return {
        events,
        consumed: true,
        autCostOverride: attack.autCost,
        heatOverride: attack.noiseLevel === 'deafening' ? 40 : 20,
      };
    }

    const tpos = requireComponent(target, 'position');
    const ranged = actionKind === 'fire';
    const evBonus = ranged ? coverEv(this.deps.map, world, tpos.floorId, tpos.x, tpos.y) : 0;

    const atkStats = deriveCombatStats(attacker, this.deps.catalog, this.balance);
    const defStats = deriveCombatStats(target, this.deps.catalog, this.balance, evBonus);
    const skill = enemyAttackSkill(attack);
    const attackStat = skill === 'gunplay' ? atkStats.gunAttack : atkStats.meleeAttack;

    const hitChance = clamp(
      this.balance.HIT_BASE + (attackStat - defStats.evasion) * this.balance.HIT_SLOPE,
      this.balance.MIN_HIT,
      this.balance.MAX_HIT,
    );

    if (rollPercent(world.rng, 'combat_hit') > hitChance) {
      events.push({ type: 'MessageLog', message: 'Enemy attack misses.', severity: 'info' });
      return { events, consumed: true, autCostOverride: attack.autCost };
    }

    const damage = rollEnemyDamage(world.rng, attack, attacker, this.balance);
    const effectiveAc = defStats.armorClass;
    const finalDamage = Math.max(1, Math.floor(damage * (1 - effectiveAc * this.balance.AC_PER_POINT)));

    applyDamage(events, target, finalDamage, attacker.id, enemyAttackDamageType(attack));

    if (attack.tags.includes('shock')) {
      applyStatus(target, 'emp', {
        durationAut: 20,
        stacks: 1,
        maxStacks: 1,
        sourceId: attacker.id,
      });
    }
    if (attack.tags.includes('bleed')) {
      applyStatus(target, 'bleed', {
        durationAut: defaultDuration(this.balance, 'bleed'),
        stacks: 1,
        maxStacks: 5,
        sourceId: attacker.id,
      });
    }

    return { events, consumed: true, autCostOverride: attack.autCost };
  }

  private resolveHack(world: WorldState, intent: ActionIntent): CombatResult {
    const events: GameEvent[] = [];
    const attacker = world.entities.get(intent.actorId);
    const targetId = targetEntityId(intent);
    if (!attacker || !targetId) return { events, consumed: false };
    const target = world.entities.get(targetId);
    if (!target) return { events, consumed: false };

    const tool = getHackTool(world, attacker, this.deps.catalog);
    const autCost = tool?.hack.autCost ?? this.balance.HACK_AUT_COST;

    if (rollRandomStun(world, attacker, this.deps.catalog, this.balance)) {
      events.push({ type: 'MessageLog', message: 'Jack spasms — hack aborted.', severity: 'danger' });
      return { events, consumed: true, autCostOverride: autCost, heatOverride: tool?.hack.heatOnFail ?? this.balance.HACK_FAIL_HEAT };
    }
    if (rollGlitchMisfire(world, attacker, this.deps.catalog)) {
      events.push({ type: 'MessageLog', message: 'Glitch misfire — ICE untouched.', severity: 'warning' });
      return { events, consumed: true, autCostOverride: autCost, heatOverride: tool?.hack.heatOnFail ?? this.balance.HACK_FAIL_HEAT };
    }

    const hackEffects = tool?.hack.effects ?? [];
    let icePierce = 0;
    for (const e of hackEffects) {
      if (e.id === 'ice_pierce') {
        icePierce += typeof e.params?.ignoreIce === 'number' ? e.params.ignoreIce : 0;
      }
    }

    const atkStats = deriveCombatStats(attacker, this.deps.catalog, this.balance);
    let iceDef = iceDefenseFor(target, this.deps.catalog, this.balance) - icePierce;
    iceDef = Math.max(0, iceDef);

    const attackRoll = atkStats.hackAttack + rollD20(world.rng, 'combat_hack');
    const defenseRoll = iceDef + rollD20(world.rng, 'combat_hack_def');
    const margin = attackRoll - defenseRoll;

    let heatOverride = tool?.hack.heatGenerated ?? 0;
    let outcomePayload: Record<string, unknown> = { outcome: 'success' };

    if (margin <= -10) {
      heatOverride = this.balance.HACK_CATASTROPHIC_HEAT;
      outcomePayload = { outcome: 'failed' };
      events.push({ type: 'MessageLog', message: 'Catastrophic hack — trace burned in.', severity: 'danger' });
      applyStatus(attacker, 'trace', {
        durationAut: defaultDuration(this.balance, 'trace'),
        stacks: 1,
        maxStacks: 1,
      });
      if (rollPercent(world.rng, 'combat_hack') <= 30) {
        applyStatus(attacker, 'emp', { durationAut: 15, stacks: 1, maxStacks: 1 });
      }
    } else if (margin < 0) {
      heatOverride = tool?.hack.heatOnFail ?? this.balance.HACK_FAIL_HEAT;
      outcomePayload = { outcome: 'failed' };
      events.push({ type: 'MessageLog', message: 'Hack failed — ICE holds.', severity: 'info' });
    } else if (margin < 10) {
      heatOverride = this.balance.HACK_PARTIAL_HEAT;
      applyStatus(target, 'hacked', {
        durationAut: defaultDuration(this.balance, 'hacked'),
        stacks: 1,
        maxStacks: 1,
        sourceId: attacker.id,
      });
      events.push({ type: 'MessageLog', message: 'Partial breach — target flagged.', severity: 'info' });
      trainSkill(attacker, 'hacking', this.balance);
    } else if (margin < 20) {
      applyStatus(target, 'hacked', {
        durationAut: defaultDuration(this.balance, 'hacked'),
        stacks: 1,
        maxStacks: 1,
        sourceId: attacker.id,
      });
      if (tool) {
        resolveContentEffects(
          {
            world,
            catalog: this.deps.catalog,
            map: this.deps.map,
            balance: this.balance,
            attacker,
            target,
            events,
          },
          hackEffects,
        );
      }
      events.push({ type: 'MessageLog', message: 'Hack success — systems compromised.', severity: 'warning' });
      trainSkill(attacker, 'hacking', this.balance);
    } else {
      applyStatus(target, 'hacked_lock', {
        durationAut: defaultDuration(this.balance, 'hacked_lock'),
        stacks: 1,
        maxStacks: 1,
        sourceId: attacker.id,
      });
      applyStatus(target, 'hacked', {
        durationAut: defaultDuration(this.balance, 'hacked'),
        stacks: 1,
        maxStacks: 1,
        sourceId: attacker.id,
      });
      events.push({ type: 'MessageLog', message: 'Dominate — target locked out.', severity: 'danger' });
      trainSkill(attacker, 'hacking', this.balance);
    }

    void outcomePayload;
    return { events, consumed: true, autCostOverride: autCost, heatOverride };
  }

  private resolveJackIn(_world: WorldState, intent: ActionIntent): CombatResult {
    const events: GameEvent[] = [];
    const actor = _world.entities.get(intent.actorId);
    if (!actor) return { events, consumed: false };
    const existing = getComponent(actor, 'netrunner');
    if (existing) {
      existing.jackedIn = true;
    } else {
      setComponent(actor, { kind: 'netrunner', jackedIn: true });
    }
    events.push({ type: 'MessageLog', message: 'Jack-in — neural link live.', severity: 'info' });
    return { events, consumed: true, autCostOverride: this.balance.JACK_IN_AUT_COST };
  }

  private resolveJackOut(_world: WorldState, intent: ActionIntent): CombatResult {
    const events: GameEvent[] = [];
    const actor = _world.entities.get(intent.actorId);
    if (!actor) return { events, consumed: false };
    const net = getComponent(actor, 'netrunner');
    if (net) net.jackedIn = false;
    events.push({ type: 'MessageLog', message: 'Jack-out — link severed.', severity: 'info' });
    return { events, consumed: true, autCostOverride: this.balance.JACK_OUT_AUT_COST };
  }

  private resolveBreakDoor(_intent: ActionIntent): CombatResult {
    return {
      events: [
        {
          type: 'MessageLog',
          message: 'You force the door — noise carries.',
          severity: 'warning',
        },
      ],
      consumed: true,
      autCostOverride: this.balance.BREAK_DOOR_AUT_COST,
      heatOverride: this.balance.BREAK_DOOR_HEAT,
    };
  }
}

export function createCombatResolver(deps: CombatResolverDeps): CombatResolver {
  return new CombatResolver(deps);
}
