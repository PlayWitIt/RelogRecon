export type RepoLayoutMode = 'subfolder' | 'root';

export interface ModSourceFile {
  path: string;
  label: string;
  language: 'java' | 'gradle' | 'properties' | 'json' | 'yaml' | 'markdown';
  category: 'workflow' | 'build' | 'java' | 'resources' | 'docs';
  summary: string;
  content: string;
}

export interface ModBundleOptions {
  layout: RepoLayoutMode;
  modVersion: string;
  minecraftVersion?: string;
}

function prefixPath(layout: RepoLayoutMode, relPath: string): string {
  if (relPath.startsWith('.github/') || relPath === 'README.md') return relPath;
  return layout === 'subfolder' ? `fabric-mod/${relPath}` : relPath;
}

export function buildFabricModFiles(options: ModBundleOptions): ModSourceFile[] {
  const { layout, modVersion } = options;
  const cleanVersion = modVersion.replace(/^v/, '').trim() || '1.0.0';
  const workDir = layout === 'subfolder' ? 'fabric-mod' : '.';
  const libsPath = layout === 'subfolder' ? 'fabric-mod/build/libs' : 'build/libs';

  const workflowYaml = `name: Release SlotGuard Fabric Mod

on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:
    inputs:
      tag_name:
        description: 'Optional release tag (e.g. v${cleanVersion})'
        required: false
        type: string

permissions:
  contents: write

jobs:
  build-and-release:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 21 (Temurin)
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'

      - name: Set up Gradle 9.2.1
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '9.2.1'

      - name: Build Fabric mod (MC 1.21.11)
        working-directory: ${workDir}
        run: gradle build --no-daemon --stacktrace

      - name: Stage remapped runtime JAR only
        run: |
          rm -rf release-assets && mkdir -p release-assets
          shopt -s nullglob
          FOUND=0
          for jar in ${libsPath}/slotguard-*.jar; do
            case "$jar" in
              *-sources.jar|*-dev.jar|*-javadoc.jar)
                echo "Skipping auxiliary jar: $jar"
                ;;
              *)
                cp "$jar" release-assets/
                FOUND=1
                ;;
            esac
          done
          if [ "$FOUND" -eq 0 ]; then
            echo "::error::No remapped runtime JAR found in ${libsPath}/"
            ls -la ${libsPath}/ || true
            exit 1
          fi
          (cd release-assets && sha256sum *.jar > SHA256SUMS.txt)
          ls -lh release-assets/

      - name: Upload JAR artifact
        uses: actions/upload-artifact@v4
        with:
          name: slotguard-fabric-1.21.11
          path: release-assets/*

      - name: Publish GitHub Release
        if: startsWith(github.ref, 'refs/tags/v') || inputs.tag_name != ''
        uses: softprops/action-gh-release@v2
        with:
          tag_name: \${{ inputs.tag_name || github.ref_name }}
          name: SlotGuard \${{ inputs.tag_name || github.ref_name }} (Fabric 1.21.11)
          generate_release_notes: true
          fail_on_unmatched_files: true
          files: |
            release-assets/slotguard-*.jar
            release-assets/SHA256SUMS.txt
`;

  const gradleProperties = `# Done to increase the memory available to gradle.
org.gradle.jvmargs=-Xmx2G
org.gradle.parallel=true

# Minecraft & Fabric pinned versions
minecraft_version=1.21.11
yarn_mappings=1.21.11+build.6
loader_version=0.20.1
fabric_version=0.141.7+1.21.11

# Mod metadata
mod_version=${cleanVersion}
maven_group=net.slotguard
archives_base_name=slotguard
`;

  const settingsGradle = `pluginManagement {
    repositories {
        maven {
            name = 'Fabric'
            url = 'https://maven.fabricmc.net/'
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

rootProject.name = 'slotguard-fabric'
`;

  const buildGradle = `plugins {
    id 'fabric-loom' version '1.15.5'
    id 'maven-publish'
}

version = project.mod_version
group = project.maven_group

base {
    archivesName = project.archives_base_name
}

repositories {
    mavenCentral()
}

dependencies {
    minecraft "com.mojang:minecraft:\${project.minecraft_version}"
    mappings "net.fabricmc:yarn:\${project.yarn_mappings}:v2"
    modImplementation "net.fabricmc:fabric-loader:\${project.loader_version}"
    modImplementation "net.fabricmc.fabric-api:fabric-api:\${project.fabric_version}"
}

processResources {
    inputs.property "version", project.version
    filesMatching("fabric.mod.json") {
        expand "version": project.version
    }
}

tasks.withType(JavaCompile).configureEach {
    it.options.release = 21
    it.options.encoding = "UTF-8"
}

java {
    withSourcesJar()
    sourceCompatibility = JavaVersion.VERSION_21
    targetCompatibility = JavaVersion.VERSION_21
}

jar {
    from("LICENSE") {
        rename { "\${it}_\${project.base.archivesName.get()}" }
    }
}
`;

  const fabricModJson = `{
  "schemaVersion": 1,
  "id": "slotguard",
  "version": "\${version}",
  "name": "SlotGuard",
  "description": "Remembers your exact log-off inventory and relog intel on the title screen, and executes minimal queued slot swaps rapidly on server join.",
  "authors": ["SlotGuard"],
  "contact": {},
  "license": "MIT",
  "environment": "client",
  "entrypoints": {
    "client": [
      "net.slotguard.SlotGuardClientMod"
    ]
  },
  "depends": {
    "fabricloader": ">=0.16.0",
    "minecraft": "1.21.11",
    "java": ">=21",
    "fabric-api": "*"
  }
}
`;

  const snapshotModelsJava = `package net.slotguard;

import java.util.ArrayList;
import java.util.List;

/**
 * Gson-serializable POJOs shared by last_logoff.json, slotguard_plan.json (v2),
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
            return copy;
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
        public int schemaVersion = 2;
        public long timestampEpochMs;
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
            return (fromC >= 36 && fromC <= 44) || (toC >= 36 && toC <= 44);
        }
    }

    public static class ReorderPlan {
        public int schemaVersion = 2;
        public boolean armed = false;
        public long createdAtEpochMs;
        public String sourceLabel = "Manual";
        public int tickDelay = 0; // 0 = Instant Burst, 1 = Balanced, 2 = Safe Stealth
        public int joinWarmupTicks = 2;
        public float abortIfHpBelow = 0.0f; // 0 disables guard
        public boolean verifyItemIds = true;
        public List<SwapStep> swaps = new ArrayList<>();

        public ReorderPlan() {}
    }

    public static class ModSettings {
        public int defaultTickDelay = 0;
        public float defaultAbortIfHpBelow = 0.0f;
        public boolean verifyItemIds = true;
        public String titleButtonAnchor = "TOP_RIGHT"; // TOP_LEFT, TOP_RIGHT, BOTTOM_LEFT
        public int titleButtonOffsetX = 8;
        public int titleButtonOffsetY = 8;

        public ModSettings() {}
    }
}
`;

  const swapPlannerJava = `package net.slotguard;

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
`;

  const clientModJava = `package net.slotguard;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.tooltip.Tooltip;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.world.ClientWorld;
import net.minecraft.entity.Entity;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.entity.LivingEntity;
import net.minecraft.entity.effect.StatusEffectCategory;
import net.minecraft.entity.effect.StatusEffectInstance;
import net.minecraft.entity.mob.HostileEntity;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.entity.player.PlayerInventory;
import net.minecraft.item.ItemStack;
import net.minecraft.registry.Registries;
import net.minecraft.screen.PlayerScreenHandler;
import net.minecraft.screen.slot.SlotActionType;
import net.minecraft.text.Text;
import net.slotguard.SnapshotModels.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;

public class SlotGuardClientMod implements ClientModInitializer {
    public static final String MOD_ID = "slotguard";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    public static final Path CONFIG_DIR = FabricLoader.getInstance().getConfigDir().resolve(MOD_ID);
    public static final Path SNAPSHOT_FILE = CONFIG_DIR.resolve("last_logoff.json");
    public static final Path PLAN_FILE = CONFIG_DIR.resolve("slotguard_plan.json");
    public static final Path SETTINGS_FILE = CONFIG_DIR.resolve("settings.json");

    private static final Deque<SwapStep> pendingQueue = new ArrayDeque<>();
    private static ReorderPlan activePlan = null;
    private static int warmupTicksRemaining = 0;
    private static int delayCounter = 0;
    private static ModSettings settings = new ModSettings();

    @Override
    public void onInitializeClient() {
        ensureConfigDir();
        settings = loadSettings();

        // Add "Log-Off Inv" button directly to Minecraft's TitleScreen
        ScreenEvents.AFTER_INIT.register((client, screen, scaledWidth, scaledHeight) -> {
            if (!(screen instanceof TitleScreen)) return;
            try {
                String anchor = (settings != null && settings.titleButtonAnchor != null)
                    ? settings.titleButtonAnchor
                    : "TOP_RIGHT";
                int offX = settings != null ? settings.titleButtonOffsetX : 8;
                int offY = settings != null ? settings.titleButtonOffsetY : 8;

                int btnWidth = 96;
                int btnHeight = 20;
                int x = switch (anchor) {
                    case "TOP_LEFT", "BOTTOM_LEFT" -> offX;
                    default -> Math.max(8, scaledWidth - btnWidth - offX);
                };
                int y = switch (anchor) {
                    case "BOTTOM_LEFT" -> Math.max(8, scaledHeight - btnHeight - 28);
                    default -> offY;
                };

                ReorderPlan plan = loadPlan();
                String label = (plan != null && plan.armed && plan.swaps != null && !plan.swaps.isEmpty())
                    ? "Log-Off Inv *"
                    : "Log-Off Inv";

                ButtonWidget button = ButtonWidget.builder(Text.literal(label), b -> {
                    try {
                        client.setScreen(new LogoffSnapshotScreen(screen));
                    } catch (Throwable t) {
                        LOGGER.error("[SlotGuard] Failed to open LogoffSnapshotScreen", t);
                    }
                }).dimensions(x, y, btnWidth, btnHeight)
                 .tooltip(Tooltip.of(Text.literal("Open SlotGuard relog inventory & threat intel")))
                 .build();

                Screens.getButtons(screen).add(button);
            } catch (Throwable t) {
                LOGGER.error("[SlotGuard] Failed to attach TitleScreen button", t);
            }
        });

        // Capture full inventory + Relog Intel right before disconnect (never crash disconnect)
        ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {
            try {
                if (client.player != null && client.world != null) {
                    LogoffSnapshot snapshot = captureSnapshot(client, client.player, client.world);
                    saveSnapshot(snapshot);
                }
            } catch (Throwable t) {
                LOGGER.error("[SlotGuard] Failed to capture disconnect snapshot", t);
            } finally {
                pendingQueue.clear();
                activePlan = null;
                warmupTicksRemaining = 0;
                delayCounter = 0;
            }
        });

        // Arm queued swap plan on server join
        ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> {
            try {
                pendingQueue.clear();
                delayCounter = 0;
                ReorderPlan plan = loadPlan();
                if (plan != null && plan.armed && plan.swaps != null && !plan.swaps.isEmpty()) {
                    activePlan = plan;
                    warmupTicksRemaining = Math.max(0, plan.joinWarmupTicks);
                    pendingQueue.addAll(plan.swaps);
                    LOGGER.info("[SlotGuard] Armed {} swaps (tickDelay={}, warmup={}t, abortHP<={})",
                        pendingQueue.size(), plan.tickDelay, warmupTicksRemaining, plan.abortIfHpBelow);
                } else {
                    activePlan = null;
                    warmupTicksRemaining = 0;
                }
            } catch (Throwable t) {
                LOGGER.error("[SlotGuard] Failed to arm plan on join", t);
                pendingQueue.clear();
                activePlan = null;
            }
        });

        // Execute queued clickSlot swaps after warmup
        ClientTickEvents.END_CLIENT_TICK.register(this::processSwapQueue);
    }

    private void processSwapQueue(MinecraftClient client) {
        if (pendingQueue.isEmpty() || activePlan == null) return;
        if (client.player == null || client.interactionManager == null || client.world == null) return;
        if (client.player.playerScreenHandler == null) return;

        try {
            if (warmupTicksRemaining > 0) {
                warmupTicksRemaining--;
                return;
            }

            // Low-HP safety abort guard
            if (activePlan.abortIfHpBelow > 0.0f && client.player.getHealth() <= activePlan.abortIfHpBelow) {
                client.player.sendMessage(Text.literal(String.format(
                    "[SlotGuard] Aborted %d swaps (HP %.1f <= %.1f guard)",
                    pendingQueue.size(), client.player.getHealth(), activePlan.abortIfHpBelow
                )), true);
                pendingQueue.clear();
                disarmPlan();
                return;
            }

            if (activePlan.tickDelay > 0) {
                if (delayCounter > 0) {
                    delayCounter--;
                    return;
                }
                executeOneSwap(client, pendingQueue.pollFirst());
                delayCounter = activePlan.tickDelay - 1;
            } else {
                // Instant Burst mode: execute entire queue in a single client tick
                while (!pendingQueue.isEmpty()) {
                    executeOneSwap(client, pendingQueue.pollFirst());
                }
            }

            if (pendingQueue.isEmpty()) {
                client.player.sendMessage(Text.literal("[SlotGuard] Relog loadout applied."), true);
                disarmPlan();
            }
        } catch (Throwable t) {
            LOGGER.error("[SlotGuard] Error executing swap queue; disarming to prevent loop", t);
            pendingQueue.clear();
            disarmPlan();
        }
    }

    private void executeOneSwap(MinecraftClient client, SwapStep step) {
        if (step == null || client.player == null || client.interactionManager == null) return;
        if (step.fromInventoryIndex < 0 || step.fromInventoryIndex > 40) return;
        if (step.toInventoryIndex < 0 || step.toInventoryIndex > 40) return;

        PlayerScreenHandler handler = client.player.playerScreenHandler;
        if (handler == null) return;
        int syncId = handler.syncId;
        int fromC = SwapStep.toContainerSlot(step.fromInventoryIndex);
        int toC = SwapStep.toContainerSlot(step.toInventoryIndex);
        if (fromC < 0 || toC < 0 || fromC == toC) return;

        if (activePlan != null && activePlan.verifyItemIds) {
            String actualFrom = Registries.ITEM.getId(client.player.getInventory().getStack(step.fromInventoryIndex).getItem()).toString();
            String actualTo = Registries.ITEM.getId(client.player.getInventory().getStack(step.toInventoryIndex).getItem()).toString();
            boolean fromMismatch = step.expectedFromItemId != null && !step.expectedFromItemId.equals(actualFrom);
            boolean toMismatch = step.expectedToItemId != null && !step.expectedToItemId.equals(actualTo);
            if (fromMismatch || toMismatch) {
                LOGGER.warn("[SlotGuard] Skipping swap {}<->{} due to item ID mismatch (expected {}/{}, got {}/{})",
                    step.fromInventoryIndex, step.toInventoryIndex,
                    step.expectedFromItemId, step.expectedToItemId, actualFrom, actualTo);
                return;
            }
        }

        // Prefer single-packet SWAP when either endpoint is a hotbar slot (container 36..44)
        if (toC >= 36 && toC <= 44) {
            client.interactionManager.clickSlot(syncId, fromC, toC - 36, SlotActionType.SWAP, client.player);
        } else if (fromC >= 36 && fromC <= 44) {
            client.interactionManager.clickSlot(syncId, toC, fromC - 36, SlotActionType.SWAP, client.player);
        } else {
            // 3-click PICKUP exchange: pick from -> place/swap at to -> drop old to back into from
            client.interactionManager.clickSlot(syncId, fromC, 0, SlotActionType.PICKUP, client.player);
            client.interactionManager.clickSlot(syncId, toC, 0, SlotActionType.PICKUP, client.player);
            if (!handler.getCursorStack().isEmpty()) {
                client.interactionManager.clickSlot(syncId, fromC, 0, SlotActionType.PICKUP, client.player);
            }
        }
    }

    public static LogoffSnapshot captureSnapshot(MinecraftClient client, ClientPlayerEntity player, ClientWorld world) {
        LogoffSnapshot snap = new LogoffSnapshot();
        snap.timestampEpochMs = System.currentTimeMillis();
        snap.serverAddress = (client.getCurrentServerEntry() != null)
            ? client.getCurrentServerEntry().address
            : "Singleplayer";
        snap.dimension = world.getRegistryKey().getValue().toString();
        snap.x = Math.round(player.getX() * 100.0) / 100.0;
        snap.y = Math.round(player.getY() * 100.0) / 100.0;
        snap.z = Math.round(player.getZ() * 100.0) / 100.0;
        snap.yaw = Math.round(player.getYaw() * 10.0f) / 10.0f;
        snap.pitch = Math.round(player.getPitch() * 10.0f) / 10.0f;
        snap.health = player.getHealth();
        snap.maxHealth = player.getMaxHealth();
        snap.absorption = player.getAbsorptionAmount();
        snap.foodLevel = player.getHungerManager().getFoodLevel();
        snap.saturation = player.getHungerManager().getSaturationLevel();
        snap.airBubbles = Math.max(0, (int) Math.ceil((player.getAir() / (double) Math.max(1, player.getMaxAir())) * 10.0));
        snap.xpLevel = player.experienceLevel;
        snap.fallDistanceBlocks = Math.round(player.fallDistance * 10.0f) / 10.0f;
        snap.onFireSeconds = Math.max(0.0, Math.round((player.getFireTicks() / 20.0) * 10.0) / 10.0);
        snap.inLava = player.isInLava();
        snap.isGliding = player.isGliding(); // Yarn 1.21.11 signature

        PlayerInventory inv = player.getInventory();
        for (int i = 0; i <= 40; i++) {
            ItemStack stack = inv.getStack(i);
            if (stack.isEmpty()) {
                snap.slots.add(new SlotEntry(i, "minecraft:air", "", 0, 0, 0, false));
            } else {
                String id = Registries.ITEM.getId(stack.getItem()).toString();
                snap.slots.add(new SlotEntry(
                    i,
                    id,
                    stack.getName().getString(),
                    stack.getCount(),
                    stack.getDamage(),
                    stack.getMaxDamage(),
                    stack.hasEnchantments()
                ));
            }
        }

        for (StatusEffectInstance inst : player.getStatusEffects()) {
            EffectEntry ee = new EffectEntry();
            ee.id = inst.getEffectType().getIdAsString();
            ee.name = inst.getEffectType().value().getName().getString();
            ee.amplifier = inst.getAmplifier();
            ee.durationTicks = inst.getDuration();
            ee.durationSeconds = Math.max(0, inst.getDuration() / 20);
            ee.beneficial = inst.getEffectType().value().getCategory() == StatusEffectCategory.BENEFICIAL;
            snap.effects.add(ee);
        }

        for (Entity entity : world.getEntities()) {
            if (entity == player || !(entity instanceof LivingEntity living)) continue;
            double dist = player.distanceTo(entity);
            if (dist > 32.0) continue;

            EntityEntry ent = new EntityEntry();
            ent.uuid = entity.getUuidAsString();
            ent.name = entity.getName().getString();
            ent.entityId = Registries.ENTITY_TYPE.getId(entity.getType()).toString();
            ent.type = (entity instanceof PlayerEntity) ? "player" : (entity instanceof HostileEntity ? "hostile" : "passive");
            ent.x = Math.round(entity.getX() * 10.0) / 10.0;
            ent.y = Math.round(entity.getY() * 10.0) / 10.0;
            ent.z = Math.round(entity.getZ() * 10.0) / 10.0;
            ent.distance = Math.round(dist * 10.0) / 10.0;
            double dx = entity.getX() - player.getX();
            double dz = entity.getZ() - player.getZ();
            ent.direction = SwapPlanner.compassDirection(dx, dz);
            ent.relativeBearing = SwapPlanner.relativeBearing(dx, dz, player.getYaw());
            ent.health = living.getHealth();
            ent.maxHealth = living.getMaxHealth();
            ent.absorption = living.getAbsorptionAmount();

            ItemStack main = living.getMainHandStack();
            ItemStack off = living.getOffHandStack();
            ent.mainHandItem = main.isEmpty() ? "" : main.getName().getString();
            ent.offHandItem = off.isEmpty() ? "" : off.getName().getString();

            addArmor(ent, "HEAD", living.getEquippedStack(EquipmentSlot.HEAD));
            addArmor(ent, "CHEST", living.getEquippedStack(EquipmentSlot.CHEST));
            addArmor(ent, "LEGS", living.getEquippedStack(EquipmentSlot.LEGS));
            addArmor(ent, "FEET", living.getEquippedStack(EquipmentSlot.FEET));

            snap.nearbyEntities.add(ent);
        }

        snap.nearbyEntities.sort(Comparator.comparingDouble(e -> e.distance));
        return snap;
    }

    private static void addArmor(EntityEntry ent, String slotName, ItemStack stack) {
        if (stack == null || stack.isEmpty()) return;
        ArmorEntry a = new ArmorEntry();
        a.slot = slotName;
        a.itemId = Registries.ITEM.getId(stack.getItem()).toString();
        a.displayName = stack.getName().getString();
        a.durabilityPercent = stack.getMaxDamage() > 0
            ? Math.max(0, Math.round((1.0f - (stack.getDamage() / (float) stack.getMaxDamage())) * 100.0f))
            : 100;
        ent.armor.add(a);
    }

    public static void ensureConfigDir() {
        try {
            Files.createDirectories(CONFIG_DIR);
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to create config dir", e);
        }
    }

    public static void saveSnapshot(LogoffSnapshot snapshot) {
        ensureConfigDir();
        try {
            Files.writeString(SNAPSHOT_FILE, GSON.toJson(snapshot), StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to save last_logoff.json", e);
        }
    }

    public static LogoffSnapshot loadSnapshot() {
        try {
            if (!Files.exists(SNAPSHOT_FILE)) return null;
            return GSON.fromJson(Files.readString(SNAPSHOT_FILE, StandardCharsets.UTF_8), LogoffSnapshot.class);
        } catch (Exception e) {
            LOGGER.error("[SlotGuard] Failed to load last_logoff.json", e);
            return null;
        }
    }

    public static void savePlan(ReorderPlan plan) {
        ensureConfigDir();
        try {
            Files.writeString(PLAN_FILE, GSON.toJson(plan), StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to save slotguard_plan.json", e);
        }
    }

    public static ReorderPlan loadPlan() {
        try {
            if (!Files.exists(PLAN_FILE)) return null;
            return GSON.fromJson(Files.readString(PLAN_FILE, StandardCharsets.UTF_8), ReorderPlan.class);
        } catch (Exception e) {
            LOGGER.error("[SlotGuard] Failed to load slotguard_plan.json", e);
            return null;
        }
    }

    public static void disarmPlan() {
        ReorderPlan plan = loadPlan();
        if (plan != null) {
            plan.armed = false;
            savePlan(plan);
        }
        activePlan = null;
    }

    public static ModSettings loadSettings() {
        try {
            if (!Files.exists(SETTINGS_FILE)) {
                ModSettings defaults = new ModSettings();
                Files.writeString(SETTINGS_FILE, GSON.toJson(defaults), StandardCharsets.UTF_8);
                return defaults;
            }
            ModSettings loaded = GSON.fromJson(Files.readString(SETTINGS_FILE, StandardCharsets.UTF_8), ModSettings.class);
            return loaded != null ? loaded : new ModSettings();
        } catch (Exception e) {
            return new ModSettings();
        }
    }

    public static ModSettings getSettings() {
        return settings;
    }

    public static void saveSettings(ModSettings updated) {
        settings = updated;
        ensureConfigDir();
        try {
            Files.writeString(SETTINGS_FILE, GSON.toJson(updated), StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to save settings.json", e);
        }
    }
}
`;

  const screenJava = `package net.slotguard;

import net.minecraft.client.gui.Click;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.Items;
import net.minecraft.registry.Registries;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import net.slotguard.SnapshotModels.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Title-screen overlay showing the exact last log-off inventory, physical hazard states,
 * active effects, nearby players/mobs with armor durability %, and cycle-minimized
 * swap planning controls.
 */
public class LogoffSnapshotScreen extends Screen {
    private static final int SLOT_SIZE = 20;
    private static final int[] ARMOR_ORDER = {39, 38, 37, 36}; // Head, Chest, Legs, Feet

    private final Screen parent;
    private LogoffSnapshot snapshot;
    private List<SlotEntry> baselineSlots = new ArrayList<>();
    private List<SlotEntry> draftSlots = new ArrayList<>();
    private List<SwapStep> computedSwaps = new ArrayList<>();

    private int selectedSlot = -1;
    private int tickDelay = 0;
    private float abortIfHpBelow = 0.0f;
    private boolean verifyItemIds = true;
    private String entityFilter = "ALL"; // ALL | PLAYERS | MOBS
    private String statusMessage = "";

    private int gridOriginX;
    private int gridOriginY;

    public LogoffSnapshotScreen(Screen parent) {
        super(Text.literal("SlotGuard — Log-Off Inventory & Relog Intel"));
        this.parent = parent;
        this.snapshot = SlotGuardClientMod.loadSnapshot();
        ModSettings cfg = SlotGuardClientMod.getSettings();
        this.tickDelay = cfg.defaultTickDelay;
        this.abortIfHpBelow = cfg.defaultAbortIfHpBelow;
        this.verifyItemIds = cfg.verifyItemIds;

        if (snapshot != null) {
            baselineSlots = SwapPlanner.normalizeSlots(snapshot.slots);
            draftSlots = new ArrayList<>();
            for (SlotEntry e : baselineSlots) draftSlots.add(e.copyWithIndex(e.index));
        }

        ReorderPlan existing = SlotGuardClientMod.loadPlan();
        if (existing != null) {
            this.tickDelay = existing.tickDelay;
            this.abortIfHpBelow = existing.abortIfHpBelow;
            this.verifyItemIds = existing.verifyItemIds;
        }
    }

    private ButtonWidget armButton;
    private Text pendingTooltip = null;
    private int pendingTooltipX = 0;
    private int pendingTooltipY = 0;

    @Override
    protected void init() {
        clearChildren();
        gridOriginX = 24;
        gridOriginY = 92;

        boolean compact = this.width < 580;
        int row1Y = compact ? this.height - 50 : this.height - 28;
        int row2Y = this.height - 26;

        addDrawableChild(ButtonWidget.builder(Text.literal("Escape Sort"), b -> {
            if (snapshot == null) return;
            draftSlots = SwapPlanner.buildEscapeSort(draftSlots);
            recomputePlan();
            statusMessage = "Applied Escape Sort (" + computedSwaps.size() + " swaps)";
        }).dimensions(24, row1Y, 82, 20).build());

        armButton = addDrawableChild(ButtonWidget.builder(Text.literal("Arm (" + computedSwaps.size() + ")"), b -> {
            if (snapshot == null) return;
            ReorderPlan plan = new ReorderPlan();
            plan.armed = !computedSwaps.isEmpty();
            plan.createdAtEpochMs = System.currentTimeMillis();
            plan.sourceLabel = "TitleScreen";
            plan.tickDelay = tickDelay;
            plan.joinWarmupTicks = 2;
            plan.abortIfHpBelow = abortIfHpBelow;
            plan.verifyItemIds = verifyItemIds;
            plan.swaps = new ArrayList<>(computedSwaps);
            SlotGuardClientMod.savePlan(plan);
            statusMessage = plan.armed ? "Armed " + computedSwaps.size() + " swaps for next join" : "Plan cleared";
        }).dimensions(110, row1Y, 70, 20).build());

        addDrawableChild(ButtonWidget.builder(Text.literal("Clear"), b -> {
            if (snapshot == null) return;
            draftSlots.clear();
            for (SlotEntry e : baselineSlots) draftSlots.add(e.copyWithIndex(e.index));
            selectedSlot = -1;
            recomputePlan();
            SlotGuardClientMod.disarmPlan();
            statusMessage = "Reset draft queue";
        }).dimensions(184, row1Y, 50, 20).build());

        int cfgStartX = compact ? 24 : 238;
        int cfgY = compact ? row2Y : row1Y;

        addDrawableChild(ButtonWidget.builder(Text.literal("Speed: " + speedLabel()), b -> {
            tickDelay = (tickDelay + 1) % 3;
            b.setMessage(Text.literal("Speed: " + speedLabel()));
        }).dimensions(cfgStartX, cfgY, 92, 20).build());

        addDrawableChild(ButtonWidget.builder(Text.literal("Abort: " + abortLabel()), b -> {
            abortIfHpBelow = abortIfHpBelow == 0.0f ? 4.0f : (abortIfHpBelow == 4.0f ? 8.0f : (abortIfHpBelow == 8.0f ? 12.0f : 0.0f));
            b.setMessage(Text.literal("Abort: " + abortLabel()));
        }).dimensions(cfgStartX + 96, cfgY, 82, 20).build());

        addDrawableChild(ButtonWidget.builder(Text.literal("Verify: " + (verifyItemIds ? "ON" : "OFF")), b -> {
            verifyItemIds = !verifyItemIds;
            b.setMessage(Text.literal("Verify: " + (verifyItemIds ? "ON" : "OFF")));
        }).dimensions(cfgStartX + 182, cfgY, 74, 20).build());

        addDrawableChild(ButtonWidget.builder(Text.literal("Done"), b -> close())
            .dimensions(this.width - 72, row2Y, 48, 20).build());

        // Top utility row
        if (snapshot != null) {
            addDrawableChild(ButtonWidget.builder(Text.literal("Copy Coords"), b -> {
                if (this.client != null && this.client.keyboard != null) {
                    String coords = String.format(Locale.US, "%.1f %.1f %.1f (%s)", snapshot.x, snapshot.y, snapshot.z, safeStr(snapshot.dimension, "overworld"));
                    this.client.keyboard.setClipboard(coords);
                    statusMessage = "Copied: " + coords;
                }
            }).dimensions(this.width - 102, 16, 78, 18).build());

            int filterX = gridOriginX + 220;
            addDrawableChild(ButtonWidget.builder(Text.literal("All"), b -> { entityFilter = "ALL"; })
                .dimensions(filterX, 70, 38, 16).build());
            addDrawableChild(ButtonWidget.builder(Text.literal("Players"), b -> { entityFilter = "PLAYERS"; })
                .dimensions(filterX + 42, 70, 52, 16).build());
            addDrawableChild(ButtonWidget.builder(Text.literal("Mobs"), b -> { entityFilter = "MOBS"; })
                .dimensions(filterX + 98, 70, 42, 16).build());
        }
    }

    private String safeStr(String s, String fallback) {
        return (s == null || s.isEmpty()) ? fallback : s;
    }

    private String speedLabel() {
        return switch (tickDelay) {
            case 0 -> "0t Burst";
            case 1 -> "1t Bal";
            default -> "2t Safe";
        };
    }

    private String abortLabel() {
        return abortIfHpBelow <= 0.0f ? "Off" : String.format(Locale.US, "%.0fHP", abortIfHpBelow);
    }

    private void recomputePlan() {
        computedSwaps = SwapPlanner.computeSwapPlan(baselineSlots, draftSlots);
        if (armButton != null) {
            armButton.setMessage(Text.literal("Arm (" + computedSwaps.size() + ")"));
        }
    }

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        // Solid translucent scrim instead of renderBackground() to avoid MC 1.21.11 "Can only blur once per frame" crash
        ctx.fill(0, 0, this.width, this.height, 0xC8090D13);
        ctx.fill(12, 10, this.width - 12, this.height - 8, 0xE610151E);

        pendingTooltip = null;
        ctx.drawTextWithShadow(this.textRenderer, "SlotGuard — Last Log-Off Snapshot", 24, 18, 0xFF10B981);

        if (snapshot == null) {
            ctx.drawTextWithShadow(this.textRenderer, "No log-off snapshot captured yet. Join a world and disconnect first.", 24, 52, 0xFFCBD5E1);
            super.render(ctx, mouseX, mouseY, delta);
            return;
        }

        // Vitals & coords telemetry
        String dim = safeStr(snapshot.dimension, "minecraft:overworld").replace("minecraft:", "");
        String coordLine = String.format(Locale.US, "%s  ·  X %.1f  Y %.1f  Z %.1f  ·  Yaw %.0f Pitch %.0f",
            dim, snapshot.x, snapshot.y, snapshot.z, snapshot.yaw, snapshot.pitch);
        String vitalLine = String.format(Locale.US, "HP %.1f/%.0f (+%.1f abs)  ·  Food %d (%.1f sat)  ·  Air %d/10  ·  XP %d",
            snapshot.health, snapshot.maxHealth, snapshot.absorption, snapshot.foodLevel, snapshot.saturation, snapshot.airBubbles, snapshot.xpLevel);
        ctx.drawTextWithShadow(this.textRenderer, coordLine, 24, 34, 0xFFE6EDF3);
        ctx.drawTextWithShadow(this.textRenderer, vitalLine, 24, 46, 0xFFCBD5E1);

        // Hazards line
        List<String> hazards = new ArrayList<>();
        if (snapshot.inLava) hazards.add("IN LAVA");
        if (snapshot.onFireSeconds > 0) hazards.add(String.format(Locale.US, "FIRE %.1fs", snapshot.onFireSeconds));
        if (snapshot.fallDistanceBlocks > 2.0f) hazards.add(String.format(Locale.US, "FALL %.1fm", snapshot.fallDistanceBlocks));
        if (snapshot.isGliding) hazards.add("ELYTRA GLIDING");
        String hazardText = hazards.isEmpty() ? "Hazards: None active" : "Hazards: " + String.join("  ·  ", hazards);
        int hazardColor = hazards.isEmpty() ? 0xFF94A3B8 : (snapshot.inLava ? 0xFFEF4444 : 0xFFF59E0B);
        ctx.drawTextWithShadow(this.textRenderer, hazardText, 24, 58, hazardColor);

        if (!statusMessage.isEmpty()) {
            ctx.drawTextWithShadow(this.textRenderer, statusMessage, 24, 72, 0xFF34D399);
        }

        // Render Armor (39..36) + Offhand (40)
        for (int i = 0; i < ARMOR_ORDER.length; i++) {
            drawSlotCell(ctx, ARMOR_ORDER[i], gridOriginX + i * SLOT_SIZE, gridOriginY, mouseX, mouseY);
        }
        drawSlotCell(ctx, 40, gridOriginX + 5 * SLOT_SIZE, gridOriginY, mouseX, mouseY);

        // Main Inventory (9..35)
        int mainY = gridOriginY + 26;
        for (int row = 0; row < 3; row++) {
            for (int col = 0; col < 9; col++) {
                drawSlotCell(ctx, 9 + row * 9 + col, gridOriginX + col * SLOT_SIZE, mainY + row * SLOT_SIZE, mouseX, mouseY);
            }
        }

        // Hotbar (0..8)
        int hotbarY = mainY + 66;
        for (int col = 0; col < 9; col++) {
            drawSlotCell(ctx, col, gridOriginX + col * SLOT_SIZE, hotbarY, mouseX, mouseY);
        }

        // Right Panel: Entities + Effects
        int panelX = gridOriginX + 220;
        int cy = 94;
        ctx.drawTextWithShadow(this.textRenderer, "Nearby Threats (32m) — " + entityFilter, panelX, cy, 0xFF94A3B8);
        cy += 12;

        List<EntityEntry> entities = snapshot.nearbyEntities != null ? snapshot.nearbyEntities : List.of();
        int shownEntities = 0;
        for (EntityEntry ent : entities) {
            if (ent == null) continue;
            String entType = safeStr(ent.type, "passive");
            if ("PLAYERS".equals(entityFilter) && !"player".equals(entType)) continue;
            if ("MOBS".equals(entityFilter) && "player".equals(entType)) continue;
            if (shownEntities >= 5) break;

            int color = "player".equals(entType) ? 0xFFF87171 : ("hostile".equals(entType) ? 0xFFFBBF24 : 0xFF94A3B8);
            String line = String.format(Locale.US, "%s · %.1fm %s (%s) · %.0f/%.0f HP",
                safeStr(ent.name, "Entity"), ent.distance, safeStr(ent.direction, "?"), safeStr(ent.relativeBearing, "?"), ent.health, ent.maxHealth);
            ctx.drawTextWithShadow(this.textRenderer, line, panelX, cy, color);
            cy += 10;

            List<ArmorEntry> armor = ent.armor != null ? ent.armor : List.of();
            String mainItem = safeStr(ent.mainHandItem, "");
            if (!armor.isEmpty() || !mainItem.isEmpty()) {
                StringBuilder gear = new StringBuilder();
                if (!mainItem.isEmpty()) gear.append("Hand: ").append(mainItem);
                for (ArmorEntry a : armor) {
                    if (a == null || a.slot == null || a.slot.isEmpty()) continue;
                    if (gear.length() > 0) gear.append(" · ");
                    gear.append(a.slot.charAt(0)).append(":").append(a.durabilityPercent).append("%");
                }
                if (gear.length() > 0) {
                    ctx.drawTextWithShadow(this.textRenderer, gear.toString(), panelX + 6, cy, 0xFF64748B);
                    cy += 10;
                }
            }
            shownEntities++;
        }

        if (shownEntities == 0) {
            ctx.drawTextWithShadow(this.textRenderer, "No matching entities within 32 blocks.", panelX, cy, 0xFF64748B);
            cy += 12;
        }

        cy += 8;
        ctx.drawTextWithShadow(this.textRenderer, "Active Effects", panelX, cy, 0xFF94A3B8);
        cy += 12;
        List<EffectEntry> effects = snapshot.effects != null ? snapshot.effects : List.of();
        if (effects.isEmpty()) {
            ctx.drawTextWithShadow(this.textRenderer, "None", panelX, cy, 0xFF64748B);
        } else {
            int shownFx = 0;
            for (EffectEntry fx : effects) {
                if (fx == null) continue;
                if (shownFx >= 5) break;
                int fxColor = fx.beneficial ? 0xFF34D399 : 0xFFF87171;
                String fxLine = String.format(Locale.US, "%s %d (%ds)", safeStr(fx.name, "Effect"), fx.amplifier + 1, fx.durationSeconds);
                ctx.drawTextWithShadow(this.textRenderer, fxLine, panelX, cy, fxColor);
                cy += 10;
                shownFx++;
            }
        }

        super.render(ctx, mouseX, mouseY, delta);

        // Render single deferred tooltip on top of widgets
        if (pendingTooltip != null) {
            ctx.drawTooltip(this.textRenderer, pendingTooltip, pendingTooltipX, pendingTooltipY);
        }
    }

    private void drawSlotCell(DrawContext ctx, int slotIndex, int x, int y, int mouseX, int mouseY) {
        if (slotIndex < 0 || slotIndex >= draftSlots.size()) return;
        boolean isSelected = slotIndex == selectedSlot;
        boolean hovered = mouseX >= x && mouseX < x + SLOT_SIZE && mouseY >= y && mouseY < y + SLOT_SIZE;
        int bg = isSelected ? 0xFF065F46 : (hovered ? 0xFF283548 : 0xFF1A2230);
        int border = isSelected ? 0xFF10B981 : 0xFF334155;
        ctx.fill(x, y, x + SLOT_SIZE - 1, y + SLOT_SIZE - 1, bg);
        ctx.drawStrokedRectangle(x, y, SLOT_SIZE - 1, SLOT_SIZE - 1, border);

        SlotEntry entry = draftSlots.get(slotIndex);
        if (entry != null && !entry.isEmpty()) {
            ItemStack stack = toItemStack(entry);
            if (!stack.isEmpty()) {
                ctx.drawItem(stack, x + 2, y + 2);
                ctx.drawStackOverlay(this.textRenderer, stack, x + 2, y + 2);
            }
            if (hovered) {
                pendingTooltip = Text.literal(
                    safeStr(entry.displayName, safeStr(entry.itemId, "Unknown"))
                        + " x" + entry.count + " [Slot " + slotIndex + "]"
                );
                pendingTooltipX = mouseX;
                pendingTooltipY = mouseY;
            }
        }
    }

    private ItemStack toItemStack(SlotEntry entry) {
        try {
            if (entry == null || entry.itemId == null) return ItemStack.EMPTY;
            Identifier id = Identifier.tryParse(entry.itemId);
            Item item = (id != null && Registries.ITEM.containsId(id)) ? Registries.ITEM.get(id) : Items.BARRIER;
            ItemStack stack = new ItemStack(item, Math.max(1, Math.min(99, entry.count)));
            if (stack.isDamageable() && entry.maxDamage > 0 && entry.damage > 0) {
                stack.setDamage(Math.min(entry.damage, stack.getMaxDamage()));
            }
            return stack;
        } catch (Throwable t) {
            return ItemStack.EMPTY;
        }
    }

    @Override
    public boolean mouseClicked(Click click, boolean doubled) {
        if (click.button() == 0 && snapshot != null) {
            int hit = findSlotAt((int) click.x(), (int) click.y());
            if (hit != -1) {
                if (selectedSlot == -1) {
                    selectedSlot = hit;
                } else if (selectedSlot == hit) {
                    selectedSlot = -1;
                } else {
                    SlotEntry a = draftSlots.get(selectedSlot);
                    SlotEntry b = draftSlots.get(hit);
                    draftSlots.set(selectedSlot, b.copyWithIndex(selectedSlot));
                    draftSlots.set(hit, a.copyWithIndex(hit));
                    selectedSlot = -1;
                    recomputePlan();
                    statusMessage = "Queued " + computedSwaps.size() + " minimal swap(s)";
                }
                return true;
            }
        }
        return super.mouseClicked(click, doubled);
    }

    private int findSlotAt(int mx, int my) {
        for (int i = 0; i < ARMOR_ORDER.length; i++) {
            if (inCell(mx, my, gridOriginX + i * SLOT_SIZE, gridOriginY)) return ARMOR_ORDER[i];
        }
        if (inCell(mx, my, gridOriginX + 5 * SLOT_SIZE, gridOriginY)) return 40;
        int mainY = gridOriginY + 26;
        for (int row = 0; row < 3; row++) {
            for (int col = 0; col < 9; col++) {
                if (inCell(mx, my, gridOriginX + col * SLOT_SIZE, mainY + row * SLOT_SIZE)) {
                    return 9 + row * 9 + col;
                }
            }
        }
        int hotbarY = mainY + 66;
        for (int col = 0; col < 9; col++) {
            if (inCell(mx, my, gridOriginX + col * SLOT_SIZE, hotbarY)) return col;
        }
        return -1;
    }

    private boolean inCell(int mx, int my, int x, int y) {
        return mx >= x && mx < x + SLOT_SIZE - 1 && my >= y && my < y + SLOT_SIZE - 1;
    }

    @Override
    public void close() {
        if (this.client != null) {
            this.client.setScreen(parent);
        }
    }
}
`;

  const readmeMd = `# SlotGuard (Fabric 1.21.11 Client Mod)

Client-side Minecraft **1.21.11** Fabric mod that captures your exact inventory and **Relog Intel** on disconnect, exposes it directly from the Title Screen, and executes a **cycle-minimized** queue of slot swaps on server join.

## Stack & Versions
- Minecraft: \`1.21.11\`
- Yarn Mappings: \`1.21.11+build.6\`
- Fabric Loader: \`0.20.1\` (\`>=0.18.0\`)
- Fabric API: \`0.141.7+1.21.11\`
- Fabric Loom: \`1.15.5\`
- Java: \`21\`
- Gradle: \`9.2.1\`

## Build & Release
Push this directory (${workDir === '.' ? 'at repository root' : 'under `fabric-mod/`'}) along with \`.github/workflows/release-fabric-mod.yml\`, then push a version tag:

\`\`\`bash
git add .
git commit -m "feat: SlotGuard Fabric 1.21.11 v${cleanVersion}"
git tag v${cleanVersion}
git push origin HEAD --tags
\`\`\`

The hardened workflow builds with Temurin JDK 21 + Gradle 9.2.1, stages **only the remapped runtime JAR** (excluding \`-sources.jar\`, \`-dev.jar\`, and \`-javadoc.jar\`), generates \`SHA256SUMS.txt\`, and publishes the GitHub Release.

## Runtime Files (\`.minecraft/config/slotguard/\`)
- \`last_logoff.json\` — Automatically written on disconnect with full inventory, vitals, hazards, active effects, and nearby entities within 32 blocks.
- \`slotguard_plan.json\` — Armed v2 swap plan executed automatically after \`joinWarmupTicks\` (default \`2\`).
- \`settings.json\` — Title screen button anchor (\`TOP_LEFT\`, \`TOP_RIGHT\`, \`BOTTOM_LEFT\`) and default safety guards.
`;

  return [
    {
      path: '.github/workflows/release-fabric-mod.yml',
      label: 'release-fabric-mod.yml',
      language: 'yaml',
      category: 'workflow',
      summary: 'Hardened GitHub Actions release workflow uploading only the remapped runtime JAR + SHA256 checksums.',
      content: workflowYaml,
    },
    {
      path: prefixPath(layout, 'gradle.properties'),
      label: 'gradle.properties',
      language: 'properties',
      category: 'build',
      summary: 'Pinned MC 1.21.11, Yarn 1.21.11+build.6, Loader 0.20.1, Fabric API 0.141.7+1.21.11, and mod version.',
      content: gradleProperties,
    },
    {
      path: prefixPath(layout, 'settings.gradle'),
      label: 'settings.gradle',
      language: 'gradle',
      category: 'build',
      summary: 'Configures the Fabric Maven repository and root project name slotguard-fabric.',
      content: settingsGradle,
    },
    {
      path: prefixPath(layout, 'build.gradle'),
      label: 'build.gradle',
      language: 'gradle',
      category: 'build',
      summary: 'Fabric Loom 1.15.5 build targeting Java 21 with sources JAR enabled.',
      content: buildGradle,
    },
    {
      path: prefixPath(layout, 'src/main/resources/fabric.mod.json'),
      label: 'fabric.mod.json',
      language: 'json',
      category: 'resources',
      summary: 'Client-only Fabric mod manifest registering net.slotguard.SlotGuardClientMod.',
      content: fabricModJson,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SnapshotModels.java'),
      label: 'SnapshotModels.java',
      language: 'java',
      category: 'java',
      summary: 'Schema v2 POJOs (SlotEntry, EffectEntry, EntityEntry, LogoffSnapshot, SwapStep, ReorderPlan, ModSettings) and PlayerScreenHandler mapping.',
      content: snapshotModelsJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SwapPlanner.java'),
      label: 'SwapPlanner.java',
      language: 'java',
      category: 'java',
      summary: 'Deterministic cycle-minimizing swap solver, Escape Sort layout generator, and compass/relative bearing math.',
      content: swapPlannerJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SlotGuardClientMod.java'),
      label: 'SlotGuardClientMod.java',
      language: 'java',
      category: 'java',
      summary: 'TitleScreen button injection, full Relog Intel disconnect capture, low-HP abort guard, item ID verification, and SWAP/PICKUP execution.',
      content: clientModJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/LogoffSnapshotScreen.java'),
      label: 'LogoffSnapshotScreen.java',
      language: 'java',
      category: 'java',
      summary: 'Interactive GUI screen with real item icons, hazards, entity filters, compass bearings, copy coords, tick delay & safety guard toggles.',
      content: screenJava,
    },
    {
      path: 'README.md',
      label: 'README.md',
      language: 'markdown',
      category: 'docs',
      summary: 'Build, release tagging, and runtime config file reference.',
      content: readmeMd,
    },
  ];
}
