import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applySwapPlan,
  buildEscapeSort,
  compassDirection,
  computeSwapPlan,
  countClickPackets,
  emptySlot,
  normalizeSlots,
  relativeBearing,
  simulateExecutionTimeline,
  swapSlotEntries,
  toContainerSlot,
} from './swapPlanner';
import type { ReorderPlan, SlotEntry } from '../types/slotguard';

function makeSlot(index: number, itemId: string, count = 1, damage = 0, maxDamage = 0): SlotEntry {
  return {
    index,
    itemId,
    displayName: itemId,
    count,
    damage,
    maxDamage,
    durabilityPercent: maxDamage > 0 ? Math.round((1 - damage / maxDamage) * 100) : 100,
    enchanted: false,
  };
}

test('toContainerSlot maps PlayerInventory indices accurately to PlayerScreenHandler', () => {
  assert.equal(toContainerSlot(0), 36); // hotbar 1
  assert.equal(toContainerSlot(8), 44); // hotbar 9
  assert.equal(toContainerSlot(9), 9); // main start
  assert.equal(toContainerSlot(35), 35); // main end
  assert.equal(toContainerSlot(36), 8); // boots
  assert.equal(toContainerSlot(37), 7); // legs
  assert.equal(toContainerSlot(38), 6); // chest
  assert.equal(toContainerSlot(39), 5); // helmet
  assert.equal(toContainerSlot(40), 45); // offhand
  assert.equal(toContainerSlot(41), -1); // invalid
});

test('computeSwapPlan emits minimal swaps for a 3-cycle permutation', () => {
  const baseline = normalizeSlots([
    makeSlot(0, 'minecraft:ender_pearl', 16),
    makeSlot(1, 'minecraft:golden_apple', 8),
    makeSlot(2, 'minecraft:totem_of_undying', 1),
  ]);

  // Rotate 0 -> 1 -> 2 -> 0 (3-cycle requires exactly 2 swaps)
  const target = normalizeSlots([
    makeSlot(0, 'minecraft:totem_of_undying', 1),
    makeSlot(1, 'minecraft:ender_pearl', 16),
    makeSlot(2, 'minecraft:golden_apple', 8),
  ]);

  const swaps = computeSwapPlan(baseline, target);
  assert.equal(swaps.length, 2);

  const replayed = applySwapPlan(baseline, swaps);
  assert.equal(replayed[0].itemId, 'minecraft:totem_of_undying');
  assert.equal(replayed[1].itemId, 'minecraft:ender_pearl');
  assert.equal(replayed[2].itemId, 'minecraft:golden_apple');
});

test('computeSwapPlan returns empty list for identical layouts', () => {
  const baseline = normalizeSlots([makeSlot(0, 'minecraft:netherite_sword')]);
  const swaps = computeSwapPlan(baseline, baseline);
  assert.equal(swaps.length, 0);
});

test('buildEscapeSort places totem in offhand and pearl in hotbar slot 1 without stripping armor', () => {
  const baseline = normalizeSlots([
    makeSlot(14, 'minecraft:totem_of_undying'),
    makeSlot(20, 'minecraft:ender_pearl', 16),
    makeSlot(22, 'minecraft:golden_apple', 6),
    makeSlot(39, 'minecraft:netherite_helmet'),
    makeSlot(38, 'minecraft:netherite_chestplate'),
  ]);

  const sorted = buildEscapeSort(baseline);
  assert.equal(sorted[40].itemId, 'minecraft:totem_of_undying');
  assert.equal(sorted[0].itemId, 'minecraft:ender_pearl');
  assert.equal(sorted[1].itemId, 'minecraft:golden_apple');
  assert.equal(sorted[39].itemId, 'minecraft:netherite_helmet');
  assert.equal(sorted[38].itemId, 'minecraft:netherite_chestplate');
});

test('swapSlotEntries keeps indices consistent', () => {
  const base = normalizeSlots([makeSlot(0, 'minecraft:mace'), emptySlot(15)]);
  const next = swapSlotEntries(base, 0, 15);
  assert.equal(next[0].index, 0);
  assert.equal(next[0].itemId, 'minecraft:air');
  assert.equal(next[15].index, 15);
  assert.equal(next[15].itemId, 'minecraft:mace');
});

test('countClickPackets uses 1 packet for hotbar and offhand SWAP and 3 packets for PICKUP', () => {
  assert.equal(
    countClickPackets([
      {
        fromInventoryIndex: 14,
        toInventoryIndex: 0, // hotbar shortcut
        expectedFromItemId: 'minecraft:totem_of_undying',
        expectedToItemId: 'minecraft:air',
      },
      {
        fromInventoryIndex: 14,
        toInventoryIndex: 40, // offhand shortcut
        expectedFromItemId: 'minecraft:totem_of_undying',
        expectedToItemId: 'minecraft:shield',
      },
      {
        fromInventoryIndex: 14,
        toInventoryIndex: 20,
        expectedFromItemId: 'minecraft:dirt',
        expectedToItemId: 'minecraft:shield',
      },
    ]),
    5
  );
});

test('simulateExecutionTimeline respects warmup ticks and low-HP abort guard', () => {
  const plan: ReorderPlan = {
    schemaVersion: 2,
    armed: true,
    createdAtEpochMs: 0,
    sourceLabel: 'Test',
    tickDelay: 1,
    joinWarmupTicks: 2,
    abortIfHpBelow: 6,
    verifyItemIds: true,
    swaps: [
      {
        fromInventoryIndex: 14,
        toInventoryIndex: 40,
        expectedFromItemId: 'minecraft:totem_of_undying',
        expectedToItemId: 'minecraft:shield',
      },
    ],
  };

  const aborted = simulateExecutionTimeline(plan, 5.0);
  assert.equal(aborted.some((e) => e.aborted), true);

  const ran = simulateExecutionTimeline(plan, 14.0);
  assert.equal(ran.some((e) => e.phase === 'swap'), true);
  assert.equal(ran[ran.length - 1].phase, 'complete');
});

test('compassDirection and relativeBearing map Minecraft XZ coordinates', () => {
  assert.equal(compassDirection(0, -10), 'N');
  assert.equal(compassDirection(10, 0), 'E');
  assert.equal(compassDirection(0, 10), 'S');
  assert.equal(compassDirection(-10, 0), 'W');
  assert.equal(compassDirection(10, -10), 'NE');
  // Facing South (yaw=0): +Z is Ahead, -Z is Behind
  assert.equal(relativeBearing(0, 10, 0), 'Ahead');
  assert.equal(relativeBearing(0, -10, 0), 'Behind');
});

test('computeSwapPlan avoids redundant swaps for duplicate identical totems', () => {
  const baseline = normalizeSlots([
    makeSlot(9, 'minecraft:totem_of_undying'),
    makeSlot(14, 'minecraft:totem_of_undying'),
    makeSlot(27, 'minecraft:totem_of_undying'),
    makeSlot(40, 'minecraft:shield'),
  ]);
  const target = normalizeSlots([
    makeSlot(9, 'minecraft:shield'),
    makeSlot(14, 'minecraft:totem_of_undying'),
    makeSlot(27, 'minecraft:totem_of_undying'),
    makeSlot(40, 'minecraft:totem_of_undying'),
  ]);
  const swaps = computeSwapPlan(baseline, target);
  assert.equal(swaps.length, 1);
  assert.equal(swaps[0].fromInventoryIndex, 9);
  assert.equal(swaps[0].toInventoryIndex, 40);
});

test('buildEscapeSort only treats fire resistance as an escape potion', () => {
  const water = { ...makeSlot(10, 'minecraft:potion'), potionId: 'minecraft:water' };
  const bucket = makeSlot(12, 'minecraft:water_bucket');
  assert.equal(buildEscapeSort([water, bucket])[2].itemId, 'minecraft:water_bucket');
  const fire = { ...makeSlot(11, 'minecraft:potion'), potionId: 'minecraft:long_fire_resistance' };
  assert.equal(buildEscapeSort([water, fire, bucket])[2].potionId, 'minecraft:long_fire_resistance');
});

test('computeSwapPlan does not shuffle empty slots or identical items', () => {
  const baseline = normalizeSlots([
    makeSlot(0, 'minecraft:dirt', 12),
    makeSlot(10, 'minecraft:ender_pearl', 16),
    makeSlot(12, 'minecraft:totem_of_undying'),
    makeSlot(13, 'minecraft:totem_of_undying'),
    makeSlot(14, 'minecraft:golden_apple', 8),
    makeSlot(40, 'minecraft:shield'),
  ]);
  assert.equal(computeSwapPlan(baseline, buildEscapeSort(baseline)).length, 4);
});
