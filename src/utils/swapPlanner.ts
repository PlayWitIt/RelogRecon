import type {
  LogoffSnapshot,
  PresetSlotRule,
  RelogTip,
  ReorderPlan,
  SimulatedTickEvent,
  SlotEntry,
  SpeedMode,
  SwapStep,
  TacticalPreset,
} from '../types/slotguard';

export const TOTAL_SLOTS = 41;

export const SPEED_MODE_CONFIG: Record<
  SpeedMode,
  { tickDelay: number; label: string; shortLabel: string; description: string }
> = {
  INSTANT_BURST: {
    tickDelay: 0,
    label: 'Instant Burst (0t)',
    shortLabel: '0t Burst',
    description: 'Dispatches every swap in a single client tick after warmup. Some servers ban this.',
  },
  BALANCED: {
    tickDelay: 1,
    label: 'Balanced (1t)',
    shortLabel: '1t Balanced',
    description: 'Executes 1 swap per client tick (20 swaps/sec).',
  },
  SAFE_STEALTH: {
    tickDelay: 2,
    label: 'Safe Stealth (2t)',
    shortLabel: '2t Stealth',
    description: 'Spaces swaps every 2 ticks (10 swaps/sec) for strict anti-cheat servers.',
  },
};

export function speedModeFromTickDelay(tickDelay: number): SpeedMode {
  if (tickDelay <= 0) return 'INSTANT_BURST';
  if (tickDelay === 1) return 'BALANCED';
  return 'SAFE_STEALTH';
}

/**
 * Exact PlayerInventory index (0..40) -> PlayerScreenHandler container slot mapping.
 * Hotbar 0..8 -> 36..44, Main 9..35 -> 9..35, Boots 36 -> 8, Legs 37 -> 7,
 * Chest 38 -> 6, Helmet 39 -> 5, Offhand 40 -> 45.
 */
export function toContainerSlot(inventoryIndex: number): number {
  if (inventoryIndex >= 0 && inventoryIndex <= 8) return 36 + inventoryIndex;
  if (inventoryIndex >= 9 && inventoryIndex <= 35) return inventoryIndex;
  switch (inventoryIndex) {
    case 36:
      return 8;
    case 37:
      return 7;
    case 38:
      return 6;
    case 39:
      return 5;
    case 40:
      return 45;
    default:
      return -1;
  }
}

export function formatSlotName(index: number): string {
  if (index >= 0 && index <= 8) return `Hotbar ${index + 1}`;
  if (index >= 9 && index <= 35) return `Inv ${index}`;
  switch (index) {
    case 36:
      return 'Boots';
    case 37:
      return 'Leggings';
    case 38:
      return 'Chestplate';
    case 39:
      return 'Helmet';
    case 40:
      return 'Offhand';
    default:
      return `Slot ${index}`;
  }
}

export function emptySlot(index: number): SlotEntry {
  return {
    index,
    itemId: 'minecraft:air',
    displayName: '',
    count: 0,
    damage: 0,
    maxDamage: 0,
    durabilityPercent: 100,
    enchanted: false,
  };
}

export function isSlotEmpty(slot: SlotEntry | undefined): boolean {
  return !slot || slot.count <= 0 || !slot.itemId || slot.itemId === 'minecraft:air';
}

export function normalizeSlots(raw: SlotEntry[] | undefined): SlotEntry[] {
  const byIndex = new Map<number, SlotEntry>();
  if (raw) {
    for (const item of raw) {
      if (item && item.index >= 0 && item.index < TOTAL_SLOTS) {
        byIndex.set(item.index, {
          ...item,
          durabilityPercent:
            item.maxDamage > 0
              ? Math.max(0, Math.round((1 - item.damage / item.maxDamage) * 100))
              : item.durabilityPercent ?? 100,
        });
      }
    }
  }
  const result: SlotEntry[] = [];
  for (let i = 0; i < TOTAL_SLOTS; i++) {
    const existing = byIndex.get(i);
    if (!existing || isSlotEmpty(existing)) {
      result.push(emptySlot(i));
    } else {
      result.push({ ...existing, index: i });
    }
  }
  return result;
}

export function swapSlotEntries(slots: SlotEntry[], indexA: number, indexB: number): SlotEntry[] {
  const next = normalizeSlots(slots);
  if (indexA === indexB || indexA < 0 || indexB < 0 || indexA >= TOTAL_SLOTS || indexB >= TOTAL_SLOTS) {
    return next;
  }
  const a = next[indexA];
  const b = next[indexB];
  next[indexA] = { ...b, index: indexA };
  next[indexB] = { ...a, index: indexB };
  return next;
}

/** Item ID plus potion type, so different potions are never treated as interchangeable. */
export function itemKey(slot: SlotEntry): string {
  if (isSlotEmpty(slot)) return 'minecraft:air';
  return slot.potionId ? `${slot.itemId}#${slot.potionId}` : slot.itemId;
}

function sameStack(a: SlotEntry, b: SlotEntry): boolean {
  return (
    itemKey(a) === itemKey(b) &&
    a.count === b.count &&
    a.damage === b.damage &&
    a.enchanted === b.enchanted &&
    (a.enchantments ?? []).join() === (b.enchantments ?? []).join()
  );
}

function potionType(id: string): string {
  return id.replace(/^.*:/, '').replace(/^(long|strong)_/, '');
}

/** Matches an item ID, or "minecraft:potion#fire_resistance" for a specific potion type. */
export function matchesItem(pattern: string, slot: SlotEntry): boolean {
  if (isSlotEmpty(slot)) return false;
  const [id, potion] = pattern.split('#');
  if (slot.itemId !== id) return false;
  if (!potion) return true;
  if (slot.potionId) return potionType(slot.potionId) === potionType(potion);
  // Older snapshots only have the display name to go on
  return slot.displayName.toLowerCase().includes(potionType(potion).replaceAll('_', ' '));
}

/**
 * Swaps that turn the baseline into the target (matches SwapPlanner.java). Identical stacks and
 * empty slots are interchangeable, so pairs that settle two slots at once go first; after that
 * every swap settles at least one. Empty slots are never moved for their own sake.
 */
export function computeSwapPlan(baselineRaw: SlotEntry[], targetRaw: SlotEntry[]): SwapStep[] {
  const working = normalizeSlots(baselineRaw);
  const desired = normalizeSlots(targetRaw);
  const steps: SwapStep[] = [];
  const settled = (i: number) => sameStack(working[i], desired[i]);
  const swap = (a: number, b: number) => {
    steps.push({
      fromInventoryIndex: a,
      toInventoryIndex: b,
      expectedFromItemId: itemKey(working[a]),
      expectedToItemId: itemKey(working[b]),
    });
    [working[a], working[b]] = [working[b], working[a]];
  };

  for (let i = 0; i < TOTAL_SLOTS; i++) {
    if (settled(i)) continue;
    const j = working.findIndex(
      (slot, k) => k > i && sameStack(slot, desired[i]) && sameStack(working[i], desired[k])
    );
    if (j !== -1) swap(i, j);
  }
  for (let i = 0; i < TOTAL_SLOTS; i++) {
    if (isSlotEmpty(desired[i]) || settled(i)) continue;
    const sources = working
      .map((_, k) => k)
      .filter((k) => k !== i && !settled(k) && sameStack(working[k], desired[i]));
    const source = sources.find((k) => sameStack(working[i], desired[k])) ?? sources[0];
    if (source !== undefined) swap(i, source);
  }

  return steps;
}

export function applySwapPlan(baselineRaw: SlotEntry[], swaps: SwapStep[]): SlotEntry[] {
  let state = normalizeSlots(baselineRaw);
  for (const step of swaps) {
    state = swapSlotEntries(state, step.fromInventoryIndex, step.toInventoryIndex);
  }
  return state;
}

export function usesHotbarShortcut(step: SwapStep): boolean {
  const fromC = toContainerSlot(step.fromInventoryIndex);
  const toC = toContainerSlot(step.toInventoryIndex);
  return fromC >= 36 || toC >= 36; // hotbar number keys, or the offhand key
}

export function countClickPackets(swaps: SwapStep[]): number {
  return swaps.reduce((sum, step) => sum + (usesHotbarShortcut(step) ? 1 : 3), 0);
}

export function simulateExecutionTimeline(
  plan: ReorderPlan,
  currentHpAtJoin: number
): SimulatedTickEvent[] {
  const events: SimulatedTickEvent[] = [];
  const warmup = Math.max(0, plan.joinWarmupTicks);

  for (let t = 0; t < warmup; t++) {
    events.push({
      tick: t + 1,
      phase: 'warmup',
      packets: 0,
      description: `Wait for server inventory sync (${t + 1}/${warmup} warmup ticks)`,
    });
  }

  const execStartTick = warmup + 1;

  if (plan.abortIfHpBelow > 0 && currentHpAtJoin <= plan.abortIfHpBelow) {
    events.push({
      tick: execStartTick,
      phase: 'abort_check',
      packets: 0,
      aborted: true,
      description: `Aborted ${plan.swaps.length} queued swap(s) — player HP (${currentHpAtJoin.toFixed(1)}) <= guard (${plan.abortIfHpBelow.toFixed(1)})`,
    });
    return events;
  }

  if (plan.swaps.length === 0) {
    events.push({
      tick: execStartTick,
      phase: 'complete',
      packets: 0,
      description: 'No swaps queued. Ready to join with current layout.',
    });
    return events;
  }

  let currentTick = execStartTick;
  plan.swaps.forEach((step, idx) => {
    const isHotbar = usesHotbarShortcut(step);
    const fromC = toContainerSlot(step.fromInventoryIndex);
    const toC = toContainerSlot(step.toInventoryIndex);
    const actionType = isHotbar ? 'SWAP' : 'PICKUP_3';
    const packets = isHotbar ? 1 : 3;

    events.push({
      tick: currentTick,
      phase: 'swap',
      stepIndex: idx + 1,
      fromInv: step.fromInventoryIndex,
      toInv: step.toInventoryIndex,
      fromContainer: fromC,
      toContainer: toC,
      actionType,
      packets,
      description: isHotbar
        ? `SWAP ${formatSlotName(step.fromInventoryIndex)} (c${fromC}) ↔ ${formatSlotName(step.toInventoryIndex)} (c${toC})`
        : `3-Click PICKUP ${formatSlotName(step.fromInventoryIndex)} (c${fromC}) → c${toC} → c${fromC}`,
    });

    if (plan.tickDelay > 0 && idx < plan.swaps.length - 1) {
      currentTick += plan.tickDelay;
    }
  });

  events.push({
    tick: currentTick,
    phase: 'complete',
    packets: 0,
    description: `Plan complete (${plan.swaps.length} swaps, ${countClickPackets(plan.swaps)} click packets in ${currentTick - warmup} execution tick${currentTick - warmup === 1 ? '' : 's'}).`,
  });

  return events;
}

/** Applies preset rules in order (matches SwapPlanner.applyRules in the mod). */
export function applyPresetRules(baselineRaw: SlotEntry[], rules: PresetSlotRule[]): SlotEntry[] {
  let working = normalizeSlots(baselineRaw);
  const locked = new Set<number>();
  const isArmor = (i: number) => i >= 36 && i <= 39;

  for (const { targetSlot: target, preferredItemIds } of rules) {
    if (target < 0 || target >= TOTAL_SLOTS || locked.has(target)) continue;
    if (isArmor(target) && working[target].bindingCurse) continue;

    let found = -1;
    for (const id of preferredItemIds) {
      found = matchesItem(id, working[target])
        ? target
        : // Never take worn armor
          working.findIndex((slot, i) => i !== target && !locked.has(i) && !isArmor(i) && matchesItem(id, slot));
      if (found !== -1) break;
    }
    if (found === -1) continue;
    if (found !== target) working = swapSlotEntries(working, target, found);
    locked.add(target);
  }

  return working;
}

export function buildEscapeSort(baselineRaw: SlotEntry[]): SlotEntry[] {
  return applyPresetRules(baselineRaw, [
    { targetSlot: 40, preferredItemIds: ['minecraft:totem_of_undying'], label: 'Offhand Totem' },
    { targetSlot: 0, preferredItemIds: ['minecraft:ender_pearl'], label: 'Ender Pearl' },
    {
      targetSlot: 1,
      preferredItemIds: ['minecraft:enchanted_golden_apple', 'minecraft:golden_apple'],
      label: 'Golden Apple',
    },
    {
      targetSlot: 2,
      preferredItemIds: ['minecraft:potion#fire_resistance', 'minecraft:splash_potion#fire_resistance', 'minecraft:water_bucket'],
      label: 'Fire Res / Water',
    },
    {
      targetSlot: 3,
      preferredItemIds: ['minecraft:netherite_sword', 'minecraft:diamond_sword', 'minecraft:mace'],
      label: 'Primary Weapon',
    },
    {
      targetSlot: 4,
      preferredItemIds: ['minecraft:obsidian', 'minecraft:crying_obsidian', 'minecraft:cobblestone'],
      label: 'Block Cover',
    },
    {
      targetSlot: 5,
      preferredItemIds: ['minecraft:firework_rocket', 'minecraft:wind_charge', 'minecraft:chorus_fruit'],
      label: 'Mobility Item',
    },
    {
      targetSlot: 8,
      preferredItemIds: ['minecraft:totem_of_undying', 'minecraft:golden_carrot', 'minecraft:cooked_beef'],
      label: 'Backup Totem / Food',
    },
  ]);
}

export function compassDirection(dx: number, dz: number): string {
  const angle = (Math.atan2(dz, dx) * 180) / Math.PI;
  const norm = (angle + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) return 'E';
  if (norm < 67.5) return 'SE';
  if (norm < 112.5) return 'S';
  if (norm < 157.5) return 'SW';
  if (norm < 202.5) return 'W';
  if (norm < 247.5) return 'NW';
  if (norm < 292.5) return 'N';
  return 'NE';
}

export function relativeBearing(dx: number, dz: number, playerYaw: number): string {
  const targetYaw = (Math.atan2(-dx, dz) * 180) / Math.PI;
  const diff = ((((targetYaw - playerYaw) % 360) + 540) % 360) - 180;
  if (Math.abs(diff) <= 45) return 'Ahead';
  if (diff > 45 && diff <= 135) return 'Right';
  if (diff < -45 && diff >= -135) return 'Left';
  return 'Behind';
}

export function buildRelogTips(snapshot: LogoffSnapshot, presets: TacticalPreset[]): RelogTip[] {
  const tips: RelogTip[] = [];
  const offhand = snapshot.slots.find((s) => s.index === 40);
  const chest = snapshot.slots.find((s) => s.index === 38);
  const hasTotem = snapshot.slots.some((s) => s.itemId === 'minecraft:totem_of_undying');
  const hasFireRes = snapshot.effects.some((e) => e.id === 'minecraft:fire_resistance');
  const hasSlowFalling = snapshot.effects.some((e) => e.id === 'minecraft:slow_falling');
  const nearbyPlayers = snapshot.nearbyEntities.filter((e) => e.type === 'player');
  const closestPlayer = nearbyPlayers.sort((a, b) => a.distance - b.distance)[0];

  if (snapshot.inLava || snapshot.onFireSeconds > 0) {
    if (!hasFireRes) {
      tips.push({
        severity: 'critical',
        title: snapshot.inLava ? 'Logged off submerged in lava without Fire Resistance' : 'Burning on log-off without Fire Resistance',
        detail: `Queue Fire Resistance potion or Water Bucket onto Hotbar 1–3 before joining${snapshot.onFireSeconds > 0 ? ` (${snapshot.onFireSeconds.toFixed(1)}s burn remaining)` : ''}.`,
        actionLabel: 'Load Nether Survival',
        presetId: presets.find((p) => p.id === 'nether-lava')?.id,
      });
    } else {
      tips.push({
        severity: 'warning',
        title: 'In lava, protected by Fire Resistance',
        detail: 'Check remaining duration on Fire Resistance before rejoining so you do not expire mid-swim.',
      });
    }
  }

  if (snapshot.fallDistanceBlocks > 6 && !hasSlowFalling) {
    tips.push({
      severity: 'critical',
      title: `Mid-air fall detected (${snapshot.fallDistanceBlocks.toFixed(1)} blocks)`,
      detail:
        chest?.itemId === 'minecraft:elytra'
          ? 'Elytra equipped — keep Firework Rockets in hotbar to flare immediately on join.'
          : 'Swap Water Bucket, Wind Charge, or Elytra onto hotbar before reconnecting.',
      actionLabel: 'Load Sky Elytra',
      presetId: presets.find((p) => p.id === 'sky-elytra')?.id,
    });
  }

  if (snapshot.health <= 8) {
    tips.push({
      severity: 'critical',
      title: `Critical HP at log-off (${snapshot.health.toFixed(1)} / ${snapshot.maxHealth.toFixed(0)})`,
      detail: 'Move Enchanted Golden Apple onto Hotbar 2 and Totem of Undying to offhand. Consider setting Abort HP guard.',
      actionLabel: 'Load Pearl & Totem',
      presetId: presets.find((p) => p.id === 'pearl-totem')?.id,
    });
  }

  if (hasTotem && offhand?.itemId !== 'minecraft:totem_of_undying') {
    tips.push({
      severity: 'warning',
      title: 'Totem of Undying is not in your offhand',
      detail: 'You carry a totem in inventory or hotbar. Use Escape Sort or click-swap it into Slot 40 before joining.',
    });
  }

  if (closestPlayer) {
    tips.push({
      severity: closestPlayer.distance <= 12 ? 'critical' : 'warning',
      title: `Player ${closestPlayer.name} within ${closestPlayer.distance.toFixed(1)}m (${closestPlayer.direction} · ${closestPlayer.relativeBearing})`,
      detail: `Armed with ${closestPlayer.mainHandItem || 'empty hand'}. Use Instant Burst (0t) for fastest swap timing.`,
      actionLabel: 'Load PvP Crystal',
      presetId: presets.find((p) => p.id === 'pvp-crystal')?.id,
    });
  }

  if (snapshot.airBubbles <= 4) {
    tips.push({
      severity: 'warning',
      title: `Low oxygen (${snapshot.airBubbles}/10 bubbles)`,
      detail: 'Bring Respiration helmet, Water Breathing, or blocks to pocket air immediately on join.',
    });
  }

  if (snapshot.isGliding) {
    tips.push({
      severity: 'info',
      title: 'Elytra flight active at disconnect',
      detail: 'Expect brief velocity continuation on server join; keep rockets ready on Hotbar 1–3.',
    });
  }

  if (tips.length === 0) {
    tips.push({
      severity: 'info',
      title: 'No immediate physical hazards detected',
      detail: 'Inventory snapshot is stable. You can pre-stage a preset or leave the swap queue empty.',
    });
  }

  return tips;
}

export function parseSnapshotJson(raw: string): { snapshot?: LogoffSnapshot; error?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { error: `Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}` };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { error: 'Expected a JSON object matching last_logoff.json.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.slots)) {
    return { error: 'Missing required "slots" array in snapshot JSON.' };
  }

  const snapshot: LogoffSnapshot = {
    schemaVersion: typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 2,
    timestampEpochMs: typeof obj.timestampEpochMs === 'number' ? obj.timestampEpochMs : Date.now(),
    profileKey: typeof obj.profileKey === 'string' ? obj.profileKey : undefined,
    serverAddress: typeof obj.serverAddress === 'string' ? obj.serverAddress : 'Imported',
    dimension: typeof obj.dimension === 'string' ? obj.dimension : 'minecraft:overworld',
    x: typeof obj.x === 'number' ? obj.x : 0,
    y: typeof obj.y === 'number' ? obj.y : 64,
    z: typeof obj.z === 'number' ? obj.z : 0,
    yaw: typeof obj.yaw === 'number' ? obj.yaw : 0,
    pitch: typeof obj.pitch === 'number' ? obj.pitch : 0,
    health: typeof obj.health === 'number' ? obj.health : 20,
    maxHealth: typeof obj.maxHealth === 'number' ? obj.maxHealth : 20,
    absorption: typeof obj.absorption === 'number' ? obj.absorption : 0,
    foodLevel: typeof obj.foodLevel === 'number' ? obj.foodLevel : 20,
    saturation: typeof obj.saturation === 'number' ? obj.saturation : 5,
    airBubbles: typeof obj.airBubbles === 'number' ? obj.airBubbles : 10,
    xpLevel: typeof obj.xpLevel === 'number' ? obj.xpLevel : 0,
    fallDistanceBlocks: typeof obj.fallDistanceBlocks === 'number' ? obj.fallDistanceBlocks : 0,
    onFireSeconds: typeof obj.onFireSeconds === 'number' ? obj.onFireSeconds : 0,
    inLava: Boolean(obj.inLava),
    isGliding: Boolean(obj.isGliding),
    slots: normalizeSlots(obj.slots as SlotEntry[]),
    effects: Array.isArray(obj.effects) ? obj.effects : [],
    nearbyEntities: Array.isArray(obj.nearbyEntities) ? obj.nearbyEntities : [],
  };

  return { snapshot };
}

export function serializePlanJson(plan: ReorderPlan): string {
  return JSON.stringify(plan, null, 2);
}

export function shortItemLabel(itemId: string): string {
  return itemId
    .replace(/^minecraft:/, '')
    .split('_')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}
