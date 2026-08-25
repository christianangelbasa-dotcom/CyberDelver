import type { EntityId, ItemDefId } from '../../core/types.js';
import type { ActionIntent } from '../../events/events.js';
import type { WorldState } from '../../core/world.js';
import { getPlayer } from '../../core/world.js';
import { getComponent } from '../../entities/entity.js';
import type { ItemDefinition } from '../../items/item.js';
import { colorize } from '../palette.js';

export type ItemDefLookup = (defId: ItemDefId) => ItemDefinition | undefined;

export type InventoryMenuState = {
  cursor: number;
};

export function renderInventoryMenu(
  world: WorldState,
  state: InventoryMenuState,
  getItemDef: ItemDefLookup,
): string {
  const player = getPlayer(world);
  const inv = getComponent(player, 'inventory');
  const lines: string[] = [];
  lines.push('┌─ INVENTORY ─────────────────────────────────────┐');

  if (!inv || inv.itemIds.length === 0) {
    lines.push('│ (empty)                                        │');
  } else {
    const cap = `${inv.itemIds.length}/${inv.capacity}`;
    lines.push(`│ (${cap})`.padEnd(49) + '│');
    inv.itemIds.forEach((itemId, index) => {
      const instance = world.itemInstances.get(itemId);
      if (!instance) return;
      const def = getItemDef(instance.defId);
      const unknown = instance.identified === false;
      const name = unknown ? (def?.unknownName ?? 'Unknown') : (def?.name ?? instance.defId);
      const tag = def?.category ?? def?.tags[0] ?? 'item';
      const marker = index === state.cursor ? '>' : ' ';
      const suffix = unknown ? ' ?' : '';
      const label = `${marker} ${String.fromCharCode(97 + index)}) ${name}`.padEnd(28);
      const tagPart = `[${tag}]${suffix}`.padStart(16);
      const row = `${label}${tagPart}`;
      const colored = unknown ? colorize(row, 'static') : colorize(row, 'default');
      lines.push(`│ ${colored}`.padEnd(49 + (unknown ? 9 : 0)) + '│');
    });
  }

  lines.push('├────────────────────────────────────────────────┤');
  lines.push('│ [Enter] use/equip  [d]rop  [q]uit              │');
  lines.push('└────────────────────────────────────────────────┘');
  return lines.join('\n');
}

/** Stub key handler — returns an ActionIntent or null. */
export function inventoryKeyToIntent(
  key: string,
  actorId: EntityId,
  world: WorldState,
  state: InventoryMenuState,
): ActionIntent | null {
  const player = getPlayer(world);
  const inv = getComponent(player, 'inventory');
  if (!inv) return null;

  if (key === 'q' || key === 'Escape') return null;

  if (key === 'd' && inv.itemIds[state.cursor]) {
    return {
      actorId,
      kind: 'drop',
      target: { kind: 'item', itemInstanceId: inv.itemIds[state.cursor]! },
    };
  }

  if (key === 'Enter' && inv.itemIds[state.cursor]) {
    return {
      actorId,
      kind: 'use_item',
      target: { kind: 'item', itemInstanceId: inv.itemIds[state.cursor]! },
    };
  }

  if (key === 'ArrowUp') {
    state.cursor = Math.max(0, state.cursor - 1);
    return null;
  }
  if (key === 'ArrowDown') {
    state.cursor = Math.min(Math.max(0, inv.itemIds.length - 1), state.cursor + 1);
    return null;
  }

  return null;
}
