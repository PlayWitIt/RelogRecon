package net.slotguard;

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
