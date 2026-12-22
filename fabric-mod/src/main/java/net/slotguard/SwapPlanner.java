package net.slotguard;

import net.slotguard.SnapshotModels.SlotEntry;
import net.slotguard.SnapshotModels.SwapStep;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Deterministic cycle-minimizing pair-wise swap planner and tactical escape sorter.
 * Produces the minimum number of container swaps to transform a baseline snapshot
 * into a desired inventory arrangement.
 */
public final class SwapPlanner {
    private static final int TOTAL_SLOTS = 41;

    private SwapPlanner() {}

    public static List<SlotEntry> normalizeSlots(List<SlotEntry> raw) {
        Map<Integer, SlotEntry> map = new HashMap<>();
        if (raw != null) {
            for (SlotEntry entry : raw) {
                if (entry != null && entry.index >= 0 && entry.index < TOTAL_SLOTS) {
                    map.put(entry.index, entry);
                }
            }
        }
        List<SlotEntry> out = new ArrayList<>(TOTAL_SLOTS);
        for (int i = 0; i < TOTAL_SLOTS; i++) {
            SlotEntry e = map.get(i);
            if (e == null || e.isEmpty()) {
                out.add(new SlotEntry(i, "minecraft:air", "", 0, 0, 0, false));
            } else {
                out.add(e.copyWithIndex(i));
            }
        }
        return out;
    }

    /**
     * Tracks original slot provenance across permutations so every swap emits the
     * exact minimum cycle steps and records the expected item IDs at both endpoints.
     */
    public static List<SwapStep> computeSwapPlan(List<SlotEntry> baseline, List<SlotEntry> target) {
        List<SlotEntry> current = normalizeSlots(baseline);
        List<SlotEntry> desired = normalizeSlots(target);

        int[] workingOrigin = new int[TOTAL_SLOTS];
        String[] workingItem = new String[TOTAL_SLOTS];
        for (int i = 0; i < TOTAL_SLOTS; i++) {
            workingOrigin[i] = i;
            workingItem[i] = current.get(i).itemId;
        }

        // Build target signature list matching each item occurrence deterministically
        int[] targetOrigin = new int[TOTAL_SLOTS];
        java.util.Arrays.fill(targetOrigin, -1);
        boolean[] used = new boolean[TOTAL_SLOTS];

        // Pass 0: lock items (including duplicates like multiple Totems) that stay in place
        for (int i = 0; i < TOTAL_SLOTS; i++) {
            SlotEntry b = current.get(i);
            SlotEntry d = desired.get(i);
            if (b.itemId.equals(d.itemId) && b.count == d.count && b.damage == d.damage && b.enchanted == d.enchanted) {
                used[i] = true;
                targetOrigin[i] = i;
            }
        }

        for (int i = 0; i < TOTAL_SLOTS; i++) {
            if (targetOrigin[i] != -1) continue;
            SlotEntry d = desired.get(i);
            int matched = -1;
            // Exact match (itemId + count + damage + enchanted)
            for (int j = 0; j < TOTAL_SLOTS; j++) {
                if (used[j]) continue;
                SlotEntry b = current.get(j);
                if (b.itemId.equals(d.itemId) && b.count == d.count && b.damage == d.damage && b.enchanted == d.enchanted) {
                    matched = j;
                    break;
                }
            }
            // Fallback match by itemId
            if (matched == -1) {
                for (int j = 0; j < TOTAL_SLOTS; j++) {
                    if (used[j]) continue;
                    if (current.get(j).itemId.equals(d.itemId)) {
                        matched = j;
                        break;
                    }
                }
            }
            if (matched != -1) {
                used[matched] = true;
                targetOrigin[i] = matched;
            } else {
                targetOrigin[i] = i;
            }
        }

        Map<Integer, Integer> originToPos = new HashMap<>();
        for (int i = 0; i < TOTAL_SLOTS; i++) {
            originToPos.put(workingOrigin[i], i);
        }

        List<SwapStep> steps = new ArrayList<>();
        for (int slot = 0; slot < TOTAL_SLOTS; slot++) {
            int wantOrigin = targetOrigin[slot];
            if (workingOrigin[slot] == wantOrigin) continue;

            int loc = originToPos.getOrDefault(wantOrigin, -1);
            if (loc == -1 || loc == slot) continue;

            String fromItem = workingItem[slot];
            String toItem = workingItem[loc];
            if (fromItem.equals(toItem) && fromItem.equals("minecraft:air")) continue;

            steps.add(new SwapStep(slot, loc, fromItem, toItem));

            int tmpOrigin = workingOrigin[slot];
            workingOrigin[slot] = workingOrigin[loc];
            workingOrigin[loc] = tmpOrigin;

            String tmpItem = workingItem[slot];
            workingItem[slot] = workingItem[loc];
            workingItem[loc] = tmpItem;

            originToPos.put(workingOrigin[slot], slot);
            originToPos.put(workingOrigin[loc], loc);
        }

        return steps;
    }

    /**
     * Generates a danger-relog Escape Sort layout:
     * Offhand (40): Totem of Undying
     * Hotbar 0: Ender Pearl
     * Hotbar 1: Enchanted Golden Apple / Golden Apple
     * Hotbar 2: Water Bucket / Fire Resistance Potion
     * Hotbar 3: Sword / Mace
     * Hotbar 4: Cobblestone / Obsidian / Blocks
     * Hotbar 5: Firework Rocket / Chorus Fruit
     * Hotbar 8: Totem Backup / Food
     */
    public static List<SlotEntry> buildEscapeSort(List<SlotEntry> baseline) {
        List<SlotEntry> working = normalizeSlots(baseline);
        placeFirstMatch(working, 40, "minecraft:totem_of_undying");
        placeFirstMatch(working, 0, "minecraft:ender_pearl");
        placeFirstMatch(working, 1, "minecraft:enchanted_golden_apple", "minecraft:golden_apple");
        placeFirstMatch(working, 2, "minecraft:potion", "minecraft:water_bucket");
        placeFirstMatch(working, 3, "minecraft:netherite_sword", "minecraft:diamond_sword", "minecraft:mace");
        placeFirstMatch(working, 4, "minecraft:obsidian", "minecraft:cobblestone", "minecraft:crying_obsidian");
        placeFirstMatch(working, 5, "minecraft:firework_rocket", "minecraft:chorus_fruit", "minecraft:wind_charge");
        placeFirstMatch(working, 8, "minecraft:totem_of_undying", "minecraft:golden_carrot", "minecraft:cooked_beef");
        return working;
    }

    private static void placeFirstMatch(List<SlotEntry> working, int targetIndex, String... itemIds) {
        SlotEntry existing = working.get(targetIndex);
        for (String id : itemIds) {
            if (existing.itemId.equals(id)) return;
        }
        for (String id : itemIds) {
            for (int i = 0; i < 36; i++) { // Search hotbar + main inventory (never strip worn armor)
                if (i == targetIndex) continue;
                if (working.get(i).itemId.equals(id)) {
                    SlotEntry a = working.get(targetIndex);
                    SlotEntry b = working.get(i);
                    working.set(targetIndex, b.copyWithIndex(targetIndex));
                    working.set(i, a.copyWithIndex(i));
                    return;
                }
            }
        }
    }

    public static String compassDirection(double dx, double dz) {
        double angle = Math.toDegrees(Math.atan2(dz, dx));
        // Minecraft: +Z = South (0° yaw), -Z = North, +X = East, -X = West
        double norm = (angle + 360.0) % 360.0;
        if (norm >= 337.5 || norm < 22.5) return "E";
        if (norm < 67.5) return "SE";
        if (norm < 112.5) return "S";
        if (norm < 157.5) return "SW";
        if (norm < 202.5) return "W";
        if (norm < 247.5) return "NW";
        if (norm < 292.5) return "N";
        return "NE";
    }

    public static String relativeBearing(double dx, double dz, float playerYaw) {
        double targetYaw = Math.toDegrees(Math.atan2(-dx, dz));
        double diff = ((targetYaw - playerYaw) % 360.0 + 540.0) % 360.0 - 180.0;
        if (Math.abs(diff) <= 45.0) return "Ahead";
        if (diff > 45.0 && diff <= 135.0) return "Right";
        if (diff < -45.0 && diff >= -135.0) return "Left";
        return "Behind";
    }
}
