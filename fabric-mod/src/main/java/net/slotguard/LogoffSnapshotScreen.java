package net.slotguard;

import net.minecraft.client.gui.Click;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.tooltip.Tooltip;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.client.input.KeyInput;
import net.minecraft.component.DataComponentTypes;
import net.minecraft.component.type.EquippableComponent;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.Items;
import net.minecraft.registry.Registries;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.minecraft.util.Identifier;
import net.slotguard.SnapshotModels.*;
import org.lwjgl.glfw.GLFW;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;

/**
 * Title-screen planner. Laid out for the smallest GUI Minecraft allows (320x240 scaled pixels) and
 * widened from there: header, warning banner, inventory on the left, tabbed panel on the right, and
 * two button rows along the bottom.
 */
public class LogoffSnapshotScreen extends Screen {
    private enum Tab { THREATS, RADAR, EFFECTS, SWAPS }

    private enum Filter { ALL, PLAYERS, MOBS }

    private static final int CELL = 18;
    private static final int LEFT = 10;
    private static final int GRID_Y = 62;
    private static final int MAIN_Y = GRID_Y + CELL + 3;
    private static final int HOTBAR_Y = MAIN_Y + 3 * CELL + 3;
    private static final int PANEL_X = LEFT + 9 * CELL + 8;
    private static final int PANEL_Y = GRID_Y + 17;
    private static final int[] ARMOR_ORDER = {39, 38, 37, 36}; // Head, Chest, Legs, Feet
    private static final double RADAR_RANGE = 32.0;

    private static final int TEXT = 0xFFE6EDF3;
    private static final int MUTED = 0xFF94A3B8;
    private static final int GREEN = 0xFF34D399;
    private static final int AMBER = 0xFFFBBF24;
    private static final int RED = 0xFFF87171;

    private final Screen parent;
    private final ModSettings settings = SlotGuardClientMod.settings();
    private final ProfileStore store = SlotGuardClientMod.store();

    private final List<LogoffSnapshot> profiles;
    private int profileIndex = 0;
    /** Newest first; entry 0 is the snapshot being planned. */
    private List<LogoffSnapshot> history = List.of();
    private int historyIndex = 0;

    private LogoffSnapshot snapshot;
    private List<SlotEntry> baseline = List.of();
    private List<SlotEntry> draft = List.of();
    private List<SwapStep> swaps = List.of();
    private List<RelogAdvisor.Tip> tips = List.of();
    private ReorderPlan armed;
    private final Deque<List<SlotEntry>> undo = new ArrayDeque<>();
    private final Deque<List<SlotEntry>> redo = new ArrayDeque<>();

    private int presetIndex = 0;
    private Tab tab = Tab.THREATS;
    private Filter filter = Filter.ALL;
    private boolean showBefore = false;
    private int scroll = 0;
    private int contentHeight = 0;

    private int selected = -1;
    private int pressed = -1;
    private boolean dragging = false;
    private String status = "";
    private boolean statusIsError = false;
    private List<Text> tooltip;

    public LogoffSnapshotScreen(Screen parent) {
        super(Text.literal("SlotGuard"));
        this.parent = parent;
        this.profiles = store.latestPerProfile();
        loadProfile(0);
    }

    // ---- State ----

    private void loadProfile(int index) {
        if (profiles.isEmpty()) return;
        profileIndex = Math.floorMod(index, profiles.size());
        snapshot = profiles.get(profileIndex);
        history = store.history(snapshot.profileKey);
        historyIndex = 0;
        baseline = SwapPlanner.normalizeSlots(snapshot.slots);
        undo.clear();
        redo.clear();
        selected = -1;
        scroll = 0;
        showBefore = false;
        status = snapshot.recovered ? "Recovered after a crash" : "";

        ReorderPlan plan = store.loadPlan(snapshot.profileKey);
        armed = ProfileStore.isArmed(plan) ? plan : null;
        boolean current = armed != null
            && (armed.snapshotEpochMs == 0 || armed.snapshotEpochMs == snapshot.timestampEpochMs);
        draft = SwapPlanner.applySwaps(baseline, current ? armed.swaps : null);
        recompute();
    }

    private void recompute() {
        swaps = SwapPlanner.computeSwapPlan(baseline, draft);
        tips = RelogAdvisor.tips(viewed());
    }

    private void edit(List<SlotEntry> next, String message) {
        undo.push(draft);
        redo.clear();
        draft = next;
        selected = -1;
        showBefore = false;
        status = message;
        recompute();
        clearAndInit();
    }

    private void step(Deque<List<SlotEntry>> from, Deque<List<SlotEntry>> to) {
        if (from.isEmpty()) return;
        to.push(draft);
        draft = from.pop();
        selected = -1;
        status = "";
        recompute();
        clearAndInit();
    }

    /** The snapshot on display: the current one, or an older one while browsing history. */
    private LogoffSnapshot viewed() {
        return historyIndex > 0 && historyIndex < history.size() ? history.get(historyIndex) : snapshot;
    }

    private boolean editable() {
        return snapshot != null && historyIndex == 0 && !showBefore;
    }

    private List<SlotEntry> shownSlots() {
        if (historyIndex > 0) return SwapPlanner.normalizeSlots(viewed().slots);
        return showBefore ? baseline : draft;
    }

    private void trySwap(int a, int b) {
        if (a == b || !editable()) return;
        statusIsError = false;
        if (SwapPlanner.isBound(baseline, a) || SwapPlanner.isBound(baseline, b)) {
            status = "Cursed: it cannot be moved";
            statusIsError = true;
        } else if (!fits(draft.get(a), b) || !fits(draft.get(b), a)) {
            status = "It does not fit there";
            statusIsError = true;
        } else {
            List<SlotEntry> next = SwapPlanner.normalizeSlots(draft);
            SwapPlanner.swapInPlace(next, a, b);
            edit(next, "");
        }
        selected = -1;
    }

    private static boolean fits(SlotEntry entry, int slot) {
        if (!SwapPlanner.isArmor(slot) || entry.isEmpty()) return true;
        EquippableComponent equippable = toItemStack(entry).get(DataComponentTypes.EQUIPPABLE);
        EquipmentSlot wanted = switch (slot) {
            case 36 -> EquipmentSlot.FEET;
            case 37 -> EquipmentSlot.LEGS;
            case 38 -> EquipmentSlot.CHEST;
            default -> EquipmentSlot.HEAD;
        };
        return equippable != null && equippable.slot() == wanted;
    }

    private void applyPreset(Preset preset) {
        if (preset == null || snapshot == null) return;
        historyIndex = 0;
        List<SlotEntry> next = SwapPlanner.applyRules(draft, preset.rules);
        boolean changed = !SwapPlanner.computeSwapPlan(draft, next).isEmpty();
        if (changed) {
            edit(next, "Applied " + preset.name);
        } else {
            status = preset.name + ": nothing to move";
            clearAndInit();
        }
    }

    private void arm() {
        ReorderPlan plan = new ReorderPlan();
        plan.armed = true;
        plan.profileKey = snapshot.profileKey;
        plan.serverAddress = snapshot.serverAddress;
        plan.snapshotEpochMs = snapshot.timestampEpochMs;
        plan.createdAtEpochMs = System.currentTimeMillis();
        plan.sourceLabel = "TitleScreen";
        plan.tickDelay = settings.defaultTickDelay;
        plan.abortIfHpBelow = settings.defaultAbortIfHpBelow;
        plan.verifyItemIds = settings.verifyItemIds;
        plan.swaps = new ArrayList<>(swaps);
        if (store.savePlan(plan)) {
            armed = plan;
            status = "";
        } else {
            status = "Could not save the plan, see the log";
        }
        clearAndInit();
    }

    // ---- Widgets ----

    @Override
    protected void init() {
        statusIsError = false; // Refused moves are the only errors, and they do not rebuild the screen
        int rowPreset = height - 44;
        int rowMain = height - 24;

        addDrawableChild(ButtonWidget.builder(Text.literal("Done"), b -> close()).dimensions(width - 60, rowMain, 50, 20).build());
        button("Options", width - 124, rowMain, 60, 20, "Speed, safety, automatic presets and this server's on/off switch",
            () -> client.setScreen(new SlotGuardOptionsScreen(this,
                snapshot == null ? null : snapshot.profileKey, snapshot == null ? null : snapshot.serverAddress)));
        if (snapshot == null) return;

        // Header: server on the left, history on the right
        int half = width / 2;
        if (profiles.size() > 1) {
            button("<", LEFT, 5, 14, 14, "Previous server or world", () -> switchProfile(-1));
            button(">", half - 18, 5, 14, 14, "Next server or world", () -> switchProfile(1));
        }
        if (history.size() > 1) {
            button("<", half + 4, 5, 14, 14, "Newer snapshot", () -> switchHistory(-1)).active = historyIndex > 0;
            button(">", width - 24, 5, 14, 14, "Older snapshot", () -> switchHistory(1)).active = historyIndex < history.size() - 1;
        }
        button("Copy XYZ", width - 64, 24, 54, 14, "Copy the log-off coordinates", () -> {
            LogoffSnapshot s = viewed();
            client.keyboard.setClipboard(String.format(Locale.US, "%.1f %.1f %.1f (%s)", s.x, s.y, s.z, s.dimension));
            status = "Coordinates copied";
        });

        // Banner action
        Preset advised = advisedPreset();
        if (historyIndex > 0) {
            button("Use this layout", width - 106, 44, 94, 14, "Rearrange your current items to match this older layout",
                () -> {
                    List<PresetRule> rules = SwapPlanner.rulesFromLayout(viewed().slots);
                    historyIndex = 0;
                    edit(SwapPlanner.applyRules(draft, rules), "Matched the older layout");
                });
        } else if (advised != null) {
            button("Use " + advised.name, width - 106, 44, 94, 14, "Apply the suggested preset", () -> applyPreset(advised));
        }

        if (historyIndex == 0 && !swaps.isEmpty()) {
            button(showBefore ? "Before" : "After", LEFT + 6 * CELL + 4, GRID_Y + 2, 50, 14,
                "Switch between your log-off inventory and the planned one", () -> {
                    showBefore = !showBefore;
                    selected = -1;
                    clearAndInit();
                });
        }

        // Tabs
        int panelW = panelWidth();
        String[] names = panelW >= 180 ? new String[]{"Threats", "Radar", "Effects", "Swaps"} : new String[]{"Near", "Map", "FX", "Swap"};
        for (Tab t : Tab.values()) {
            int x = PANEL_X + t.ordinal() * panelW / 4;
            int w = (t.ordinal() + 1) * panelW / 4 - t.ordinal() * panelW / 4 - 1;
            button(names[t.ordinal()], x, GRID_Y, w, 14, null, () -> {
                tab = t;
                scroll = 0;
                clearAndInit();
            }).active = tab != t;
        }
        if (tab == Tab.THREATS) {
            String label = switch (filter) {
                case ALL -> "Show: All";
                case PLAYERS -> "Show: Players";
                case MOBS -> "Show: Mobs";
            };
            button(label, PANEL_X, PANEL_Y, Math.min(90, panelW), 14, null, () -> {
                filter = Filter.values()[(filter.ordinal() + 1) % Filter.values().length];
                scroll = 0;
                clearAndInit();
            });
        }

        // Preset row
        List<Preset> presets = Presets.all(settings);
        presetIndex = Math.floorMod(presetIndex, presets.size());
        Preset preset = presets.get(presetIndex);
        int x = LEFT;
        button("<", x, rowPreset, 16, 18, null, () -> cyclePreset(-1));
        x += 18 + presetNameWidth() + 2;
        button(">", x, rowPreset, 16, 18, null, () -> cyclePreset(1));
        x += 18;
        button("Apply", x, rowPreset, 40, 18, "Move items into the " + preset.name + " layout", () -> applyPreset(preset));
        x += 42;
        boolean custom = settings.customPresets.contains(preset);
        button(custom ? "Del" : "Save", x, rowPreset, 34, 18,
            custom ? "Delete this saved preset" : "Save the current layout as a preset", () -> {
                if (custom) {
                    settings.customPresets.remove(preset);
                    settings.conditionalPresets.values().removeIf(preset.id::equals);
                    SlotGuardClientMod.saveSettings();
                    status = "Deleted " + preset.name;
                    clearAndInit();
                } else {
                    client.setScreen(new SavePresetScreen(this, "My layout " + (settings.customPresets.size() + 1), this::savePreset));
                }
            });
        x += 36;
        button("Undo", x, rowPreset, 34, 18, "Ctrl+Z", () -> step(undo, redo)).active = !undo.isEmpty();
        x += 36;
        button("Redo", x, rowPreset, 34, 18, "Ctrl+Y", () -> step(redo, undo)).active = !redo.isEmpty();
        x += 36;
        button("Reset", x, rowPreset, 38, 18, "Back to your log-off inventory",
            () -> edit(SwapPlanner.normalizeSlots(baseline), "")).active = !swaps.isEmpty();

        // Main row
        boolean same = armed != null && sameSwaps(armed.swaps, swaps);
        String armLabel = swaps.isEmpty() ? "No changes" : (same ? "Armed" : (armed != null ? "Re-arm " : "Arm ") + count(swaps.size()));
        button(armLabel, LEFT, rowMain, 92, 20, "Run these swaps the next time you join " + snapshot.serverAddress, this::arm)
            .active = !swaps.isEmpty() && !same;
        button("Disarm", LEFT + 96, rowMain, 50, 20, "Do nothing on the next join", () -> {
            store.disarm(snapshot.profileKey);
            armed = null;
            status = "Disarmed";
            clearAndInit();
        }).active = armed != null;
    }

    private ButtonWidget button(String label, int x, int y, int w, int h, String tip, Runnable action) {
        ButtonWidget.Builder builder = ButtonWidget.builder(Text.literal(label), b -> action.run()).dimensions(x, y, w, h);
        if (tip != null) builder.tooltip(Tooltip.of(Text.literal(tip)));
        return addDrawableChild(builder.build());
    }

    private void switchProfile(int by) {
        loadProfile(profileIndex + by);
        clearAndInit();
    }

    private void switchHistory(int by) {
        historyIndex = Math.max(0, Math.min(history.size() - 1, historyIndex + by));
        selected = -1;
        scroll = 0;
        status = "";
        recompute();
        clearAndInit();
    }

    private void cyclePreset(int by) {
        presetIndex += by;
        clearAndInit();
    }

    private void savePreset(String name) {
        Preset p = new Preset();
        p.id = "custom-" + System.currentTimeMillis();
        p.name = name;
        p.rules = SwapPlanner.rulesFromLayout(draft);
        settings.customPresets.add(p);
        SlotGuardClientMod.saveSettings();
        presetIndex = Presets.all(settings).size() - 1;
        status = "Saved " + name;
    }

    private Preset advisedPreset() {
        for (RelogAdvisor.Tip t : tips) {
            if (t.presetId() != null) return Presets.find(settings, t.presetId());
        }
        return null;
    }

    private static boolean sameSwaps(List<SwapStep> a, List<SwapStep> b) {
        if (a.size() != b.size()) return false;
        for (int i = 0; i < a.size(); i++) {
            if (a.get(i).fromInventoryIndex != b.get(i).fromInventoryIndex
                || a.get(i).toInventoryIndex != b.get(i).toInventoryIndex) return false;
        }
        return true;
    }

    private static String count(int n) {
        return n + (n == 1 ? " swap" : " swaps");
    }

    private int panelWidth() {
        return width - PANEL_X - LEFT;
    }

    private int panelBottom() {
        return height - 50;
    }

    private int presetNameWidth() {
        return Math.min(130, 72 + Math.max(0, width - 320));
    }

    // ---- Rendering ----

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        // Plain scrim: calling renderBackground() here crashes with "Can only blur once per frame"
        ctx.fill(0, 0, width, height, 0xE610151E);
        tooltip = null;

        if (snapshot == null) {
            ctx.drawCenteredTextWithShadow(textRenderer, "No log-off snapshot yet", width / 2, height / 2 - 16, TEXT);
            ctx.drawCenteredTextWithShadow(textRenderer, "Join a server or world, then disconnect", width / 2, height / 2 - 2, MUTED);
            super.render(ctx, mouseX, mouseY, delta);
            return;
        }

        LogoffSnapshot s = viewed();
        int half = width / 2;
        centered(ctx, s.serverAddress, LEFT + 16, half - 20, 8, TEXT);
        String age = age(s.timestampEpochMs) + (history.size() > 1 ? " (" + (historyIndex + 1) + "/" + history.size() + ")" : "");
        centered(ctx, age, half + 20, width - 26, 8, historyIndex > 0 ? AMBER : MUTED);

        String dim = s.dimension == null ? "?" : s.dimension.replace("minecraft:", "");
        int infoWidth = width - 64 - LEFT - 6;
        text(ctx, String.format(Locale.US, "%s  %.0f %.0f %.0f", dim, s.x, s.y, s.z), LEFT, 23, infoWidth, TEXT);
        text(ctx, String.format(Locale.US, "HP %.0f/%.0f%s  Food %d  Air %d  XP %d", s.health, s.maxHealth,
            s.absorption > 0 ? String.format(Locale.US, "+%.0f", s.absorption) : "", s.foodLevel, s.airBubbles, s.xpLevel),
            LEFT, 33, infoWidth, MUTED);

        renderBanner(ctx);
        renderGrid(ctx, mouseX, mouseY);
        renderPanel(ctx, mouseX, mouseY);

        int statusWidth = 9 * CELL;
        text(ctx, status, LEFT, HOTBAR_Y + CELL + 4, statusWidth, statusIsError ? AMBER : GREEN);
        renderArmedLine(ctx, statusWidth);

        Preset preset = Presets.all(settings).get(presetIndex);
        centered(ctx, preset.name, LEFT + 18, LEFT + 18 + presetNameWidth(), height - 39, TEXT);

        super.render(ctx, mouseX, mouseY, delta);

        if (dragging && pressed >= 0) {
            ctx.drawItem(toItemStack(draft.get(pressed)), mouseX - 8, mouseY - 8);
        } else if (tooltip != null) {
            ctx.drawTooltip(textRenderer, tooltip, mouseX, mouseY);
        }
    }

    private void renderBanner(DrawContext ctx) {
        boolean critical = !tips.isEmpty() && tips.get(0).critical();
        int color = tips.isEmpty() ? MUTED : (critical ? RED : AMBER);
        ctx.fill(LEFT, 43, width - LEFT, 59, tips.isEmpty() ? 0x40334155 : (critical ? 0x60991B1B : 0x60854D0E));
        List<String> parts = new ArrayList<>();
        for (RelogAdvisor.Tip t : tips) parts.add(t.text());
        String line = tips.isEmpty() ? "No immediate hazards" : String.join("  |  ", parts);
        boolean hasButton = historyIndex > 0 || advisedPreset() != null;
        text(ctx, line, LEFT + 4, 47, width - 2 * LEFT - 8 - (hasButton ? 98 : 0), color);
    }

    private void renderArmedLine(DrawContext ctx, int maxWidth) {
        int y = HOTBAR_Y + CELL + 14;
        if (settings.disabledProfiles.contains(snapshot.profileKey)) {
            text(ctx, "Off on this server (Options)", LEFT, y, maxWidth, AMBER);
        } else if (armed == null) {
            text(ctx, "Not armed", LEFT, y, maxWidth, MUTED);
        } else if (armed.snapshotEpochMs != 0 && armed.snapshotEpochMs != snapshot.timestampEpochMs) {
            text(ctx, "Armed plan is out of date", LEFT, y, maxWidth, AMBER);
        } else {
            text(ctx, "Armed: " + count(armed.swaps.size()) + " on next join", LEFT, y, maxWidth, GREEN);
        }
    }

    private void renderGrid(DrawContext ctx, int mouseX, int mouseY) {
        List<SlotEntry> shown = shownSlots();
        int[] order = new int[41];
        if (historyIndex == 0) {
            for (int i = 0; i < swaps.size(); i++) {
                SwapStep s = swaps.get(i);
                if (order[s.fromInventoryIndex] == 0) order[s.fromInventoryIndex] = i + 1;
                if (order[s.toInventoryIndex] == 0) order[s.toInventoryIndex] = i + 1;
            }
        }
        int hovered = slotAt(mouseX, mouseY);
        for (int i = 0; i <= 40; i++) {
            int x = slotX(i);
            int y = slotY(i);
            boolean active = i == selected || (dragging && i == pressed);
            int bg = active ? 0xFF065F46 : (i == hovered ? 0xFF283548 : 0xFF1A2230);
            int border = active ? 0xFF10B981 : (order[i] > 0 ? 0xFFD97706 : 0xFF334155);
            ctx.fill(x, y, x + CELL - 1, y + CELL - 1, bg);
            ctx.drawStrokedRectangle(x, y, CELL - 1, CELL - 1, border);

            SlotEntry entry = shown.get(i);
            if (!entry.isEmpty() && !(dragging && i == pressed)) {
                ItemStack stack = toItemStack(entry);
                ctx.drawItem(stack, x, y);
                ctx.drawStackOverlay(textRenderer, stack, x, y);
            }
            if (order[i] > 0) ctx.drawTextWithShadow(textRenderer, String.valueOf(order[i]), x + 1, y + 1, AMBER);
        }
        if (hovered >= 0) tooltip = slotTooltip(hovered, shown.get(hovered));
    }

    private static List<Text> slotTooltip(int slot, SlotEntry e) {
        List<Text> lines = new ArrayList<>();
        if (e.isEmpty()) {
            lines.add(Text.literal(SwapPlanner.slotName(slot) + " (empty)").formatted(Formatting.GRAY));
            return lines;
        }
        String name = e.displayName == null || e.displayName.isEmpty() ? e.itemId : e.displayName;
        lines.add(Text.literal(name + (e.count > 1 ? " x" + e.count : "")));
        if (e.enchantments != null) {
            for (String ench : e.enchantments) lines.add(Text.literal(ench).formatted(Formatting.AQUA));
        }
        if (e.maxDamage > 0) {
            lines.add(Text.literal("Durability " + (e.maxDamage - e.damage) + "/" + e.maxDamage)
                .formatted(e.durabilityPercent <= 15 ? Formatting.RED : Formatting.GRAY));
        }
        if (e.contents != null) {
            for (int i = 0; i < Math.min(8, e.contents.size()); i++) {
                lines.add(Text.literal(e.contents.get(i)).formatted(Formatting.GRAY));
            }
            if (e.contents.size() > 8) lines.add(Text.literal("and " + (e.contents.size() - 8) + " more").formatted(Formatting.GRAY));
        }
        lines.add(Text.literal(SwapPlanner.slotName(slot)).formatted(Formatting.DARK_GRAY));
        return lines;
    }

    private void renderPanel(DrawContext ctx, int mouseX, int mouseY) {
        if (tab == Tab.RADAR) {
            renderRadar(ctx, mouseX, mouseY);
            return;
        }
        int top = listTop();
        ctx.enableScissor(PANEL_X, top, PANEL_X + panelWidth(), panelBottom());
        int start = top - scroll;
        int end = switch (tab) {
            case THREATS -> renderThreats(ctx, start);
            case EFFECTS -> renderEffects(ctx, start);
            default -> renderSwaps(ctx, start);
        };
        ctx.disableScissor();
        contentHeight = end - start;

        int visible = panelBottom() - top;
        if (contentHeight > visible) {
            int bar = Math.max(8, visible * visible / contentHeight);
            int y = top + (visible - bar) * scroll / Math.max(1, contentHeight - visible);
            ctx.fill(width - LEFT - 2, y, width - LEFT, y + bar, 0xFF64748B);
        }
    }

    private int listTop() {
        return tab == Tab.THREATS ? PANEL_Y + 17 : PANEL_Y + 2;
    }

    private List<EntityEntry> filteredEntities() {
        List<EntityEntry> out = new ArrayList<>();
        List<EntityEntry> all = viewed().nearbyEntities;
        if (all == null) return out;
        for (EntityEntry e : all) {
            if (e == null) continue;
            boolean player = "player".equals(e.type);
            if (filter == Filter.ALL || player == (filter == Filter.PLAYERS)) out.add(e);
        }
        return out;
    }

    private int renderThreats(DrawContext ctx, int y) {
        List<EntityEntry> entities = filteredEntities();
        if (entities.isEmpty()) return line(ctx, "Nobody within 32 blocks", y, MUTED);
        for (EntityEntry e : entities) {
            y = line(ctx, String.format(Locale.US, "%s  %.0f/%.0f HP", e.name, e.health, e.maxHealth), y, entityColor(e));
            y = line(ctx, String.format(Locale.US, "  %.0fm %s, %s", e.distance, e.direction,
                e.relativeBearing == null ? "?" : e.relativeBearing.toLowerCase(Locale.ROOT)), y, MUTED);
            if (e.mainHandItem != null && !e.mainHandItem.isEmpty()) y = line(ctx, "  " + e.mainHandItem, y, MUTED);
            if (e.armor != null && !e.armor.isEmpty()) {
                StringBuilder armor = new StringBuilder("  Armor");
                for (ArmorEntry a : e.armor) armor.append(' ').append(a.durabilityPercent).append('%');
                y = line(ctx, armor.toString(), y, MUTED);
            }
            y += 3;
        }
        return y;
    }

    private int renderEffects(DrawContext ctx, int y) {
        List<EffectEntry> effects = viewed().effects;
        if (effects == null || effects.isEmpty()) return line(ctx, "No active effects", y, MUTED);
        for (EffectEntry e : effects) {
            String time = e.durationTicks < 0 ? "infinite" : String.format(Locale.US, "%d:%02d", e.durationSeconds / 60, e.durationSeconds % 60);
            y = line(ctx, e.name + " " + (e.amplifier + 1) + "  " + time, y, e.beneficial ? GREEN : RED);
        }
        return y;
    }

    private int renderSwaps(DrawContext ctx, int y) {
        if (swaps.isEmpty()) {
            y = line(ctx, "No swaps planned", y, MUTED);
            y = line(ctx, "Drag items to move them", y, MUTED);
            return line(ctx, "or hover and press 1-9 / F", y, MUTED);
        }
        for (int i = 0; i < swaps.size(); i++) {
            SwapStep s = swaps.get(i);
            y = line(ctx, (i + 1) + ". " + SwapPlanner.slotName(s.fromInventoryIndex) + " <> "
                + SwapPlanner.slotName(s.toInventoryIndex), y, TEXT);
        }
        return y;
    }

    /** North-up map. The green line is the direction the player was facing. */
    private void renderRadar(DrawContext ctx, int mouseX, int mouseY) {
        int size = Math.min(panelWidth(), panelBottom() - PANEL_Y - 2);
        int r = size / 2 - 1;
        int cx = PANEL_X + panelWidth() / 2;
        int cy = PANEL_Y + 2 + r;
        ctx.fill(cx - r, cy - r, cx + r + 1, cy + r + 1, 0xFF0F172A);
        ctx.drawStrokedRectangle(cx - r, cy - r, 2 * r + 1, 2 * r + 1, 0xFF334155);
        ctx.fill(cx - r, cy, cx + r, cy + 1, 0xFF1E293B);
        ctx.fill(cx, cy - r, cx + 1, cy + r, 0xFF1E293B);
        ctx.drawTextWithShadow(textRenderer, "N", cx - 2, cy - r + 2, MUTED);

        LogoffSnapshot s = viewed();
        double yaw = Math.toRadians(s.yaw);
        for (int i = 3; i < 12; i++) {
            int px = cx + (int) Math.round(-Math.sin(yaw) * i);
            int py = cy + (int) Math.round(Math.cos(yaw) * i);
            ctx.fill(px, py, px + 1, py + 1, GREEN);
        }
        ctx.fill(cx - 1, cy - 1, cx + 2, cy + 2, GREEN);

        if (s.nearbyEntities == null) return;
        // Farthest first, so the closest entity ends up on top
        for (int i = s.nearbyEntities.size() - 1; i >= 0; i--) {
            EntityEntry e = s.nearbyEntities.get(i);
            if (e == null) continue;
            int px = cx + (int) Math.round(clamp((e.x - s.x) / RADAR_RANGE) * (r - 3));
            int py = cy + (int) Math.round(clamp((e.z - s.z) / RADAR_RANGE) * (r - 3));
            ctx.fill(px - 1, py - 1, px + 2, py + 2, entityColor(e));
            if (Math.abs(mouseX - px) <= 3 && Math.abs(mouseY - py) <= 3) {
                double dy = e.y - s.y;
                String height = Math.abs(dy) < 1 ? "" : String.format(Locale.US, ", %.0f %s", Math.abs(dy), dy > 0 ? "above" : "below");
                tooltip = List.of(Text.literal(e.name),
                    Text.literal(String.format(Locale.US, "%.0fm %s%s", e.distance, e.direction, height)).formatted(Formatting.GRAY));
            }
        }
    }

    private static double clamp(double v) {
        return Math.max(-1, Math.min(1, v));
    }

    private static int entityColor(EntityEntry e) {
        return "player".equals(e.type) ? RED : ("hostile".equals(e.type) ? AMBER : MUTED);
    }

    private int line(DrawContext ctx, String s, int y, int color) {
        text(ctx, s, PANEL_X, y, panelWidth() - 5, color);
        return y + 10;
    }

    private void text(DrawContext ctx, String s, int x, int y, int maxWidth, int color) {
        ctx.drawTextWithShadow(textRenderer, fit(s, maxWidth), x, y, color);
    }

    private void centered(DrawContext ctx, String s, int x1, int x2, int y, int color) {
        ctx.drawCenteredTextWithShadow(textRenderer, fit(s, x2 - x1), (x1 + x2) / 2, y, color);
    }

    private String fit(String s, int maxWidth) {
        if (s == null) return "";
        if (textRenderer.getWidth(s) <= maxWidth) return s;
        return textRenderer.trimToWidth(s, Math.max(0, maxWidth - textRenderer.getWidth("..."))) + "...";
    }

    private static String age(long epochMs) {
        long min = Math.max(0, System.currentTimeMillis() - epochMs) / 60000;
        if (min < 1) return "just now";
        if (min < 60) return min + "m ago";
        if (min < 48 * 60) return min / 60 + "h ago";
        return min / 1440 + "d ago";
    }

    private static ItemStack toItemStack(SlotEntry entry) {
        if (entry == null || entry.isEmpty()) return ItemStack.EMPTY;
        try {
            Identifier id = Identifier.tryParse(entry.itemId);
            Item item = id != null && Registries.ITEM.containsId(id) ? Registries.ITEM.get(id) : Items.BARRIER;
            ItemStack stack = new ItemStack(item, Math.max(1, Math.min(99, entry.count)));
            if (stack.isDamageable() && entry.damage > 0) stack.setDamage(Math.min(entry.damage, stack.getMaxDamage()));
            if (entry.enchanted) stack.set(DataComponentTypes.ENCHANTMENT_GLINT_OVERRIDE, true);
            return stack;
        } catch (RuntimeException e) {
            return new ItemStack(Items.BARRIER);
        }
    }

    // ---- Input ----

    private static int slotX(int slot) {
        if (slot == 40) return LEFT + 4 * CELL + CELL / 2;
        for (int i = 0; i < ARMOR_ORDER.length; i++) {
            if (ARMOR_ORDER[i] == slot) return LEFT + i * CELL;
        }
        return LEFT + slot % 9 * CELL;
    }

    private static int slotY(int slot) {
        if (slot >= 36) return GRID_Y;
        return slot < 9 ? HOTBAR_Y : MAIN_Y + (slot / 9 - 1) * CELL;
    }

    private static int slotAt(double mx, double my) {
        for (int i = 0; i <= 40; i++) {
            int x = slotX(i);
            int y = slotY(i);
            if (mx >= x && mx < x + CELL && my >= y && my < y + CELL) return i;
        }
        return -1;
    }

    @Override
    public boolean mouseClicked(Click click, boolean doubled) {
        if (super.mouseClicked(click, doubled)) return true;
        if (click.button() != 0 || !editable()) return false;
        pressed = slotAt(click.x(), click.y());
        dragging = false;
        return pressed >= 0;
    }

    @Override
    public boolean mouseDragged(Click click, double offsetX, double offsetY) {
        if (pressed >= 0 && !draft.get(pressed).isEmpty() && slotAt(click.x(), click.y()) != pressed) {
            dragging = true;
            selected = -1;
        }
        return pressed >= 0 || super.mouseDragged(click, offsetX, offsetY);
    }

    @Override
    public boolean mouseReleased(Click click) {
        if (pressed < 0) return super.mouseReleased(click);
        int from = pressed;
        int over = slotAt(click.x(), click.y());
        boolean wasDragging = dragging;
        pressed = -1;
        dragging = false;
        if (wasDragging) {
            if (over >= 0) trySwap(from, over);
        } else if (over == from) {
            // Click one slot, then another
            if (selected >= 0) {
                int first = selected;
                selected = -1;
                trySwap(first, from);
            } else {
                selected = from;
            }
        }
        return true;
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontal, double vertical) {
        if (snapshot != null && mouseX >= PANEL_X && mouseY >= PANEL_Y && mouseY < panelBottom() && tab != Tab.RADAR) {
            int max = Math.max(0, contentHeight - (panelBottom() - listTop()));
            scroll = Math.max(0, Math.min(max, scroll - (int) Math.round(vertical * 14)));
            return true;
        }
        return super.mouseScrolled(mouseX, mouseY, horizontal, vertical);
    }

    @Override
    public boolean keyPressed(KeyInput input) {
        if (snapshot != null) {
            boolean ctrl = (input.modifiers() & (GLFW.GLFW_MOD_CONTROL | GLFW.GLFW_MOD_SUPER)) != 0;
            boolean shift = (input.modifiers() & GLFW.GLFW_MOD_SHIFT) != 0;
            if (ctrl && input.key() == GLFW.GLFW_KEY_Z) {
                if (shift) step(redo, undo);
                else step(undo, redo);
                return true;
            }
            if (ctrl && input.key() == GLFW.GLFW_KEY_Y) {
                step(redo, undo);
                return true;
            }
            int target = input.key() == GLFW.GLFW_KEY_F ? 40
                : (input.key() >= GLFW.GLFW_KEY_1 && input.key() <= GLFW.GLFW_KEY_9 ? input.key() - GLFW.GLFW_KEY_1 : -1);
            if (!ctrl && target >= 0 && editable()) {
                int hovered = slotAt(client.mouse.getScaledX(client.getWindow()), client.mouse.getScaledY(client.getWindow()));
                if (hovered >= 0) {
                    trySwap(hovered, target);
                    return true;
                }
            }
        }
        return super.keyPressed(input);
    }

    @Override
    public void close() {
        client.setScreen(parent);
    }
}
