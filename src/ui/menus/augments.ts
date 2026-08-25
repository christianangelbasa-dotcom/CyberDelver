import type { AugmentDefId, EntityId } from '../../core/types.js';
import type { ActionIntent } from '../../events/events.js';
import type { WorldState } from '../../core/world.js';
import { getPlayer } from '../../core/world.js';
import { getComponent } from '../../entities/entity.js';
import type { AugmentSlotKey } from '../../entities/components.js';
import type { AugmentDefinition, InstalledAugment } from '../../items/augment.js';
import { colorize } from '../palette.js';

export type AugmentDefLookup = (defId: AugmentDefId) => AugmentDefinition | undefined;

export type AugmentMenuState = {
  selectedSlot?: AugmentSlotKey;
  chipIndex: number;
};

export function renderAugmentMenu(
  world: WorldState,
  state: AugmentMenuState,
  getAugmentDef: AugmentDefLookup,
): string {
  const player = getPlayer(world);
  const augmentSlots = getComponent(player, 'augment_slots');
  const corruption = getComponent(player, 'cyber_corruption');
  const inv = getComponent(player, 'inventory');

  const level = corruption?.level ?? 0;
  const max = corruption?.max ?? 1;

  const lines: string[] = [];
  lines.push('┌─ AUGMENT SLOTS ────────────────────────────────────────────┐');
  lines.push(
    `│ CORRUPTION  ${colorize(`${level} / ${max}`, 'sickly_green')}`.padEnd(60) + '│',
  );
  lines.push('├──────────┬─────────────────────────────────────────────────┤');

  const installed = augmentSlots?.slots ?? {};
  for (const [slotKey, aug] of Object.entries(installed) as [string, InstalledAugment][]) {
    const selected = state.selectedSlot === slotKey ? '>' : ' ';
    const def = getAugmentDef(aug.defId);
    const name = def?.name ?? aug.defId;
    const cost = def?.corruptionCost ?? '?';
    const row = `${selected}${slotKey.padEnd(8)} │ ◆ ${name} (+${cost} corrupt) [rm]`;
    lines.push(`│ ${row}`.padEnd(60) + '│');
  }

  if (Object.keys(installed).length === 0) {
    lines.push('│ (no augments installed)                                  │');
  }

  lines.push('├──────────┴─────────────────────────────────────────────────┤');

  const chips: string[] = [];
  if (inv) {
    for (const itemId of inv.itemIds) {
      const inst = world.itemInstances.get(itemId);
      if (!inst) continue;
      const def = getAugmentDef(inst.defId as AugmentDefId);
      if (def) chips.push(def.name);
    }
  }
  const chipLine =
    chips.length > 0
      ? `Chips in bag: ${chips.map((c, i) => `[${i + 1}] ${c}`).join('  ')}`
      : 'Chips in bag: (none)';
  lines.push(`│ ${chipLine.slice(0, 58)}`.padEnd(60) + '│');
  lines.push('│ [1-9] install  [r] remove  [q] back                          │');
  lines.push('└────────────────────────────────────────────────────────────┘');
  return lines.join('\n');
}

export function augmentKeyToIntent(
  key: string,
  actorId: EntityId,
  world: WorldState,
  state: AugmentMenuState,
): ActionIntent | null {
  if (key === 'q' || key === 'Escape') return null;

  if (key === 'r' && state.selectedSlot) {
    return {
      actorId,
      kind: 'remove_augment',
      payload: { slotKey: state.selectedSlot },
    };
  }

  const digit = Number.parseInt(key, 10);
  if (digit >= 1 && digit <= 9) {
    const player = getPlayer(world);
    const inv = getComponent(player, 'inventory');
    const itemId = inv?.itemIds[digit - 1];
    if (!itemId) return null;
    return {
      actorId,
      kind: 'install_augment',
      target: { kind: 'item', itemInstanceId: itemId },
      payload: state.selectedSlot ? { slotKey: state.selectedSlot } : undefined,
    };
  }

  return null;
}
