package net.slotguard;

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
