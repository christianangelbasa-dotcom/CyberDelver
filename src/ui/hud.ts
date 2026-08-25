import type { ColorToken, FactionId } from '../core/types.js';
import { DEFAULT_CLOCK_CONSTANTS, getFloorHeat } from '../core/clock.js';
import type { WorldState } from '../core/world.js';
import { getPlayer } from '../core/world.js';
import { getComponent } from '../entities/entity.js';
import type { AugmentSlotKind } from '../entities/components.js';
import type { FactionStandingEntry, FactionStandingState } from '../factions/standing.js';
import { colorize, colorizeReverse } from './palette.js';

/** HUD slot letters — docs/id-registry.md §4 */
export const AUGMENT_SLOT_LETTERS: Readonly<Record<string, string>> = {
  neural: 'N',
  ocular: 'O',
  combat: 'C',
  skeletal: 'S',
  dermal: 'D',
  cardiovascular: 'V',
};

export const AUGMENT_SLOT_ORDER: readonly AugmentSlotKind[] = [
  'neural',
  'ocular',
  'combat',
  'skeletal',
  'dermal',
  'cardiovascular',
];

/** Patron abbreviations — docs/id-registry.md §2.2 */
export const FACTION_ABBREV: Readonly<Record<string, string>> = {
  ripper_doc: 'RIP',
  purist: 'PUR',
  neon_church: 'NEO',
  corpo: 'CRP',
  municipal_watch: 'MUN',
  black_clinic: 'BLK',
  street_gig: 'GIG',
};

export type HudFlashState = {
  heatFlash?: boolean;
  wrathFlash?: boolean;
};

export type HudLines = {
  line1: string;
  line2: string;
};

export function buildHudLines(
  world: WorldState,
  heatMax: number = DEFAULT_CLOCK_CONSTANTS.HEAT_MAX,
  flash: HudFlashState = {},
): HudLines {
  return {
    line1: buildHudLine1(world, heatMax, flash),
    line2: buildHudLine2(world, flash),
  };
}

function buildHudLine1(world: WorldState, heatMax: number, flash: HudFlashState): string {
  const player = getPlayer(world);
  const stats = getComponent(player, 'stats');
  const hp = stats?.hp ?? 0;
  const maxHp = stats?.maxHp ?? 1;
  const credits = stats?.credits ?? 0;
  const heat = getFloorHeat(world.heat, world.currentFloorId);
  const turn = world.clock.playerTurnIndex;

  const floor = world.floors.get(world.currentFloorId);
  const floorLabel = floor ? `${abbrevBranch(floor.branchId)}-${floor.depth}` : '???';

  const hpPct = hp / maxHp;
  const hpToken: ColorToken = hpPct <= 0.25 ? 'blood' : 'default';
  const hpBar = formatBar(hp, maxHp, 8, hpToken);
  const hpText = `${hpBar} ${colorize(`${hp}/${maxHp}`, hpToken)}`;

  const heatToken = heatColor(heat, heatMax);
  const heatBar = formatBar(heat, heatMax, 10, heatToken);
  const heatSegment = flash.heatFlash
    ? colorizeReverse(`${heatBar} ${heat}/${heatMax}`, heatToken)
    : `${heatBar} ${colorize(`${heat}/${heatMax}`, heatToken)}`;

  const creditsText = colorize(`¤ ${formatCredits(credits)}`, 'corpo_gold');

  return [
    'HP',
    hpText,
    '│',
    'HEAT',
    heatSegment,
    '│',
    creditsText,
    '│',
    colorize(`T:${turn}`, 'dim'),
    '│',
    colorize(floorLabel, 'neon_cyan'),
  ].join(' ');
}

function buildHudLine2(world: WorldState, flash: HudFlashState): string {
  const player = getPlayer(world);
  const augSlots = getComponent(player, 'augment_slots');
  const augStrip = formatAugmentStrip(augSlots?.slots ?? {});
  const corruption = getComponent(player, 'cyber_corruption');
  const corruptLevel = corruption?.level ?? 0;
  const corruptMax = corruption?.max ?? 1;
  const corruptBar = formatBar(corruptLevel, corruptMax, 8, 'sickly_green');
  const corruptText = `${corruptBar} ${colorize(`${corruptLevel}/${corruptMax}`, 'sickly_green')}`;

  const patron = getActivePatron(world.factionStandings);
  const patronText = formatPatronLine(patron, flash.wrathFlash);

  return [
    colorize('AUG', 'dim'),
    augStrip,
    colorize('CORRUPT', 'dim'),
    corruptText,
    '│',
    patronText,
  ].join(' ');
}

/** Single active patron (ARCHITECTURE A3 / Q1). */
export function getActivePatron(state: FactionStandingState): FactionStandingEntry | undefined {
  const first = state.entries.values().next();
  return first.done ? undefined : first.value;
}

export function formatPatronLine(entry: FactionStandingEntry | undefined, wrathFlash = false): string {
  if (!entry) {
    return colorize('PATRON: ---', 'dim');
  }

  const abbrev = FACTION_ABBREV[entry.factionId as string] ?? entry.factionId.slice(0, 3).toUpperCase();
  const sign = entry.standing >= 0 ? '+' : '';
  const wrathSuffix =
    entry.wrath === 'active' ? '!!' : entry.wrath === 'simmering' ? '⚠' : '';

  let token: ColorToken = 'default';
  if (entry.wrath === 'active') token = 'blood';
  else if (entry.wrath === 'simmering') token = 'warning';

  const label = `PATRON: ${abbrev} ${sign}${entry.standing}${wrathSuffix}`;
  if (wrathFlash && entry.wrath !== 'none') {
    return colorizeReverse(label, token);
  }
  return colorize(label, token);
}

export function formatAugmentStrip(
  slots: Partial<Record<string, import('../items/augment.js').InstalledAugment>>,
): string {
  const parts: string[] = [];
  for (const kind of AUGMENT_SLOT_ORDER) {
    const letter = AUGMENT_SLOT_LETTERS[kind] ?? kind[0]?.toUpperCase() ?? '?';
    const occupied = isSlotKindOccupied(slots, kind);
    const fill = occupied ? '◆' : '░';
    const token: ColorToken = occupied ? 'neon_magenta' : 'dim';
    parts.push(colorize(`[${letter}]${fill}`, token));
  }
  return parts.join(' ');
}

function isSlotKindOccupied(
  slots: Partial<Record<string, unknown>>,
  kind: AugmentSlotKind,
): boolean {
  if (slots[kind] !== undefined) return true;
  const prefix = `${kind}_`;
  return Object.keys(slots).some((key) => key.startsWith(prefix));
}

export function formatBar(current: number, max: number, width: number, fillToken: ColorToken): string {
  const ratio = max <= 0 ? 0 : Math.max(0, Math.min(1, current / max));
  const filled = Math.round(ratio * width);
  const empty = width - filled;
  const fillChar = '▓';
  const emptyChar = '░';
  return colorize(fillChar.repeat(filled), fillToken) + colorize(emptyChar.repeat(empty), 'dim');
}

export function formatCredits(amount: number): string {
  return amount.toLocaleString('en-US');
}

function heatColor(heat: number, max: number): ColorToken {
  if (heat >= 800 || heat >= max * 0.8) return 'blood';
  if (heat >= 500 || heat >= max * 0.5) return 'warning';
  return 'default';
}

function abbrevBranch(branchId: string): string {
  const parts = branchId.split('_');
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('');
}

export function factionAbbrev(factionId: FactionId): string {
  return FACTION_ABBREV[factionId as string] ?? (factionId as string).slice(0, 3).toUpperCase();
}
