package net.slotguard;

import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.tooltip.Tooltip;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.text.Text;
import net.slotguard.SnapshotModels.ModSettings;
import net.slotguard.SnapshotModels.Preset;

import java.util.List;
import java.util.function.Supplier;

/** Settings, reachable from the planner and from Mod Menu. Every change is saved immediately. */
public class SlotGuardOptionsScreen extends Screen {
    private static final int GAP = 4;

    private final Screen parent;
    private final String profileKey;
    private final String profileName;

    public SlotGuardOptionsScreen(Screen parent) {
        this(parent, null, null);
    }

    /** @param profileKey server or world to offer an on/off switch for, or null */
    public SlotGuardOptionsScreen(Screen parent, String profileKey, String profileName) {
        super(Text.literal("SlotGuard Options"));
        this.parent = parent;
        this.profileKey = profileKey;
        this.profileName = profileName;
    }

    @Override
    protected void init() {
        ModSettings s = SlotGuardClientMod.settings();
        int colW = Math.min(200, (width - 20 - GAP) / 2);
        int left = width / 2 - colW - GAP / 2;
        int right = width / 2 + GAP / 2;
        int y = 24;

        option(left, y, colW, () -> "Speed: " + speedLabel(s.defaultTickDelay),
            "How fast swaps are sent. Slower looks more like normal play; some servers ban instant swaps.",
            () -> s.defaultTickDelay = s.defaultTickDelay >= 2 ? 0 : s.defaultTickDelay + 1);
        option(right, y, colW, () -> "Stop below: " + (s.defaultAbortIfHpBelow <= 0 ? "Off" : (int) s.defaultAbortIfHpBelow + " HP"),
            "Stop swapping if your health is at or below this.",
            () -> s.defaultAbortIfHpBelow = s.defaultAbortIfHpBelow >= 12 ? 0 : s.defaultAbortIfHpBelow + 4);
        y += 22;
        option(left, y, colW, () -> "Check items: " + onOff(s.verifyItemIds),
            "Skip a swap if the slots no longer hold the items it was planned for.",
            () -> s.verifyItemIds = !s.verifyItemIds);
        option(right, y, colW, () -> "Autosave: " + (s.autosaveSeconds <= 0 ? "Off" : s.autosaveSeconds + "s"),
            "Keeps a snapshot while you play, so a crash does not lose it.",
            () -> s.autosaveSeconds = switch (s.autosaveSeconds) {
                case 0 -> 5;
                case 5 -> 10;
                case 10 -> 30;
                default -> 0;
            });
        y += 22;
        option(left, y, colW, () -> "Title button: " + anchorLabel(s.titleButtonAnchor), "Where the title screen button goes.",
            () -> s.titleButtonAnchor = switch (s.titleButtonAnchor == null ? "" : s.titleButtonAnchor) {
                case "TOP_RIGHT" -> "TOP_LEFT";
                case "TOP_LEFT" -> "BOTTOM_LEFT";
                default -> "TOP_RIGHT";
            });
        if (profileKey != null) {
            option(right, y, colW, () -> "On this server: " + onOff(!s.disabledProfiles.contains(profileKey)),
                "When off, SlotGuard never moves items on " + profileName + ". Snapshots are still saved.",
                () -> {
                    if (!s.disabledProfiles.remove(profileKey)) s.disabledProfiles.add(profileKey);
                });
        }

        y += 40; // Heading is drawn in render()
        boolean first = true;
        for (RelogAdvisor.Condition c : RelogAdvisor.Condition.values()) {
            option(first ? left : right, y, colW, () -> c.label + ": " + presetName(s, c),
                c.label + " when you join, with no plan armed: apply this preset automatically.",
                () -> cyclePreset(s, c));
            if (!first) y += 22;
            first = !first;
        }

        addDrawableChild(ButtonWidget.builder(Text.literal("Done"), b -> close())
            .dimensions(width / 2 - 50, height - 26, 100, 20).build());
    }

    private void option(int x, int y, int w, Supplier<String> label, String tooltip, Runnable change) {
        addDrawableChild(ButtonWidget.builder(Text.literal(label.get()), b -> {
            change.run();
            SlotGuardClientMod.saveSettings();
            b.setMessage(Text.literal(label.get()));
        }).dimensions(x, y, w, 20).tooltip(Tooltip.of(Text.literal(tooltip))).build());
    }

    private static void cyclePreset(ModSettings s, RelogAdvisor.Condition c) {
        List<Preset> all = Presets.all(s);
        Preset current = Presets.find(s, s.conditionalPresets.get(c.name()));
        int next = current == null ? 0 : all.indexOf(current) + 1;
        if (next >= all.size()) s.conditionalPresets.remove(c.name());
        else s.conditionalPresets.put(c.name(), all.get(next).id);
    }

    private static String presetName(ModSettings s, RelogAdvisor.Condition c) {
        Preset p = Presets.find(s, s.conditionalPresets.get(c.name()));
        return p == null ? "Off" : p.name;
    }

    static String speedLabel(int tickDelay) {
        return switch (tickDelay) {
            case 0 -> "Instant";
            case 1 -> "1 per tick";
            default -> "1 per 2 ticks";
        };
    }

    private static String onOff(boolean on) {
        return on ? "On" : "Off";
    }

    private static String anchorLabel(String anchor) {
        return switch (anchor == null ? "" : anchor) {
            case "TOP_LEFT" -> "Top left";
            case "BOTTOM_LEFT" -> "Bottom left";
            default -> "Top right";
        };
    }

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        ctx.fill(0, 0, width, height, 0xE610151E);
        ctx.drawCenteredTextWithShadow(textRenderer, title, width / 2, 9, 0xFF10B981);
        ctx.drawCenteredTextWithShadow(textRenderer, "Automatic presets on join", width / 2, 96, 0xFFCBD5E1);
        super.render(ctx, mouseX, mouseY, delta);
    }

    @Override
    public void close() {
        client.setScreen(parent);
    }
}
