package net.slotguard;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Gson-serializable POJOs shared by last_logoff.json, slotguard_plan.json,
 * and the SlotGuard companion planners.
 */
public final class SnapshotModels {
    private SnapshotModels() {}

    public static class SlotEntry {
        public int index;
        public String itemId = "minecraft:air";
        public String displayName = "";
        public int count = 0;
        public int damage = 0;
        public int maxDamage = 0;
        public int durabilityPercent = 100;
        public boolean enchanted = false;
        /** Display names such as "Sharpness V". */
        public List<String> enchantments = new ArrayList<>();
        /** Curse of Binding: a worn piece with this set cannot be moved. */
        public boolean bindingCurse = false;
        /** Registry ID of the base potion ("minecraft:long_fire_resistance"), or null. */
        public String potionId;
        /** Shulker box / bundle summary such as "Obsidian x64". */
        public List<String> contents = new ArrayList<>();

        public SlotEntry() {}

        public SlotEntry(int index, String itemId, String displayName, int count, int damage, int maxDamage, boolean enchanted) {
            this.index = index;
            this.itemId = itemId;
            this.displayName = displayName;
            this.count = count;
            this.damage = damage;
            this.maxDamage = maxDamage;
            this.durabilityPercent = maxDamage > 0 ? Math.max(0, Math.round((1.0f - (damage / (float) maxDamage)) * 100.0f)) : 100;
            this.enchanted = enchanted;
        }

        public boolean isEmpty() {
            return count <= 0 || itemId == null || itemId.equals("minecraft:air") || itemId.isBlank();
        }

        public SlotEntry copyWithIndex(int newIndex) {
            SlotEntry copy = new SlotEntry(newIndex, itemId, displayName, count, damage, maxDamage, enchanted);
            copy.durabilityPercent = this.durabilityPercent;
            copy.enchantments = this.enchantments != null ? new ArrayList<>(this.enchantments) : new ArrayList<>();
            copy.bindingCurse = this.bindingCurse;
            copy.potionId = this.potionId;
            copy.contents = this.contents != null ? new ArrayList<>(this.contents) : new ArrayList<>();
            return copy;
        }

        /** Item ID plus potion type, so different potions are never treated as interchangeable. */
        public String itemKey() {
            if (isEmpty()) return "minecraft:air";
            return potionId == null || potionId.isBlank() ? itemId : itemId + "#" + potionId;
        }
    }

    public static class EffectEntry {
        public String id;
        public String name;
        public int amplifier;
        public int durationTicks;
        public int durationSeconds;
        public boolean beneficial;

        public EffectEntry() {}
    }

    public static class ArmorEntry {
        public String slot; // HEAD, CHEST, LEGS, FEET
        public String itemId;
        public String displayName;
        public int durabilityPercent;

        public ArmorEntry() {}
    }

    public static class EntityEntry {
        public String uuid;
        public String type; // player | hostile | passive
        public String name;
        public String entityId;
        public double x;
        public double y;
        public double z;
        public double distance;
        public String direction; // N, NE, E, SE, S, SW, W, NW
        public String relativeBearing; // Ahead, Left, Right, Behind
        public float health;
        public float maxHealth;
        public float absorption;
        public String mainHandItem = "";
        public String offHandItem = "";
        public List<ArmorEntry> armor = new ArrayList<>();

        public EntityEntry() {}
    }

    public static class LogoffSnapshot {
        public int schemaVersion = 3;
        public long timestampEpochMs;
        /** Stable identity of the server or singleplayer world; plans only run where this matches. */
        public String profileKey;
        /** True when recovered from an autosave because the game never disconnected cleanly. */
        public boolean recovered = false;
        public String serverAddress = "Singleplayer";
        public String dimension = "minecraft:overworld";
        public double x;
        public double y;
        public double z;
        public float yaw;
        public float pitch;
        public float health;
        public float maxHealth = 20.0f;
        public float absorption;
        public int foodLevel = 20;
        public float saturation = 5.0f;
        public int airBubbles = 10;
        public int xpLevel = 0;
        public float fallDistanceBlocks = 0.0f;
        public double onFireSeconds = 0.0;
        public boolean inLava = false;
        public boolean isGliding = false;
        public List<SlotEntry> slots = new ArrayList<>();
        public List<EffectEntry> effects = new ArrayList<>();
        public List<EntityEntry> nearbyEntities = new ArrayList<>();

        public LogoffSnapshot() {}
    }

    public static class SwapStep {
        public int fromInventoryIndex;
        public int toInventoryIndex;
        public String expectedFromItemId;
        public String expectedToItemId;

        public SwapStep() {}

        public SwapStep(int fromInventoryIndex, int toInventoryIndex, String expectedFromItemId, String expectedToItemId) {
            this.fromInventoryIndex = fromInventoryIndex;
            this.toInventoryIndex = toInventoryIndex;
            this.expectedFromItemId = expectedFromItemId;
            this.expectedToItemId = expectedToItemId;
        }

        /**
         * Converts a PlayerInventory index (0..40) to a PlayerScreenHandler container slot ID.
         * Hotbar 0..8 -> 36..44, Main 9..35 -> 9..35, Boots 36 -> 8, Legs 37 -> 7,
         * Chest 38 -> 6, Helmet 39 -> 5, Offhand 40 -> 45.
         */
        public static int toContainerSlot(int inventoryIndex) {
            if (inventoryIndex >= 0 && inventoryIndex <= 8) return 36 + inventoryIndex;
            if (inventoryIndex >= 9 && inventoryIndex <= 35) return inventoryIndex;
            return switch (inventoryIndex) {
                case 36 -> 8;  // Boots
                case 37 -> 7;  // Leggings
                case 38 -> 6;  // Chestplate
                case 39 -> 5;  // Helmet
                case 40 -> 45; // Offhand
                default -> -1;
            };
        }

        public boolean usesHotbarShortcut() {
            int fromC = toContainerSlot(fromInventoryIndex);
            int toC = toContainerSlot(toInventoryIndex);
            return fromC >= 36 || toC >= 36; // hotbar number keys, or the offhand key
        }
    }

    public static class ReorderPlan {
        public int schemaVersion = 3;
        public boolean armed = false;
        /** Server or world this plan belongs to. */
        public String profileKey;
        public String serverAddress;
        /** Timestamp of the snapshot the swaps were computed from. */
        public long snapshotEpochMs;
        public long createdAtEpochMs;
        public String sourceLabel = "Manual";
        public int tickDelay = 1; // 0 = Instant Burst, 1 = Balanced, 2 = Safe Stealth
        public int joinWarmupTicks = 2;
        public float abortIfHpBelow = 0.0f; // 0 disables guard
        public boolean verifyItemIds = true;
        public List<SwapStep> swaps = new ArrayList<>();

        public ReorderPlan() {}
    }

    /** Put the first available item from preferredItemIds into targetSlot. */
    public static class PresetRule {
        public int targetSlot;
        public List<String> preferredItemIds = new ArrayList<>();

        public PresetRule() {}

        public PresetRule(int targetSlot, String... ids) {
            this.targetSlot = targetSlot;
            this.preferredItemIds = new ArrayList<>(List.of(ids));
        }
    }

    public static class Preset {
        public String id;
        public String name;
        public List<PresetRule> rules = new ArrayList<>();

        public Preset() {}

        public Preset(String id, String name, PresetRule... rules) {
            this.id = id;
            this.name = name;
            this.rules = new ArrayList<>(List.of(rules));
        }
    }

    public static class ModSettings {
        public static final int CURRENT_SCHEMA = 3;

        /** Zero when read from a pre-1.1 file, which triggers migration. */
        public int schemaVersion = 0;
        public int defaultTickDelay = 1;
        public float defaultAbortIfHpBelow = 0.0f;
        public boolean verifyItemIds = true;
        public String titleButtonAnchor = "TOP_RIGHT"; // TOP_LEFT, TOP_RIGHT, BOTTOM_LEFT
        public int titleButtonOffsetX = 8;
        public int titleButtonOffsetY = 8;
        /** How long to wait for the server to send the inventory before giving up on a match. */
        public int inventoryTimeoutTicks = 100;
        public int autosaveSeconds = 10; // 0 disables
        public int historyLimit = 10;
        /** Profile keys on which SlotGuard never clicks anything. */
        public List<String> disabledProfiles = new ArrayList<>();
        /** Condition name (see RelogAdvisor.Condition) to preset ID. Missing means off. */
        public Map<String, String> conditionalPresets = new LinkedHashMap<>();
        public List<Preset> customPresets = new ArrayList<>();

        public ModSettings() {}
    }
}
