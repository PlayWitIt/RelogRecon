package net.slotguard;

import net.slotguard.SnapshotModels.EffectEntry;
import net.slotguard.SnapshotModels.EntityEntry;
import net.slotguard.SnapshotModels.LogoffSnapshot;
import net.slotguard.SnapshotModels.ModSettings;
import net.slotguard.SnapshotModels.Preset;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Turns a snapshot into ranked warnings and picks conditional presets. No Minecraft types. */
public final class RelogAdvisor {
    /** Ordered by urgency: the first condition that holds wins. */
    public enum Condition {
        IN_LAVA("In lava or burning"),
        FALLING("Falling or gliding"),
        LOW_HP("Health 8 or below"),
        PLAYER_NEARBY("Player within 16m");

        public final String label;

        Condition(String label) {
            this.label = label;
        }
    }

    public record Tip(boolean critical, String text, String presetId) {}

    private RelogAdvisor() {}

    public static boolean holds(Condition condition, LogoffSnapshot s) {
        if (s == null) return false;
        return switch (condition) {
            case IN_LAVA -> (s.inLava || s.onFireSeconds > 0) && !hasFireResistance(s);
            case FALLING -> s.isGliding || s.fallDistanceBlocks > 3.0f;
            case LOW_HP -> s.health > 0 && s.health <= 8.0f;
            case PLAYER_NEARBY -> nearestPlayer(s) != null && nearestPlayer(s).distance <= 16.0;
        };
    }

    /** First configured preset whose condition holds in any of the given snapshots. */
    public static Preset conditionalPreset(ModSettings settings, LogoffSnapshot... snapshots) {
        if (settings == null || settings.conditionalPresets == null) return null;
        for (Condition c : Condition.values()) {
            Preset preset = Presets.find(settings, settings.conditionalPresets.get(c.name()));
            if (preset == null) continue;
            for (LogoffSnapshot s : snapshots) {
                if (holds(c, s)) return preset;
            }
        }
        return null;
    }

    public static List<Tip> tips(LogoffSnapshot s) {
        List<Tip> tips = new ArrayList<>();
        if (s == null) return tips;
        if (holds(Condition.IN_LAVA, s)) {
            tips.add(new Tip(true, s.inLava ? "In lava, no Fire Resistance" : "Burning, no Fire Resistance", "nether-lava"));
        }
        if (s.isGliding) {
            tips.add(new Tip(false, "Logged off while gliding", "sky-elytra"));
        } else if (holds(Condition.FALLING, s)) {
            tips.add(new Tip(true, String.format(Locale.US, "Falling (%.0f blocks)", s.fallDistanceBlocks), "sky-elytra"));
        }
        if (holds(Condition.LOW_HP, s)) {
            tips.add(new Tip(true, String.format(Locale.US, "Low health (%.0f/%.0f)", s.health, s.maxHealth), "pearl-totem"));
        }
        EntityEntry p = nearestPlayer(s);
        if (p != null) {
            tips.add(new Tip(p.distance <= 16.0,
                String.format(Locale.US, "%s %.0fm %s", p.name, p.distance, p.direction), "pearl-totem"));
        }
        if (s.airBubbles <= 3) {
            tips.add(new Tip(true, "Low air (" + s.airBubbles + "/10)", null));
        }
        // Stable sort: critical first, otherwise keep urgency order
        tips.sort((a, b) -> Boolean.compare(b.critical(), a.critical()));
        return tips;
    }

    private static boolean hasFireResistance(LogoffSnapshot s) {
        if (s.effects == null) return false;
        for (EffectEntry e : s.effects) {
            if (e != null && "minecraft:fire_resistance".equals(e.id)) return true;
        }
        return false;
    }

    private static EntityEntry nearestPlayer(LogoffSnapshot s) {
        EntityEntry best = null;
        if (s.nearbyEntities == null) return null;
        for (EntityEntry e : s.nearbyEntities) {
            if (e != null && "player".equals(e.type) && (best == null || e.distance < best.distance)) best = e;
        }
        return best;
    }
}
