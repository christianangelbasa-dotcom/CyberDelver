import type { ColorToken } from '../core/types.js';

/** Maps architect ColorToken names to ANSI SGR foreground sequences. */
export const COLOR_SGR: Readonly<Record<ColorToken, string>> = {
  default: '\x1b[37m',
  neon_cyan: '\x1b[96m',
  neon_magenta: '\x1b[95m',
  chrome: '\x1b[97m',
  blood: '\x1b[91m',
  static: '\x1b[90m',
  warning: '\x1b[93m',
  corpo_gold: '\x1b[33m',
  sickly_green: '\x1b[2;92m',
  dim: '\x1b[2;37m',
  netrunner_blue: '\x1b[94m',
};

export const ANSI_RESET = '\x1b[0m';
export const ANSI_REVERSE = '\x1b[7m';
export const ANSI_BOLD = '\x1b[1m';

export function sgrFor(token: ColorToken): string {
  return COLOR_SGR[token];
}

/** Wrap text in foreground color; resets after the segment. */
export function colorize(text: string, token: ColorToken): string {
  return `${sgrFor(token)}${text}${ANSI_RESET}`;
}

/** Optional reverse-video segment (Heat critical, wrath flash). */
export function colorizeReverse(text: string, token: ColorToken): string {
  return `${ANSI_REVERSE}${sgrFor(token)}${text}${ANSI_RESET}`;
}

export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, '');
}

export function visibleLength(text: string): number {
  return stripAnsi(text).length;
}
