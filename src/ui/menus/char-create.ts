import type { ChassisId, OriginId } from '../../core/types.js';
import { colorize } from '../palette.js';

export type ChassisOption = {
  id: ChassisId;
  name: string;
  blurb: string;
  previewHp: number;
  slotSummary: string;
};

export type OriginOption = {
  id: OriginId;
  name: string;
  blurb: string;
  skillSummary: string;
};

export type CharCreateState = {
  chassisIndex: number;
  originIndex: number;
  phase: 'chassis' | 'origin' | 'confirm';
};

export type CharCreateSelection = {
  chassisId: ChassisId;
  originId: OriginId;
};

export function renderCharCreateMenu(
  chassis: ChassisOption[],
  origins: OriginOption[],
  state: CharCreateState,
): string {
  const lines: string[] = [];
  lines.push('┌─ CHASSIS ──────────────────────────────────────────────────┐');
  chassis.forEach((c, i) => {
    const marker = i === state.chassisIndex ? '>' : ' ';
    const row = `${marker} [${i + 1}] ${c.name.padEnd(14)} ${c.blurb}`;
    lines.push(`│ ${i === state.chassisIndex ? colorize(row, 'neon_cyan') : row}`.slice(0, 62) + '│');
  });

  lines.push('├─ ORIGIN ───────────────────────────────────────────────────┤');
  origins.forEach((o, i) => {
    const marker = i === state.originIndex ? '>' : ' ';
    const row = `${marker} [${i + 1}] ${o.name.padEnd(16)} ${o.blurb}`;
    lines.push(`│ ${i === state.originIndex ? colorize(row, 'neon_cyan') : row}`.slice(0, 62) + '│');
  });

  const selChassis = chassis[state.chassisIndex];
  const selOrigin = origins[state.originIndex];
  const preview = selChassis && selOrigin
    ? `Preview: HP ${selChassis.previewHp}  Slots ${selChassis.slotSummary}  Skills: ${selOrigin.skillSummary}`
    : 'Preview: ---';

  lines.push('├────────────────────────────────────────────────────────────┤');
  lines.push(`│ ${preview.slice(0, 58)}`.padEnd(62) + '│');
  lines.push('│ [Enter] confirm   [Esc] back                               │');
  lines.push('└────────────────────────────────────────────────────────────┘');
  return lines.join('\n');
}

/** Stub — returns selection when confirmed; mutates state only (UI-local). */
export function charCreateKey(
  key: string,
  chassis: ChassisOption[],
  origins: OriginOption[],
  state: CharCreateState,
): CharCreateSelection | null {
  if (key === 'ArrowUp') {
    state.chassisIndex = Math.max(0, state.chassisIndex - 1);
    return null;
  }
  if (key === 'ArrowDown') {
    state.chassisIndex = Math.min(chassis.length - 1, state.chassisIndex + 1);
    return null;
  }
  if (key === 'ArrowLeft') {
    state.originIndex = Math.max(0, state.originIndex - 1);
    return null;
  }
  if (key === 'ArrowRight') {
    state.originIndex = Math.min(origins.length - 1, state.originIndex + 1);
    return null;
  }

  const cDigit = Number.parseInt(key, 10);
  if (cDigit >= 1 && cDigit <= chassis.length) {
    state.chassisIndex = cDigit - 1;
    return null;
  }

  if (key === 'Enter') {
    const c = chassis[state.chassisIndex];
    const o = origins[state.originIndex];
    if (!c || !o) return null;
    return { chassisId: c.id, originId: o.id };
  }

  return null;
}
