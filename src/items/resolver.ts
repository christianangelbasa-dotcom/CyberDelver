import type { WorldState } from '../core/world.js';
import type {
  AugmentDefId,
  EntityId,
  ItemDefId,
  ItemInstanceId,
} from '../core/types.js';
import { defId, itemInstanceId } from '../core/types.js';
import type {
  ActionIntent,
  ActionDescriptor,
  GameEvent,
} from '../events/events.js';
import type { ContentCatalog, IItemResolver, ItemActionResult } from '../interfaces/items.js';
import type { IFactionRules } from '../interfaces/factions.js';
import type {
  AugmentSlotKey,
  EquipmentSlotKind,
} from '../entities/components.js';
import { getComponent, requireComponent } from '../entities/entity.js';
import { getCell } from '../core/floor.js';
import { getEntity, getItemInstance } from '../core/world.js';
import {
  createIdentifiedItemInstance,
  createItemInstance,
  type ItemDefinition,
  type ItemInstance,
} from './item.js';
import { nextIdentificationState } from './identification.js';
import { AugmentRules, createAugmentRules } from './augment-rules.js';

const DEFAULT_AUT = {
  pickup: 5,
  drop: 5,
  equip: 5,
  unequip: 5,
  install: 15,
  remove: 12,
  use: 10,
} as const;

function msg(
  text: string,
  severity: 'info' | 'warning' | 'danger' | 'flavor' = 'info',
): GameEvent {
  return { type: 'MessageLog', message: text, severity };
}

function reject(reason: string): ItemActionResult {
  return { events: [msg(reason, 'warning')], consumed: false };
}

function ok(events: GameEvent[], opts?: Partial<ItemActionResult>): ItemActionResult {
  return { events, consumed: true, ...opts };
}

function payloadString(payload: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = payload?.[key];
  return typeof v === 'string' ? v : undefined;
}

function isAdjacent(ax: number, ay: number, bx: number, by: number): boolean {
  return Math.abs(ax - bx) + Math.abs(ay - by) === 1;
}

function findGroundItemCell(
  floor: import('../core/floor.js').FloorState,
  itemId: ItemInstanceId,
): { x: number; y: number } | undefined {
  for (let y = 0; y < floor.height; y++) {
    for (let x = 0; x < floor.width; x++) {
      const cell = getCell(floor, x, y);
      if (cell?.items.includes(itemId)) return { x, y };
    }
  }
  return undefined;
}

function actorFloor(world: WorldState, actorId: EntityId): import('../core/floor.js').FloorState | undefined {
  const actor = getEntity(world, actorId);
  const pos = actor ? getComponent(actor, 'position') : undefined;
  if (!pos) return undefined;
  return world.floors.get(pos.floorId);
}

function inventoryHas(inventory: import('../entities/components.js').InventoryComponent, itemId: ItemInstanceId): boolean {
  return inventory.itemIds.includes(itemId);
}

function removeFromInventory(
  inventory: import('../entities/components.js').InventoryComponent,
  itemId: ItemInstanceId,
): void {
  inventory.itemIds = inventory.itemIds.filter((id) => id !== itemId);
}

function addToInventory(
  inventory: import('../entities/components.js').InventoryComponent,
  itemId: ItemInstanceId,
): boolean {
  if (inventory.itemIds.length >= inventory.capacity) return false;
  inventory.itemIds.push(itemId);
  return true;
}

/** Items subsystem — pickup, equip, identify, augment install/remove/invoke. */
export class ItemResolver implements IItemResolver {
  readonly augmentRules: AugmentRules;

  constructor(
    private readonly catalog: ContentCatalog,
    factionRules?: IFactionRules,
  ) {
    this.augmentRules = createAugmentRules(catalog, factionRules);
  }

  describeAction(world: WorldState, intent: ActionIntent): ActionDescriptor | null {
    switch (intent.kind) {
      case 'pickup':
        return { kind: 'pickup', autCost: DEFAULT_AUT.pickup, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'drop':
        return { kind: 'drop', autCost: DEFAULT_AUT.drop, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'equip':
      case 'unequip':
        return { kind: intent.kind, autCost: DEFAULT_AUT.equip, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'install_augment':
        return { kind: 'install_augment', autCost: DEFAULT_AUT.install, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'remove_augment':
        return { kind: 'remove_augment', autCost: DEFAULT_AUT.remove, heatGenerated: 0, noiseLevel: 'quiet' };
      case 'invoke_augment':
        return this.describeInvokeAugment(world, intent);
      case 'use_item':
        return this.describeUseItem(world, intent);
      default:
        return null;
    }
  }

  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    switch (intent.kind) {
      case 'pickup':
        return this.canPickup(world, intent);
      case 'drop':
        return this.canDrop(world, intent);
      case 'equip':
        return this.canEquip(world, intent);
      case 'unequip':
        return this.canUnequip(world, intent);
      case 'use_item':
        return this.canUseItem(world, intent);
      case 'install_augment':
        return this.canInstallAugment(world, intent);
      case 'remove_augment':
        return this.canRemoveAugment(world, intent);
      case 'invoke_augment':
        return this.canInvokeAugment(world, intent);
      default:
        return { ok: false, reason: 'Unsupported item action' };
    }
  }

  resolve(world: WorldState, intent: ActionIntent): ItemActionResult {
    switch (intent.kind) {
      case 'pickup':
        return this.resolvePickup(world, intent);
      case 'drop':
        return this.resolveDrop(world, intent);
      case 'equip':
        return this.resolveEquip(world, intent);
      case 'unequip':
        return this.resolveUnequip(world, intent);
      case 'use_item':
        return this.resolveUseItem(world, intent);
      case 'install_augment':
        return this.resolveInstallAugment(world, intent);
      case 'remove_augment':
        return this.resolveRemoveAugment(world, intent);
      case 'invoke_augment':
        return this.resolveInvokeAugment(world, intent);
      default:
        return reject('Unsupported item action');
    }
  }

  identify(
    world: WorldState,
    itemInstanceId: ItemInstanceId,
    method: 'use' | 'scan' | 'shop' | 'install',
  ): GameEvent[] {
    const instance = getItemInstance(world, itemInstanceId);
    if (!instance) return [msg('Item not found.', 'warning')];

    const def = this.catalog.items.get(instance.defId);
    if (!def) return [msg('Unknown item type.', 'warning')];

    const rules = this.catalog.identification.rules;
    const previous = instance.identified;
    const next = nextIdentificationState(previous, method, rules);
    if (next === previous) return [];

    instance.identified = next;
    if (next === true) {
      this.revealInstanceProperties(instance, def);
    }

    return [
      {
        type: 'ItemIdentified',
        itemInstanceId,
        partial: next === 'partial',
      },
      msg(
        next === 'partial'
          ? `${def.name}: partially calibrated.`
          : `Identified: ${def.name}.`,
        'info',
      ),
    ];
  }

  createInstance(defIdRaw: ItemDefId, appearanceSeed: number, quantity = 1): ItemInstance {
    const def = this.catalog.items.get(defIdRaw);
    if (!def) {
      return createItemInstance(itemInstanceId(crypto.randomUUID()), defIdRaw, appearanceSeed, quantity);
    }
    const instance = createIdentifiedItemInstance(
      itemInstanceId(crypto.randomUUID()),
      def,
      appearanceSeed,
      quantity,
    );
    if (instance.identified === true) {
      this.revealInstanceProperties(instance, def);
    }
    return instance;
  }

  // --- Pickup / drop ---

  private canPickup(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const pos = getComponent(actor, 'position');
    const inv = getComponent(actor, 'inventory');
    if (!pos || !inv) return { ok: false, reason: 'Cannot carry items' };

    const itemId = this.resolveGroundItemTarget(world, intent, pos.x, pos.y);
    if (!itemId) return { ok: false, reason: 'Nothing to pick up here' };
    if (inv.itemIds.length >= inv.capacity) return { ok: false, reason: 'Inventory full' };

    return { ok: true };
  }

  private resolvePickup(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canPickup(world, intent);
    if (!check.ok) return reject(check.reason);

    const actor = getEntity(world, intent.actorId)!;
    const pos = requireComponent(actor, 'position');
    const inv = requireComponent(actor, 'inventory');
    const floor = actorFloor(world, intent.actorId);
    if (!floor) return reject('Actor not on a floor');
    const itemId = this.resolveGroundItemTarget(world, intent, pos.x, pos.y)!;

    const cellPos = findGroundItemCell(floor, itemId);
    if (!cellPos) return reject('Item not on floor');

    const cell = getCell(floor, cellPos.x, cellPos.y)!;
    cell.items = cell.items.filter((id) => id !== itemId);

    if (!addToInventory(inv, itemId)) return reject('Inventory full');

    return ok([
      { type: 'ItemPickedUp', actorId: intent.actorId, itemInstanceId: itemId },
      msg('Picked up item.', 'info'),
    ]);
  }

  private resolveGroundItemTarget(
    world: WorldState,
    intent: ActionIntent,
    actorX: number,
    actorY: number,
  ): ItemInstanceId | undefined {
    const floor = actorFloor(world, intent.actorId);
    if (!floor) return undefined;

    if (intent.target?.kind === 'item') {
      const itemId = intent.target.itemInstanceId;
      const cellPos = findGroundItemCell(floor, itemId);
      if (!cellPos || !isAdjacent(actorX, actorY, cellPos.x, cellPos.y)) return undefined;
      return itemId;
    }

    if (intent.target?.kind === 'tile') {
      const { x, y } = intent.target;
      if (!isAdjacent(actorX, actorY, x, y)) return undefined;
      const cell = getCell(floor, x, y);
      return cell?.items[0];
    }

    if (intent.target?.kind === 'direction') {
      const { dx, dy } = intent.target;
      const x = actorX + dx;
      const y = actorY + dy;
      const cell = getCell(floor, x, y);
      return cell?.items[0];
    }

    // Same tile pickup (autoexplore edge case)
    const here = getCell(floor, actorX, actorY);
    return here?.items[0];
  }

  private canDrop(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    const itemId = this.itemTarget(intent);
    if (!itemId) return { ok: false, reason: 'No item specified' };

    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const inv = getComponent(actor, 'inventory');
    if (!inv || !inventoryHas(inv, itemId)) {
      return { ok: false, reason: 'Item not in inventory' };
    }

    const equip = getComponent(actor, 'equipment');
    if (equip && Object.values(equip.slots).includes(itemId)) {
      return { ok: false, reason: 'Unequip first' };
    }

    return { ok: true };
  }

  private resolveDrop(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canDrop(world, intent);
    if (!check.ok) return reject(check.reason);

    const itemId = this.itemTarget(intent)!;
    const actor = getEntity(world, intent.actorId)!;
    const pos = requireComponent(actor, 'position');
    const inv = requireComponent(actor, 'inventory');
    const floor = actorFloor(world, intent.actorId);
    if (!floor) return reject('Actor not on a floor');

    removeFromInventory(inv, itemId);
    const cell = getCell(floor, pos.x, pos.y);
    if (!cell) return reject('Invalid tile');
    cell.items.push(itemId);

    return ok([msg('Dropped item.', 'info')]);
  }

  // --- Equip ---

  private canEquip(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    const itemId = this.itemTarget(intent);
    if (!itemId) return { ok: false, reason: 'No item specified' };

    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const inv = getComponent(actor, 'inventory');
    if (!inv || !inventoryHas(inv, itemId)) {
      return { ok: false, reason: 'Item not in inventory' };
    }

    const instance = getItemInstance(world, itemId);
    if (!instance) return { ok: false, reason: 'Item missing' };

    const def = this.catalog.items.get(instance.defId);
    if (!def?.equipSlot) return { ok: false, reason: 'Not equippable' };

    const equip = getComponent(actor, 'equipment');
    if (equip && Object.values(equip.slots).includes(itemId)) {
      return { ok: false, reason: 'Already equipped' };
    }

    return { ok: true };
  }

  private resolveEquip(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canEquip(world, intent);
    if (!check.ok) return reject(check.reason);

    const itemId = this.itemTarget(intent)!;
    const actor = getEntity(world, intent.actorId)!;
    const inv = requireComponent(actor, 'inventory');
    let equip = getComponent(actor, 'equipment');
    if (!equip) {
      equip = { kind: 'equipment', slots: {} };
      actor.components.equipment = equip;
    }

    const instance = getItemInstance(world, itemId)!;
    const def = this.catalog.items.get(instance.defId)!;
    const slot = def.equipSlot!;

    if (def.weapon?.handed === 'two') {
      const offHand = equip.slots.secondary;
      if (offHand) {
        delete equip.slots.secondary;
        addToInventory(inv, offHand);
      }
    }

    if (slot === 'secondary') {
      const primaryId = equip.slots.primary;
      if (primaryId) {
        const primaryDef = this.catalog.items.get(getItemInstance(world, primaryId)!.defId);
        if (primaryDef?.weapon?.handed === 'two') {
          return reject('Two-handed weapon blocks off-hand');
        }
      }
    }

    const displaced = equip.slots[slot];
    removeFromInventory(inv, itemId);
    if (displaced) {
      addToInventory(inv, displaced);
    }
    equip.slots[slot] = itemId;

    return ok([msg(`Equipped ${def.name}.`, 'info')]);
  }

  private canUnequip(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    const slot = payloadString(intent.payload, 'slot') as EquipmentSlotKind | undefined;
    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const equip = getComponent(actor, 'equipment');
    if (!equip) return { ok: false, reason: 'Nothing equipped' };

    if (slot) {
      if (!equip.slots[slot]) return { ok: false, reason: 'Slot empty' };
      return { ok: true };
    }

    const itemId = this.itemTarget(intent);
    if (!itemId) return { ok: false, reason: 'No slot or item specified' };
    if (!Object.values(equip.slots).includes(itemId)) {
      return { ok: false, reason: 'Item not equipped' };
    }
    return { ok: true };
  }

  private resolveUnequip(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canUnequip(world, intent);
    if (!check.ok) return reject(check.reason);

    const actor = getEntity(world, intent.actorId)!;
    const equip = requireComponent(actor, 'equipment');
    const inv = requireComponent(actor, 'inventory');

    let slot = payloadString(intent.payload, 'slot') as EquipmentSlotKind | undefined;
    let itemId = this.itemTarget(intent);

    if (!slot && itemId) {
      for (const [s, id] of Object.entries(equip.slots)) {
        if (id === itemId) {
          slot = s as EquipmentSlotKind;
          break;
        }
      }
    }

    if (!slot || !equip.slots[slot]) return reject('Slot empty');

    itemId = equip.slots[slot]!;
    delete equip.slots[slot];

    if (inv.itemIds.length >= inv.capacity) {
      return reject('Inventory full');
    }
    addToInventory(inv, itemId);

    const def = this.catalog.items.get(getItemInstance(world, itemId)!.defId);
    return ok([msg(def ? `Unequipped ${def.name}.` : 'Unequipped.', 'info')]);
  }

  // --- Use item ---

  private describeUseItem(world: WorldState, intent: ActionIntent): ActionDescriptor | null {
    const itemId = this.itemTarget(intent);
    if (!itemId) return null;
    const instance = getItemInstance(world, itemId);
    const def = instance ? this.catalog.items.get(instance.defId) : undefined;
    const aut = def?.consumable?.autCost ?? DEFAULT_AUT.use;
    const heat = def?.consumable?.heatGenerated ?? 0;
    const noise = def?.consumable?.noiseLevel ?? 'quiet';
    return { kind: 'use_item', autCost: aut, heatGenerated: heat, noiseLevel: noise };
  }

  private canUseItem(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    if (payloadString(intent.payload, 'source') === 'augment') {
      return this.canInvokeAugment(world, {
        ...intent,
        kind: 'invoke_augment',
        payload: {
          slotKey: payloadString(intent.payload, 'slotKey'),
          abilityId: payloadString(intent.payload, 'abilityId'),
        },
      });
    }

    const itemId = this.itemTarget(intent);
    if (!itemId) return { ok: false, reason: 'No item specified' };

    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const inv = getComponent(actor, 'inventory');
    if (!inv || !inventoryHas(inv, itemId)) {
      return { ok: false, reason: 'Item not in inventory' };
    }

    const instance = getItemInstance(world, itemId);
    const def = instance ? this.catalog.items.get(instance.defId) : undefined;
    if (!def?.consumable) return { ok: false, reason: 'Not usable' };

    if (def.consumable.effectId === 'identify_item') {
      const targetId = payloadString(intent.payload, 'targetItemInstanceId') as ItemInstanceId | undefined;
      if (!targetId) return { ok: false, reason: 'Select an item to scan' };
      if (!getItemInstance(world, targetId)) return { ok: false, reason: 'Target not found' };
    }

    return { ok: true };
  }

  private resolveUseItem(world: WorldState, intent: ActionIntent): ItemActionResult {
    if (payloadString(intent.payload, 'source') === 'augment') {
      return this.resolveInvokeAugment(world, {
        ...intent,
        kind: 'invoke_augment',
        payload: {
          slotKey: payloadString(intent.payload, 'slotKey'),
          abilityId: payloadString(intent.payload, 'abilityId'),
        },
      });
    }

    const check = this.canUseItem(world, intent);
    if (!check.ok) return reject(check.reason);

    const itemId = this.itemTarget(intent)!;
    const instance = getItemInstance(world, itemId)!;
    const def = this.catalog.items.get(instance.defId)!;
    const events: GameEvent[] = [];

    if (def.consumable!.effectId === 'identify_item') {
      const targetId = payloadString(intent.payload, 'targetItemInstanceId') as ItemInstanceId;
      events.push(...this.identify(world, targetId, 'scan'));
      events.push(...this.identify(world, itemId, 'scan'));
    } else {
      events.push(msg(`Used ${def.name}.`, 'info'));
    }

    instance.quantity -= 1;
    if (instance.quantity <= 0) {
      removeFromInventory(requireComponent(getEntity(world, intent.actorId)!, 'inventory'), itemId);
      world.itemInstances.delete(itemId);
    }

    return ok(events, {
      autCostOverride: def.consumable!.autCost,
      heatOverride: def.consumable!.heatGenerated,
    });
  }

  // --- Augments ---

  private canInstallAugment(
    world: WorldState,
    intent: ActionIntent,
  ): { ok: true } | { ok: false; reason: string } {
    const slotKey = payloadString(intent.payload, 'slotKey') as AugmentSlotKey | undefined;
    if (!slotKey) return { ok: false, reason: 'No slot specified' };

    if (intent.target?.kind !== 'item') {
      return { ok: false, reason: 'Install requires a chip from inventory' };
    }

    const chipItemId = intent.target.itemInstanceId;
    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const inv = getComponent(actor, 'inventory');
    if (!inv || !inventoryHas(inv, chipItemId)) {
      return { ok: false, reason: 'Chip not in inventory' };
    }

    const augmentDefId = this.augmentDefIdFromChipItem(world, chipItemId);
    if (!augmentDefId) {
      return { ok: false, reason: 'Item is not an augment chip' };
    }

    const payloadDefId = payloadString(intent.payload, 'augmentDefId');
    if (payloadDefId && payloadDefId !== augmentDefId) {
      return { ok: false, reason: 'Chip does not match augment' };
    }

    return this.augmentRules.canInstall(world, intent.actorId, augmentDefId, slotKey);
  }

  private resolveInstallAugment(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canInstallAugment(world, intent);
    if (!check.ok) return reject(check.reason);

    if (intent.target?.kind !== 'item') {
      return reject('Install requires a chip from inventory');
    }

    const slotKey = payloadString(intent.payload, 'slotKey') as AugmentSlotKey;
    const chipItemId = intent.target.itemInstanceId;
    const augmentDefId = this.augmentDefIdFromChipItem(world, chipItemId)!;

    const actor = getEntity(world, intent.actorId)!;
    const inv = requireComponent(actor, 'inventory');
    if (!inventoryHas(inv, chipItemId)) return reject('Chip not in inventory');

    const chip = getItemInstance(world, chipItemId);
    if (chip && chip.identified !== true) {
      this.identify(world, chipItemId, 'install');
    }

    removeFromInventory(inv, chipItemId);
    world.itemInstances.delete(chipItemId);

    const events = this.augmentRules.installChip(
      world,
      intent.actorId,
      slotKey,
      augmentDefId,
      chipItemId,
    );

    if (events.some((e) => e.type === 'MessageLog' && e.severity === 'warning')) {
      return { events, consumed: false };
    }

    return ok(events, { autCostOverride: DEFAULT_AUT.install });
  }

  private canRemoveAugment(
    world: WorldState,
    intent: ActionIntent,
  ): { ok: true } | { ok: false; reason: string } {
    const slotKey = payloadString(intent.payload, 'slotKey') as AugmentSlotKey | undefined;
    if (!slotKey) return { ok: false, reason: 'No slot specified' };

    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const slotsComp = getComponent(actor, 'augment_slots');
    if (!slotsComp?.slots[slotKey]) return { ok: false, reason: 'Slot empty' };

    return { ok: true };
  }

  private resolveRemoveAugment(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canRemoveAugment(world, intent);
    if (!check.ok) return reject(check.reason);

    const slotKey = payloadString(intent.payload, 'slotKey') as AugmentSlotKey;
    const events = this.augmentRules.onRemove(world, intent.actorId, slotKey);
    return ok(events, { autCostOverride: DEFAULT_AUT.remove });
  }

  private describeInvokeAugment(world: WorldState, intent: ActionIntent): ActionDescriptor | null {
    const parsed = this.parseInvokePayload(intent);
    if (!parsed) return null;
    const { slotKey, abilityId } = parsed;

    const actor = getEntity(world, intent.actorId);
    const installed = actor ? getComponent(actor, 'augment_slots')?.slots[slotKey] : undefined;
    const def = installed ? this.catalog.augments.get(installed.defId) : undefined;
    const active = def?.actives.find((a) => a.id === abilityId);
    if (!active) return null;

    return {
      kind: 'invoke_augment',
      autCost: active.autCost,
      heatGenerated: active.heatGenerated,
      noiseLevel: active.noiseLevel,
    };
  }

  private canInvokeAugment(
    world: WorldState,
    intent: ActionIntent,
  ): { ok: true } | { ok: false; reason: string } {
    const parsed = this.parseInvokePayload(intent);
    if (!parsed) return { ok: false, reason: 'Missing slotKey or abilityId' };

    const actor = getEntity(world, intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };

    const installed = getComponent(actor, 'augment_slots')?.slots[parsed.slotKey];
    if (!installed) return { ok: false, reason: 'No chip in slot' };

    const def = this.catalog.augments.get(installed.defId);
    const active = def?.actives.find((a) => a.id === parsed.abilityId);
    if (!active) return { ok: false, reason: 'Unknown ability' };

    const cd = this.augmentRules.activeCooldownRemaining(installed, parsed.abilityId);
    if (cd > 0) return { ok: false, reason: `Cooldown (${cd} aut)` };

    return { ok: true };
  }

  private resolveInvokeAugment(world: WorldState, intent: ActionIntent): ItemActionResult {
    const check = this.canInvokeAugment(world, intent);
    if (!check.ok) return reject(check.reason);

    const parsed = this.parseInvokePayload(intent)!;
    const actor = getEntity(world, intent.actorId)!;
    const installed = requireComponent(actor, 'augment_slots').slots[parsed.slotKey]!;
    const def = this.catalog.augments.get(installed.defId)!;
    const active = def.actives.find((a) => a.id === parsed.abilityId)!;

    const events = this.augmentRules.onActiveUse(
      world,
      intent.actorId,
      parsed.slotKey,
      parsed.abilityId,
    );

    if (active.effect.needsCombatLogic) {
      events.push(
        msg(
          `${active.name}: combat resolver must apply "${active.effect.id}" (see combat-flags.json).`,
          'flavor',
        ),
      );
    }

    return ok(events, {
      autCostOverride: active.autCost,
      heatOverride: active.heatGenerated,
    });
  }

  private parseInvokePayload(
    intent: ActionIntent,
  ): { slotKey: AugmentSlotKey; abilityId: string } | undefined {
    const slotKey = payloadString(intent.payload, 'slotKey') as AugmentSlotKey | undefined;
    const abilityId = payloadString(intent.payload, 'abilityId');
    if (!slotKey || !abilityId) return undefined;
    return { slotKey, abilityId };
  }

  private augmentDefIdFromChipItem(
    world: WorldState,
    chipItemId: ItemInstanceId,
  ): AugmentDefId | undefined {
    const instance = getItemInstance(world, chipItemId);
    if (!instance) return undefined;

    const asAugment = defId(instance.defId) as AugmentDefId;
    if (this.catalog.augments.has(asAugment)) return asAugment;

    if (instance.defId.startsWith('augment_')) {
      const stripped = instance.defId.replace(/^augment_/, '') as AugmentDefId;
      if (this.catalog.augments.has(stripped)) return stripped;
    }

    return undefined;
  }

  private itemTarget(intent: ActionIntent): ItemInstanceId | undefined {
    if (intent.target?.kind === 'item') return intent.target.itemInstanceId;
    const fromPayload = payloadString(intent.payload, 'itemInstanceId');
    return fromPayload ? (fromPayload as ItemInstanceId) : undefined;
  }

  private revealInstanceProperties(instance: ItemInstance, def: ItemDefinition): void {
    if (def.weapon) {
      instance.properties.durability = def.weapon.durability;
      if (def.weapon.ammoCapacity !== undefined) {
        instance.properties.ammo = def.weapon.ammoCapacity;
      }
      instance.properties.weaponHeat = 0;
    }
  }
}

export function createItemResolver(
  catalog: ContentCatalog,
  factionRules?: IFactionRules,
): ItemResolver {
  return new ItemResolver(catalog, factionRules);
}
