export class ContentValidationError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(`${path}: ${message}`);
    this.name = 'ContentValidationError';
  }
}

export function assertSchemaVersion(
  data: { schemaVersion?: unknown },
  expected: number,
  path: string,
): void {
  if (data.schemaVersion !== expected) {
    throw new ContentValidationError(`expected schemaVersion ${expected}, got ${String(data.schemaVersion)}`, path);
  }
}

export function indexById<T extends { id: string }>(
  entries: readonly T[],
  path: string,
): Map<string, T> {
  const map = new Map<string, T>();
  for (const entry of entries) {
    if (!entry.id) {
      throw new ContentValidationError('entry missing id', path);
    }
    if (map.has(entry.id)) {
      throw new ContentValidationError(`duplicate id "${entry.id}"`, path);
    }
    map.set(entry.id, entry);
  }
  return map;
}

export function assertRefsExist(
  ids: readonly string[],
  catalog: ReadonlyMap<string, unknown>,
  label: string,
  path: string,
): void {
  for (const id of ids) {
    if (!catalog.has(id)) {
      throw new ContentValidationError(`${label} references unknown id "${id}"`, path);
    }
  }
}
