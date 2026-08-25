import type { AugmentDefId, ColorToken, ItemDefId } from '../core/types.js';
import { DEFAULT_CLOCK_CONSTANTS } from '../core/clock.js';
import type { WorldState } from '../core/world.js';
import { getCurrentFloor, getPlayer } from '../core/world.js';
import { getComponent } from '../entities/entity.js';
import type { EventBus, GameEvent } from '../events/events.js';
import type { AugmentDefinition } from '../items/augment.js';
import type { ItemDefinition } from '../items/item.js';
import type { TileCatalog } from '../gen/tiles.js';
import { composeFloorGrid, fogForFloor, type ComposedCell } from './compositor.js';
import { buildHudLines, type HudFlashState } from './hud.js';
import type { MenuKind } from './menus/index.js';
import {
  renderAugmentMenu,
  renderInventoryMenu,
  type AugmentMenuState,
  type InventoryMenuState,
} from './menus/index.js';
import { colorize, visibleLength } from './palette.js';
import { computeCamera, sliceViewport } from './viewport.js';

export type UiContentRefs = {
  tileCatalog: TileCatalog;
  getItemDef?: (defId: ItemDefId) => ItemDefinition | undefined;
  getAugmentDef?: (defId: AugmentDefId) => AugmentDefinition | undefined;
};

export type UiRendererOptions = {
  content: UiContentRefs;
  viewportWidth?: number;
  viewportHeight?: number;
  messageLogLines?: number;
  frameWidth?: number;
  losRadius?: number;
  heatMax?: number;
};

const DEFAULT_VIEW_W = 79;
const DEFAULT_VIEW_H = 21;
const DEFAULT_FRAME_W = 80;
const DEFAULT_LOG_LINES = 2;
const DEFAULT_LOS = 7;

const INPUT_HINT =
  '[i]nv  [a]ugments  [e]quip  [.] wait  [f]ire  [h]ack  [>] descend  [?] help';

type LogEntry = { message: string; severity: 'info' | 'warning' | 'danger' | 'flavor' };

/**
 * Read-only terminal renderer. Subscribes to GameEvent bus per docs/ui.md §1.1.
 * Does not mutate WorldState.
 */
export class UiRenderer {
  readonly options: Required<
    Pick<
      UiRendererOptions,
      'viewportWidth' | 'viewportHeight' | 'messageLogLines' | 'frameWidth' | 'losRadius' | 'heatMax'
    >
  > &
    UiRendererOptions;

  private readonly log: LogEntry[] = [];
  private flash: HudFlashState = {};
  private playerDamageFlash = false;
  private inputFlash = false;
  private unsubscribe?: () => void;

  activeMenu: MenuKind = null;
  inventoryState: InventoryMenuState = { cursor: 0 };
  augmentState: AugmentMenuState = { chipIndex: 0 };
  cursor?: { x: number; y: number; glyph?: string; color?: ColorToken };

  constructor(
    private readonly bus: EventBus,
    options: UiRendererOptions,
  ) {
    this.options = {
      viewportWidth: DEFAULT_VIEW_W,
      viewportHeight: DEFAULT_VIEW_H,
      messageLogLines: DEFAULT_LOG_LINES,
      frameWidth: DEFAULT_FRAME_W,
      losRadius: DEFAULT_LOS,
      heatMax: DEFAULT_CLOCK_CONSTANTS.HEAT_MAX,
      ...options,
    };
  }

  attach(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.bus.subscribe((event) => this.onEvent(event));
  }

  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  /** Mark full redraw — e.g. after external world snapshot swap. */
  invalidate(): void {
    /* event-driven redraw; kept for host integration */
  }

  render(world: WorldState): string {
    this.playerId = world.playerId;
    const frame = this.buildFrame(world);
    this.playerDamageFlash = false;
    this.inputFlash = false;
    this.flash = {};
    return frame;
  }

  private onEvent(event: GameEvent): void {
    switch (event.type) {
      case 'EntityDamaged':
        if (this.playerId && event.entityId === this.playerId) {
          this.playerDamageFlash = true;
        }
        break;
      case 'HeatThresholdCrossed':
        this.flash.heatFlash = true;
        break;
      case 'StandingChanged':
      case 'WrathTriggered':
        this.flash.wrathFlash = true;
        break;
      case 'MessageLog':
        this.log.push({ message: event.message, severity: event.severity });
        while (this.log.length > this.options.messageLogLines * 4) {
          this.log.shift();
        }
        break;
      case 'ActionRejected':
        this.inputFlash = true;
        this.log.push({ message: event.reason, severity: 'warning' });
        break;
      default:
        break;
    }
  }

  private playerId?: import('../core/types.js').EntityId;

  private buildFrame(world: WorldState): string {
    if (this.activeMenu === 'inventory' && this.options.content.getItemDef) {
      return renderInventoryMenu(world, this.inventoryState, this.options.content.getItemDef);
    }
    if (this.activeMenu === 'augments' && this.options.content.getAugmentDef) {
      return renderAugmentMenu(world, this.augmentState, this.options.content.getAugmentDef);
    }

    const fw = this.options.frameWidth;
    const lines: string[] = [];

    lines.push(boxLine('╔', '═', '╗', fw));
    const hud = buildHudLines(world, this.options.heatMax, this.flash);
    lines.push(boxRow(hud.line1, fw));
    lines.push(boxRow(hud.line2, fw));
    lines.push(boxLine('╠', '═', '╣', fw));

    const logSlice = this.log.slice(-this.options.messageLogLines);
    for (const entry of logSlice) {
      const colored =
        entry.severity === 'danger'
          ? colorize(entry.message, 'blood')
          : entry.severity === 'warning'
            ? colorize(entry.message, 'warning')
            : entry.severity === 'flavor'
              ? colorize(entry.message, 'dim')
              : entry.message;
      lines.push(boxRow(colored, fw));
    }
    for (let i = logSlice.length; i < this.options.messageLogLines; i++) {
      lines.push(boxRow('', fw));
    }

    lines.push(boxLine('╠', '═', '╣', fw));

    for (const mapLine of this.renderMap(world)) {
      lines.push(boxRow(mapLine, fw));
    }

    lines.push(boxLine('╠', '═', '╣', fw));
    const hint = this.inputFlash ? colorize(INPUT_HINT, 'warning') : INPUT_HINT;
    lines.push(boxRow(hint, fw));
    lines.push(boxLine('╚', '═', '╝', fw));

    return lines.join('\n');
  }

  private renderMap(world: WorldState): string[] {
    const floor = getCurrentFloor(world);
    const player = getPlayer(world);
    const pos = getComponent(player, 'position');
    if (!pos) {
      return [colorize('(no player position)', 'warning')];
    }

    const corruption = getComponent(player, 'cyber_corruption');
    const augmentGlow =
      corruption !== undefined && corruption.max > 0 && corruption.level / corruption.max > 0.5;

    const fog = fogForFloor(world, floor);
    const grid = composeFloorGrid(world, floor, {
      catalog: this.options.content.tileCatalog,
      fog,
      floorId: floor.id,
      playerId: world.playerId,
      playerPos: { x: pos.x, y: pos.y },
      losRadius: this.options.losRadius,
      getItemDef: this.options.content.getItemDef,
      cursor: this.cursor,
      playerDamageFlash: this.playerDamageFlash,
      augmentGlow,
    });

    const camera = computeCamera(
      floor.width,
      floor.height,
      pos.x,
      pos.y,
      this.options.viewportWidth,
      this.options.viewportHeight,
    );
    const view = sliceViewport(grid, camera, this.options.viewportWidth, this.options.viewportHeight);
    const rows = view.map((row) => row.map(formatCell).join(''));
    while (rows.length < this.options.viewportHeight) {
      rows.push('');
    }
    return rows.slice(0, this.options.viewportHeight);
  }
}

function formatCell(cell: ComposedCell): string {
  if (cell.reverse) {
    const inner = colorize(cell.glyph, cell.color).replace(/\x1b\[0m/g, '');
    return `\x1b[7m${inner}\x1b[0m`;
  }
  return colorize(cell.glyph, cell.color);
}

function boxLine(left: string, fill: string, right: string, width: number): string {
  return left + fill.repeat(Math.max(0, width - 2)) + right;
}

function boxRow(text: string, frameWidth: number): string {
  const innerWidth = frameWidth - 4;
  return `║ ${padVisible(text, innerWidth)} ║`;
}

function padVisible(text: string, width: number): string {
  const len = visibleLength(text);
  if (len >= width) return truncateVisible(text, width);
  return text + ' '.repeat(width - len);
}

function truncateVisible(text: string, max: number): string {
  let out = '';
  let len = 0;
  const parts = text.split(/(\x1b\[[0-9;]*m)/);
  let active = '';
  for (const part of parts) {
    if (part.startsWith('\x1b[')) {
      out += part;
      if (part === '\x1b[0m') active = '';
      else active = part;
      continue;
    }
    for (const ch of part) {
      if (len >= max) break;
      out += ch;
      len++;
    }
  }
  if (active) out += '\x1b[0m';
  return out;
}

/** Factory helper — attaches bus subscription immediately. */
export function createUiRenderer(bus: EventBus, options: UiRendererOptions): UiRenderer {
  const renderer = new UiRenderer(bus, options);
  renderer.attach();
  return renderer;
}

/** One-shot render without retaining an event subscription. */
export function renderWorldToTerminal(world: WorldState, options: UiRendererOptions): string {
  const renderer = new UiRenderer({ emit: () => undefined, subscribe: () => () => undefined }, options);
  return renderer.render(world);
}
