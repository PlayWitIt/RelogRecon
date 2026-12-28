export interface SlotEntry {
  index: number; // 0..8 hotbar, 9..35 main, 36 boots, 37 legs, 38 chest, 39 head, 40 offhand
  itemId: string;
  displayName: string;
  count: number;
  damage: number;
  maxDamage: number;
  durabilityPercent: number;
  enchanted: boolean;
  /** Present in snapshots from mod 1.1 and later. */
  enchantments?: string[];
  bindingCurse?: boolean;
  potionId?: string;
  contents?: string[];
}

export interface EffectEntry {
  id: string;
  name: string;
  amplifier: number;
  durationTicks: number;
  durationSeconds: number;
  beneficial: boolean;
}

export interface ArmorEntry {
  slot: 'HEAD' | 'CHEST' | 'LEGS' | 'FEET';
  itemId: string;
  displayName: string;
  durabilityPercent: number;
}

export interface EntityEntry {
  uuid: string;
  type: 'player' | 'hostile' | 'passive';
  name: string;
  entityId: string;
  x: number;
  y: number;
  z: number;
  distance: number;
  direction: string;
  relativeBearing: string;
  health: number;
  maxHealth: number;
  absorption: number;
  mainHandItem: string;
  offHandItem: string;
  armor: ArmorEntry[];
}

export interface LogoffSnapshot {
  schemaVersion: number;
  timestampEpochMs: number;
  /** Identifies the server or world. Missing in snapshots from before mod 1.1. */
  profileKey?: string;
  serverAddress: string;
  dimension: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  health: number;
  maxHealth: number;
  absorption: number;
  foodLevel: number;
  saturation: number;
  airBubbles: number;
  xpLevel: number;
  fallDistanceBlocks: number;
  onFireSeconds: number;
  inLava: boolean;
  isGliding: boolean;
  slots: SlotEntry[];
  effects: EffectEntry[];
  nearbyEntities: EntityEntry[];
}

export interface SwapStep {
  fromInventoryIndex: number;
  toInventoryIndex: number;
  expectedFromItemId: string;
  expectedToItemId: string;
}

export type SpeedMode = 'INSTANT_BURST' | 'BALANCED' | 'SAFE_STEALTH';

export interface ReorderPlan {
  schemaVersion: number;
  armed: boolean;
  profileKey?: string;
  serverAddress?: string;
  snapshotEpochMs?: number;
  createdAtEpochMs: number;
  sourceLabel: string;
  tickDelay: number; // 0 = Instant Burst, 1 = Balanced, 2 = Safe Stealth
  joinWarmupTicks: number;
  abortIfHpBelow: number; // 0 disables
  verifyItemIds: boolean;
  swaps: SwapStep[];
}

export interface PresetSlotRule {
  targetSlot: number;
  preferredItemIds: string[];
  label: string;
}

export interface TacticalPreset {
  id: string;
  name: string;
  tagline: string;
  situation: string;
  rules: PresetSlotRule[];
}

export interface RelogTip {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  actionLabel?: string;
  presetId?: string;
}

export interface SimulatedTickEvent {
  tick: number;
  phase: 'warmup' | 'abort_check' | 'swap' | 'complete';
  stepIndex?: number;
  fromInv?: number;
  toInv?: number;
  fromContainer?: number;
  toContainer?: number;
  actionType?: 'SWAP' | 'PICKUP_3';
  packets: number;
  description: string;
  aborted?: boolean;
}

export interface ScenarioMetadata {
  id: string;
  name: string;
  summary: string;
  snapshot: LogoffSnapshot;
}
