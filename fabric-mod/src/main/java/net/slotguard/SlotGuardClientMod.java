package net.slotguard;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.tooltip.Tooltip;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.server.integrated.IntegratedServer;
import net.minecraft.text.Text;
import net.minecraft.util.Identifier;
import net.minecraft.util.WorldSavePath;
import net.slotguard.SnapshotModels.*;
import org.lwjgl.glfw.GLFW;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class SlotGuardClientMod implements ClientModInitializer {
    public static final String MOD_ID = "slotguard";
    public static final Logger LOGGER = LoggerFactory.getLogger(MOD_ID);

    public static final Path CONFIG_DIR = FabricLoader.getInstance().getConfigDir().resolve(MOD_ID);
    private static final Path SETTINGS_FILE = CONFIG_DIR.resolve("settings.json");

    /** Ticks after joining before conditional presets look at the player's state. */
    private static final int CONDITION_DELAY_TICKS = 20;

    private static final ProfileStore STORE = new ProfileStore(CONFIG_DIR);
    private static final SwapExecutor EXECUTOR = new SwapExecutor();
    private static final ExecutorService AUTOSAVER = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "SlotGuard autosave");
        t.setDaemon(true);
        return t;
    });

    private static ModSettings settings = new ModSettings();

    // Current session. The key is resolved on join because it may be unavailable while disconnecting.
    private static String sessionKey;
    private static String sessionName;
    private static LogoffSnapshot lastCapture;
    private static LogoffSnapshot previousLogoff;
    private static int sessionTicks;
    private static boolean conditionsPending;

    private static KeyBinding stopKey;
    private static KeyBinding undoKey;

    @Override
    public void onInitializeClient() {
        settings = loadSettings();
        STORE.migrateLegacySnapshot(settings.historyLimit);
        int recovered = STORE.recoverAutosaves(settings.historyLimit);
        if (recovered > 0) LOGGER.info("[SlotGuard] Recovered {} snapshot(s) after an unclean exit", recovered);

        KeyBinding.Category category = KeyBinding.Category.create(Identifier.of(MOD_ID, "main"));
        stopKey = KeyBindingHelper.registerKeyBinding(new KeyBinding("key.slotguard.stop", GLFW.GLFW_KEY_K, category));
        undoKey = KeyBindingHelper.registerKeyBinding(new KeyBinding("key.slotguard.undo", GLFW.GLFW_KEY_J, category));

        ScreenEvents.AFTER_INIT.register((client, screen, width, height) -> {
            if (screen instanceof TitleScreen) guard("add title button", () -> addTitleButton(client, screen, width, height));
        });
        ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> guard("join", () -> onJoin(client)));
        ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {
            guard("capture disconnect snapshot", () -> onDisconnect(client));
            EXECUTOR.reset();
            sessionKey = null;
            lastCapture = null;
            previousLogoff = null;
            conditionsPending = false;
        });
        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            try {
                onTick(client);
            } catch (Throwable t) {
                LOGGER.error("[SlotGuard] Tick failed; stopping the current plan", t);
                EXECUTOR.reset();
                conditionsPending = false;
            }
        });
    }

    /** SlotGuard must never take the game down with it. */
    private static void guard(String what, Runnable action) {
        try {
            action.run();
        } catch (Throwable t) {
            LOGGER.error("[SlotGuard] Failed to {}", what, t);
        }
    }

    private static void addTitleButton(MinecraftClient client, Screen screen, int width, int height) {
        STORE.importStudioPlan();
        int w = 96;
        int h = 20;
        boolean left = settings.titleButtonAnchor != null && settings.titleButtonAnchor.endsWith("LEFT");
        boolean bottom = settings.titleButtonAnchor != null && settings.titleButtonAnchor.startsWith("BOTTOM");
        int x = left ? settings.titleButtonOffsetX : Math.max(8, width - w - settings.titleButtonOffsetX);
        int y = bottom ? Math.max(8, height - h - 28) : settings.titleButtonOffsetY;
        boolean armed = STORE.anyArmed();
        Screens.getButtons(screen).add(ButtonWidget.builder(
                Text.literal(armed ? "Log-Off Inv *" : "Log-Off Inv"),
                b -> guard("open planner", () -> client.setScreen(new LogoffSnapshotScreen(screen))))
            .dimensions(x, y, w, h)
            .tooltip(Tooltip.of(Text.literal(armed
                ? "SlotGuard: a plan is armed for your next join"
                : "Plan your inventory before you rejoin")))
            .build());
    }

    private static void onJoin(MinecraftClient client) {
        EXECUTOR.reset();
        sessionTicks = 0;
        lastCapture = null;
        resolveSession(client);
        STORE.importStudioPlan();
        previousLogoff = STORE.latest(sessionKey);
        conditionsPending = false;
        if (sessionKey == null || settings.disabledProfiles.contains(sessionKey)) return;

        ReorderPlan plan = STORE.loadPlan(sessionKey);
        if (ProfileStore.isArmed(plan)) {
            String key = sessionKey;
            EXECUTOR.start(plan, "Loadout", settings.inventoryTimeoutTicks, () -> STORE.disarm(key));
        } else {
            conditionsPending = !settings.conditionalPresets.isEmpty();
        }
    }

    private static void resolveSession(MinecraftClient client) {
        IntegratedServer local = client.getServer();
        ServerInfo remote = client.getCurrentServerEntry();
        if (local != null) {
            Path folder = local.getSavePath(WorldSavePath.ROOT).toAbsolutePath().normalize().getFileName();
            sessionKey = ProfileStore.worldKey(folder.toString());
            sessionName = "Singleplayer: " + local.getSaveProperties().getLevelName();
        } else if (remote != null) {
            sessionKey = ProfileStore.serverKey(remote.address);
            sessionName = remote.address;
        } else {
            sessionKey = null;
            sessionName = null;
        }
    }

    private static void onDisconnect(MinecraftClient client) {
        if (sessionKey == null) return;
        LogoffSnapshot snap = client.player != null && client.world != null
            ? SnapshotCapture.capture(client.player, client.world, sessionKey, sessionName)
            : lastCapture;
        STORE.saveSnapshot(snap, settings.historyLimit);
    }

    private static void onTick(MinecraftClient client) {
        while (stopKey.wasPressed()) {
            conditionsPending = false;
            EXECUTOR.cancel(client);
        }
        while (undoKey.wasPressed()) EXECUTOR.undo(client);
        if (client.player == null || client.world == null || sessionKey == null) return;

        sessionTicks++;
        if (conditionsPending && sessionTicks >= CONDITION_DELAY_TICKS) runConditions(client);
        EXECUTOR.tick(client);

        int every = settings.autosaveSeconds * 20;
        // An empty inventory in the first seconds usually means it has not arrived yet
        if (every > 0 && sessionTicks % every == 0 && !(sessionTicks < 100 && client.player.getInventory().isEmpty())) {
            LogoffSnapshot snap = SnapshotCapture.capture(client.player, client.world, sessionKey, sessionName);
            lastCapture = snap;
            AUTOSAVER.execute(() -> STORE.saveAutosave(snap));
        }
    }

    private static void runConditions(MinecraftClient client) {
        if (client.player.getInventory().isEmpty()) {
            if (sessionTicks > CONDITION_DELAY_TICKS + settings.inventoryTimeoutTicks) conditionsPending = false;
            return;
        }
        conditionsPending = false;
        LogoffSnapshot now = SnapshotCapture.capture(client.player, client.world, sessionKey, sessionName);
        Preset preset = RelogAdvisor.conditionalPreset(settings, now, previousLogoff);
        if (preset == null) return;
        ReorderPlan plan = new ReorderPlan();
        plan.tickDelay = settings.defaultTickDelay;
        plan.abortIfHpBelow = settings.defaultAbortIfHpBelow;
        plan.verifyItemIds = settings.verifyItemIds;
        plan.joinWarmupTicks = 0;
        plan.swaps = SwapPlanner.computeSwapPlan(now.slots, SwapPlanner.applyRules(now.slots, preset.rules));
        if (!plan.swaps.isEmpty()) EXECUTOR.start(plan, preset.name, 0, () -> {});
    }

    private static ModSettings loadSettings() {
        ModSettings s = ProfileStore.read(SETTINGS_FILE, ModSettings.class);
        if (s == null) s = new ModSettings();
        if (s.disabledProfiles == null) s.disabledProfiles = new ArrayList<>();
        if (s.conditionalPresets == null) s.conditionalPresets = new LinkedHashMap<>();
        if (s.customPresets == null) s.customPresets = new ArrayList<>();
        if (s.schemaVersion < ModSettings.CURRENT_SCHEMA) {
            // Older versions wrote 0 (everything in one tick) as the default without ever offering a choice
            s.defaultTickDelay = Math.max(1, s.defaultTickDelay);
            s.schemaVersion = ModSettings.CURRENT_SCHEMA;
            ProfileStore.write(SETTINGS_FILE, s);
        }
        return s;
    }

    public static void saveSettings() {
        ProfileStore.write(SETTINGS_FILE, settings);
    }

    public static ModSettings settings() {
        return settings;
    }

    public static ProfileStore store() {
        return STORE;
    }

    public static SwapExecutor executor() {
        return EXECUTOR;
    }
}
