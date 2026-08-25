import type { WorldState } from '../core/world.js';
import type { EntityId, AugmentDefId, ItemDefId } from '../core/types.js';
import type { ActionIntent, ActionDescriptor, GameEvent } from '../events/events.js';
import type { ItemInstance, ItemDefinition } from '../items/item.js';
import type { ItemInstanceId } from '../core/types.js';
import type { AugmentDefinition } from '../items/augment.js';
import type { AugmentSlotKind } from '../entities/components.js';
import type { AugmentSlotCatalog } from '../items/slots.js';
import type { CorruptionConfig } from '../items/corruption.js';
import type { IdentificationConfig } from '../items/identification.js';
import type { IEnemyCatalog } from '../enemies/types.js';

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
    method: 'use' | 'scan' | 'shop' | 'install',
  ): GameEvent[];

  createInstance(defId: ItemDefId, appearanceSeed: number, quantity?: number): ItemInstance;
}

/** Augment install/remove validation and corruption — items agent implements. */
export interface IAugmentRules {
  canInstall(
    world: WorldState,
    entityId: EntityId,
    augmentDefId: AugmentDefId,
    slot: AugmentSlotKind,
  ): { ok: true } | { ok: false; reason: string };

  onInstall(world: WorldState, entityId: EntityId, slot: string): GameEvent[];
  onRemove(world: WorldState, entityId: EntityId, slot: string): GameEvent[];

  /** Corruption delta after install/stack change */
  corruptionDelta(world: WorldState, entityId: EntityId): number;
}

export type ContentCatalog = {
  items: Map<ItemDefId, ItemDefinition>;
  augments: Map<AugmentDefId, AugmentDefinition>;
  augmentSlots: AugmentSlotCatalog;
  corruption: CorruptionConfig;
  identification: IdentificationConfig;
  /** Enemies agent catalog — populated by IContentLoader when enemy data is present. */
  enemies?: IEnemyCatalog;
};

/** Balance agent implements JSON/YAML loading from data/. */
export interface IContentLoader {
  loadAll(rootPath: string): Promise<ContentCatalog>;
  getItem(defId: ItemDefId): ItemDefinition | undefined;
  getAugment(defId: AugmentDefId): AugmentDefinition | undefined;
}
