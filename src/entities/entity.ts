import type { ComponentKind, Component } from './components.js';

/** Sparse component bag. See ARCHITECTURE.md §3. */
export type Entity = {
  id: import('../core/types.js').EntityId;
  components: Partial<Record<ComponentKind, Component>>;
};

export function hasComponent<K extends ComponentKind>(
  entity: Entity,
  kind: K,
): entity is Entity & { components: Record<K, Extract<Component, { kind: K }>> } {
  return entity.components[kind] !== undefined;
}

export function getComponent<K extends ComponentKind>(
  entity: Entity,
  kind: K,
): Extract<Component, { kind: K }> | undefined {
  return entity.components[kind] as Extract<Component, { kind: K }> | undefined;
}

export function requireComponent<K extends ComponentKind>(
  entity: Entity,
  kind: K,
): Extract<Component, { kind: K }> {
  const c = getComponent(entity, kind);
  if (!c) {
    throw new Error(`Entity ${entity.id} missing required component: ${kind}`);
  }
  return c;
}

export function setComponent(entity: Entity, component: Component): void {
  entity.components[component.kind] = component;
}

export function removeComponent(entity: Entity, kind: ComponentKind): void {
  delete entity.components[kind];
}

export function createEntity(id: import('../core/types.js').EntityId): Entity {
  return { id, components: {} };
}
