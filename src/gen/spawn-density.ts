export type HeatBand = {
  id: string;
  minHeat: number;
  maxHeat: number;
  densityMul: [number, number];
  table: string;
  effectId: string | null;
};

export type HeatSpawnFile = {
  heatMax: number;
  preferUnexplored: boolean;
  minEmptyTilesBetweenSpawns: number;
  bands: HeatBand[];
  thresholdEffects: Record<
    string,
    { monsterId: string; count: [number, number]; extra?: { monsterId: string; count: [number, number] } }
  >;
  depthTables: Record<string, DepthTable[]>;
};

export type DepthTable = {
  minDepth: number;
  maxDepth: number;
  entries: { monsterId: string; weight: number }[];
};

export type SpawnBudget = {
  /** Monsters placed at generateFloor (heat = 0). */
  baseCount: number;
  /** Expected total after lingering to this heat. */
  heatAdjustedCount: number;
  extraFromHeat: number;
  bandId: string;
  tableId: string;
  densityMul: number;
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function bandForHeat(file: HeatSpawnFile, heat: number): HeatBand {
  const h = Math.max(0, Math.min(file.heatMax, heat));
  for (const band of file.bands) {
    if (h >= band.minHeat && h <= band.maxHeat) return band;
  }
  return file.bands[file.bands.length - 1]!;
}

export function densityMultiplier(file: HeatSpawnFile, heat: number): number {
  const band = bandForHeat(file, heat);
  const span = Math.max(1, band.maxHeat - band.minHeat);
  const t = (Math.max(band.minHeat, Math.min(band.maxHeat, heat)) - band.minHeat) / span;
  return lerp(band.densityMul[0], band.densityMul[1], t);
}

/**
 * Heat × depth spawn budget.
 * base = branch.baseCount + (depth - 1) * branch.perDepth
 * heatAdjusted = round(base * densityMul * heatResponse)
 *
 * Called at generation (heat 0) and by IHeatSpawnHandler after pipeline step 5.
 */
export function spawnBudget(args: {
  heatFile: HeatSpawnFile;
  heat: number;
  depth: number;
  baseCount: number;
  perDepth: number;
  heatResponse: number;
}): SpawnBudget {
  const baseCount = args.baseCount + Math.max(0, args.depth - 1) * args.perDepth;
  const mul = densityMultiplier(args.heatFile, args.heat);
  const heatAdjustedCount = Math.max(baseCount, Math.round(baseCount * mul * args.heatResponse));
  const band = bandForHeat(args.heatFile, args.heat);
  return {
    baseCount,
    heatAdjustedCount,
    extraFromHeat: Math.max(0, heatAdjustedCount - baseCount),
    bandId: band.id,
    tableId: band.table,
    densityMul: mul,
  };
}

export function depthTableEntries(
  file: HeatSpawnFile,
  tableId: string,
  depth: number,
): { monsterId: string; weight: number }[] {
  const tables = file.depthTables[tableId] ?? [];
  const hit = tables.find((t) => depth >= t.minDepth && depth <= t.maxDepth);
  return hit?.entries ?? [];
}

export function extraCountForEffect(
  file: HeatSpawnFile,
  effectId: string,
  rollInt: (min: number, max: number) => number,
): { monsterId: string; count: number }[] {
  const spec = file.thresholdEffects[effectId];
  if (!spec) return [];
  const out: { monsterId: string; count: number }[] = [
    { monsterId: spec.monsterId, count: rollInt(spec.count[0], spec.count[1]) },
  ];
  if (spec.extra) {
    out.push({ monsterId: spec.extra.monsterId, count: rollInt(spec.extra.count[0], spec.extra.count[1]) });
  }
  return out;
}
