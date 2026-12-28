package net.slotguard;

import net.slotguard.SnapshotModels.PresetRule;
import net.slotguard.SnapshotModels.SlotEntry;
import net.slotguard.SnapshotModels.SwapStep;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

/** Plans short swap sequences between two inventory layouts, and applies preset rules. */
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
     * Swaps that turn the baseline into the target. Identical stacks and empty slots are
     * interchangeable, so pairs that settle two slots at once go first; after that every swap
     * settles at least one. Empty slots are never moved for their own sake.
     */
    public static List<SwapStep> computeSwapPlan(List<SlotEntry> baseline, List<SlotEntry> target) {
        List<SlotEntry> working = normalizeSlots(baseline);
        List<SlotEntry> desired = normalizeSlots(target);
        List<SwapStep> steps = new ArrayList<>();

        for (int i = 0; i < TOTAL_SLOTS; i++) {
            if (sameStack(working.get(i), desired.get(i))) continue;
            for (int j = i + 1; j < TOTAL_SLOTS; j++) {
                if (sameStack(working.get(j), desired.get(i)) && sameStack(working.get(i), desired.get(j))) {
                    addStep(steps, working, i, j);
                    break;
                }
            }
        }
        for (int i = 0; i < TOTAL_SLOTS; i++) {
            if (desired.get(i).isEmpty() || sameStack(working.get(i), desired.get(i))) continue;
            int source = -1;
            for (int j = 0; j < TOTAL_SLOTS; j++) {
                if (j == i || sameStack(working.get(j), desired.get(j))
                    || !sameStack(working.get(j), desired.get(i))) continue;
                if (source == -1) source = j;
                if (sameStack(working.get(i), desired.get(j))) {
                    source = j;
                    break;
                }
            }
            if (source != -1) addStep(steps, working, i, source);
        }
        return steps;
    }

    private static void addStep(List<SwapStep> steps, List<SlotEntry> working, int a, int b) {
        steps.add(new SwapStep(a, b, working.get(a).itemKey(), working.get(b).itemKey()));
        swapInPlace(working, a, b);
    }

    private static boolean sameStack(SlotEntry a, SlotEntry b) {
        return a.itemKey().equals(b.itemKey()) && a.count == b.count && a.damage == b.damage
            && a.enchanted == b.enchanted && Objects.equals(a.enchantments, b.enchantments);
    }

    /** Applies swaps to a copy of the baseline, e.g. to rebuild the draft of a saved plan. */
    public static List<SlotEntry> applySwaps(List<SlotEntry> baseline, List<SwapStep> swaps) {
        List<SlotEntry> out = normalizeSlots(baseline);
        if (swaps == null) return out;
        for (SwapStep s : swaps) {
            if (s != null && inRange(s.fromInventoryIndex) && inRange(s.toInventoryIndex)) {
                swapInPlace(out, s.fromInventoryIndex, s.toInventoryIndex);
            }
        }
        return out;
    }

    public static void swapInPlace(List<SlotEntry> slots, int a, int b) {
        SlotEntry ea = slots.get(a);
        SlotEntry eb = slots.get(b);
        slots.set(a, eb.copyWithIndex(a));
        slots.set(b, ea.copyWithIndex(b));
    }

    /** Steps that put everything back, given steps that were applied in order. */
    public static List<SwapStep> invert(List<SwapStep> applied) {
        List<SwapStep> out = new ArrayList<>();
        for (int i = applied.size() - 1; i >= 0; i--) {
            SwapStep s = applied.get(i);
            out.add(new SwapStep(s.fromInventoryIndex, s.toInventoryIndex, s.expectedToItemId, s.expectedFromItemId));
        }
        return out;
    }

    /**
     * Matches "minecraft:potion#fire_resistance" style patterns. The part after '#' is a potion
     * type; long and strong variants count as the same type.
     */
    public static boolean matches(String pattern, SlotEntry entry) {
        if (pattern == null || entry == null || entry.isEmpty()) return false;
        int hash = pattern.indexOf('#');
        if (hash < 0) return entry.itemId.equals(pattern);
        if (!entry.itemId.equals(pattern.substring(0, hash))) return false;
        String want = potionType(pattern.substring(hash + 1));
        if (entry.potionId != null && !entry.potionId.isBlank()) return potionType(entry.potionId).equals(want);
        // Snapshots written before 1.1 only have the display name to go on
        return entry.displayName != null
            && entry.displayName.toLowerCase(Locale.ROOT).contains(want.replace('_', ' '));
    }

    private static String potionType(String id) {
        String path = id.substring(id.indexOf(':') + 1);
        if (path.startsWith("long_")) return path.substring(5);
        if (path.startsWith("strong_")) return path.substring(7);
        return path;
    }

    /** Applies preset rules in order. The result is always a permutation of the baseline. */
    public static List<SlotEntry> applyRules(List<SlotEntry> baseline, List<PresetRule> rules) {
        List<SlotEntry> working = normalizeSlots(baseline);
        boolean[] locked = new boolean[TOTAL_SLOTS];
        for (PresetRule rule : rules) {
            if (rule == null || rule.preferredItemIds == null || !inRange(rule.targetSlot)) continue;
            int target = rule.targetSlot;
            if (locked[target] || isBound(working, target)) continue;

            int found = -1;
            for (String id : rule.preferredItemIds) {
                if (matches(id, working.get(target))) {
                    found = target;
                    break;
                }
                for (int i = 0; i < TOTAL_SLOTS && found == -1; i++) {
                    // Never take worn armor
                    if (i == target || locked[i] || isArmor(i)) continue;
                    if (matches(id, working.get(i))) found = i;
                }
                if (found != -1) break;
            }
            if (found == -1) continue;
            if (found != target) swapInPlace(working, target, found);
            locked[target] = true;
        }
        return working;
    }

    /** Turns a layout into rules, for saved presets and for restoring an older snapshot's layout. */
    public static List<PresetRule> rulesFromLayout(List<SlotEntry> layout) {
        List<PresetRule> rules = new ArrayList<>();
        for (SlotEntry e : normalizeSlots(layout)) {
            if (!e.isEmpty()) rules.add(new PresetRule(e.index, e.itemKey()));
        }
        return rules;
    }

    public static boolean isArmor(int index) {
        return index >= 36 && index <= 39;
    }

    /** Worn Curse of Binding armor: the server refuses to move it. */
    public static boolean isBound(List<SlotEntry> slots, int index) {
        return isArmor(index) && slots.get(index).bindingCurse;
    }

    private static boolean inRange(int index) {
        return index >= 0 && index < TOTAL_SLOTS;
    }

    public static String slotName(int index) {
        if (index >= 0 && index <= 8) return "Hotbar " + (index + 1);
        return switch (index) {
            case 36 -> "Boots";
            case 37 -> "Leggings";
            case 38 -> "Chestplate";
            case 39 -> "Helmet";
            case 40 -> "Offhand";
            default -> "Inv " + ((index - 9) / 9 + 1) + "-" + ((index - 9) % 9 + 1);
        };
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
