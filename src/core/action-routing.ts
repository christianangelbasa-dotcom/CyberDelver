import type { ActionKind } from './types.js';

/** Subsystem that owns validation + resolution for an ActionKind. */
export type ActionOwner = 'map' | 'combat' | 'items' | 'factions';

/** See ARCHITECTURE.md §2.3.1 */
export function getActionOwner(kind: ActionKind): ActionOwner {
  switch (kind) {
    case 'move':
    case 'wait':
    case 'autoexplore_step':
      return 'map';
    case 'attack':
    case 'fire':
    case 'hack':
    case 'jack_in':
    case 'jack_out':
    case 'break_door':
      return 'combat';
    case 'use_item':
    case 'equip':
    case 'unequip':
    case 'pickup':
    case 'drop':
    case 'install_augment':
    case 'remove_augment':
    case 'invoke_augment':
      return 'items';
    case 'invoke_boon':
      return 'factions';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}
