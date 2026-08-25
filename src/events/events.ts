import type {
  ActionKind,
  ActionTarget,
  EntityId,
  FactionId,
  FloorId,
  ItemInstanceId,
  AugmentDefId,
} from '../core/types.js';
import type { AugmentSlotKey } from '../entities/components.js';

/** Facts emitted after resolution — UI subscribes to these. */
export type GameEvent =
  | TurnCompleteEvent
  | EntityMovedEvent
  | EntityDamagedEvent
  | EntityDiedEvent
  | ItemPickedUpEvent
  | ItemIdentifiedEvent
  | AugmentInstalledEvent
  | AugmentRemovedEvent
  | CorruptionChangedEvent
  | StandingChangedEvent
  | WrathTriggeredEvent
  | HeatThresholdCrossedEvent
  | MessageLogEvent
  | ActionRejectedEvent;

export type TurnCompleteEvent = {
  type: 'TurnComplete';
  playerTurnIndex: number;
  worldAut: number;
  floorHeat: number;
};

export type EntityMovedEvent = {
  type: 'EntityMoved';
  entityId: EntityId;
  from: { floorId: FloorId; x: number; y: number };
  to: { floorId: FloorId; x: number; y: number };
};

export type EntityDamagedEvent = {
  type: 'EntityDamaged';
  entityId: EntityId;
  amount: number;
  sourceId?: EntityId;
  damageType?: string;
};

export type EntityDiedEvent = {
  type: 'EntityDied';
  entityId: EntityId;
  killerId?: EntityId;
};

export type ItemPickedUpEvent = {
  type: 'ItemPickedUp';
  actorId: EntityId;
  itemInstanceId: ItemInstanceId;
};

export type ItemIdentifiedEvent = {
  type: 'ItemIdentified';
  itemInstanceId: ItemInstanceId;
  partial: boolean;
};

export type AugmentInstalledEvent = {
  type: 'AugmentInstalled';
  actorId: EntityId;
  slotKey: AugmentSlotKey;
  augmentDefId: AugmentDefId;
};

export type AugmentRemovedEvent = {
  type: 'AugmentRemoved';
  actorId: EntityId;
  slotKey: AugmentSlotKey;
  augmentDefId: AugmentDefId;
};

export type CorruptionChangedEvent = {
  type: 'CorruptionChanged';
  actorId: EntityId;
  previousLevel: number;
  newLevel: number;
  /** Active threshold id from corruption.json, e.g. glitch */
  thresholdId?: string;
};

export type StandingChangedEvent = {
  type: 'StandingChanged';
  factionId: FactionId;
  newStanding: number;
  delta: number;
};

export type WrathTriggeredEvent = {
  type: 'WrathTriggered';
  factionId: FactionId;
  wrath: 'simmering' | 'active';
};

export type HeatThresholdCrossedEvent = {
  type: 'HeatThresholdCrossed';
  floorId: FloorId;
  thresholdId: string;
  newHeat: number;
};

export type MessageLogEvent = {
  type: 'MessageLog';
  message: string;
  severity: 'info' | 'warning' | 'danger' | 'flavor';
};

export type ActionRejectedEvent = {
  type: 'ActionRejected';
  reason: string;
  intent: ActionIntent;
};

/** Command submitted by UI / AI before resolution. */
export type ActionIntent = {
  actorId: EntityId;
  kind: ActionKind;
  target?: ActionTarget;
  payload?: Record<string, unknown>;
};

export type ActionDescriptor = {
  kind: ActionKind;
  /** Time cost in aut (DCSS parallel). */
  autCost: number;
  /** Heat generated on current floor (0 if none). */
  heatGenerated: number;
  /** Noise tag for faction/AI awareness hooks */
  noiseLevel: 'silent' | 'quiet' | 'loud' | 'deafening';
};

export type EventBus = {
  emit(event: GameEvent): void;
  subscribe(handler: (event: GameEvent) => void): () => void;
};

/** Minimal in-process bus for stub phase. */
export function createEventBus(): EventBus {
  const handlers = new Set<(event: GameEvent) => void>();
  return {
    emit(event) {
      for (const h of handlers) h(event);
    },
    subscribe(handler) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
}
