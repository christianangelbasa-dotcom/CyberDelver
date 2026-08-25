import type { WorldState } from '../core/world.js';
import type { EntityId } from '../core/types.js';
import type { ActionIntent, ActionDescriptor, GameEvent } from '../events/events.js';
import type { ItemInstance, ItemDefinition } from '../items/item.js';
import type { ItemInstanceId, ItemDefId } from '../core/types.js';

export type ItemActionResult = {
  events: GameEvent[];
  autCostOverride?: number;
  heatOverride?: number;
  consumed: boolean;
};

/** Items/augments agent implements use, equip, identify, pickup/drop. */
export interface IItemResolver {
  describeAction(world: WorldState, intent: ActionIntent): ActionDescriptor | null;
  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string };
  resolve(world: WorldState, intent: ActionIntent): ItemActionResult;

  /** Reveal properties on item — scanner, use-identify, etc. */
  identify(
    world: WorldState,
    itemInstanceId: ItemInstanceId,
    method: 'use' | 'scan' | 'shop',
  ): GameEvent[];

  createInstance(defId: ItemDefId, appearanceSeed: number, quantity?: number): ItemInstance;
}

/** Augment install/remove validation and corruption — items agent implements. */
export interface IAugmentRules {
  canInstall(
    world: WorldState,
    entityId: EntityId,
    augmentDefId: import('../core/types.js').AugmentDefId,
    slot: import('../entities/components.js').AugmentSlotKind,
  ): { ok: true } | { ok: false; reason: string };

  onInstall(world: WorldState, entityId: EntityId, slot: string): GameEvent[];
  onRemove(world: WorldState, entityId: EntityId, slot: string): GameEvent[];

  /** Corruption delta after install/stack change */
  corruptionDelta(world: WorldState, entityId: EntityId): number;
}

export type ContentCatalog = {
  items: Map<ItemDefId, ItemDefinition>;
  /** Other catalogs added by balance agent */
};

/** Balance agent implements JSON/YAML loading from data/. */
export interface IContentLoader {
  loadAll(rootPath: string): Promise<ContentCatalog>;
  getItem(defId: ItemDefId): ItemDefinition | undefined;
}
