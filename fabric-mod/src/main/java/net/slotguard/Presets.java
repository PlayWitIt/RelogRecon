package net.slotguard;

import net.slotguard.SnapshotModels.ModSettings;
import net.slotguard.SnapshotModels.Preset;
import net.slotguard.SnapshotModels.PresetRule;

import java.util.ArrayList;
import java.util.List;

/** Built-in loadouts, kept in step with the companion studio's TACTICAL_PRESETS. */
public final class Presets {
    private static final String TOTEM = "minecraft:totem_of_undying";
    private static final String PEARL = "minecraft:ender_pearl";
    private static final String GAPPLE = "minecraft:golden_apple";
    private static final String EGAPPLE = "minecraft:enchanted_golden_apple";
    private static final String FIRE_RES = "minecraft:potion#fire_resistance";
    private static final String SPLASH_FIRE_RES = "minecraft:splash_potion#fire_resistance";
    private static final String N_SWORD = "minecraft:netherite_sword";
    private static final String D_SWORD = "minecraft:diamond_sword";
    private static final String OBSIDIAN = "minecraft:obsidian";
    private static final String COBBLE = "minecraft:cobblestone";
    private static final String WIND = "minecraft:wind_charge";
    private static final String ROCKET = "minecraft:firework_rocket";
    private static final String WATER = "minecraft:water_bucket";
    private static final String CHORUS = "minecraft:chorus_fruit";
    private static final String CARROT = "minecraft:golden_carrot";
    private static final String BEEF = "minecraft:cooked_beef";

    public static final List<Preset> BUILT_IN = List.of(
        new Preset("escape-sort", "Escape Sort",
            new PresetRule(40, TOTEM),
            new PresetRule(0, PEARL),
            new PresetRule(1, EGAPPLE, GAPPLE),
            new PresetRule(2, FIRE_RES, SPLASH_FIRE_RES, WATER),
            new PresetRule(3, N_SWORD, D_SWORD, "minecraft:mace"),
            new PresetRule(4, OBSIDIAN, "minecraft:crying_obsidian", COBBLE),
            new PresetRule(5, ROCKET, WIND, CHORUS),
            new PresetRule(8, TOTEM, CARROT, BEEF)),
        new Preset("pearl-totem", "Pearl & Totem",
            new PresetRule(40, TOTEM),
            new PresetRule(0, PEARL),
            new PresetRule(1, EGAPPLE, GAPPLE),
            new PresetRule(2, N_SWORD, D_SWORD),
            new PresetRule(3, ROCKET, WIND),
            new PresetRule(4, OBSIDIAN, COBBLE),
            new PresetRule(8, TOTEM)),
        new Preset("pvp-crystal", "Crystal & Mace",
            new PresetRule(40, TOTEM),
            new PresetRule(0, N_SWORD, D_SWORD),
            new PresetRule(1, "minecraft:end_crystal"),
            new PresetRule(2, OBSIDIAN, "minecraft:crying_obsidian"),
            new PresetRule(3, "minecraft:mace"),
            new PresetRule(4, WIND, PEARL),
            new PresetRule(5, "minecraft:respawn_anchor"),
            new PresetRule(6, "minecraft:glowstone"),
            new PresetRule(7, EGAPPLE, GAPPLE),
            new PresetRule(8, TOTEM)),
        new Preset("nether-lava", "Nether Lava",
            new PresetRule(40, TOTEM, "minecraft:shield"),
            new PresetRule(0, FIRE_RES, SPLASH_FIRE_RES),
            new PresetRule(1, PEARL),
            new PresetRule(2, EGAPPLE, GAPPLE),
            new PresetRule(3, OBSIDIAN, COBBLE),
            new PresetRule(4, "minecraft:netherite_pickaxe", "minecraft:diamond_pickaxe"),
            new PresetRule(5, WATER, CHORUS),
            new PresetRule(8, CARROT, BEEF)),
        new Preset("sky-elytra", "Sky Elytra",
            new PresetRule(38, "minecraft:elytra"),
            new PresetRule(40, TOTEM),
            new PresetRule(0, ROCKET),
            new PresetRule(1, PEARL),
            new PresetRule(2, WATER, WIND),
            new PresetRule(3, EGAPPLE, GAPPLE),
            new PresetRule(8, "minecraft:netherite_chestplate"))
    );

    private Presets() {}

    public static List<Preset> all(ModSettings settings) {
        List<Preset> out = new ArrayList<>(BUILT_IN);
        if (settings != null && settings.customPresets != null) {
            for (Preset p : settings.customPresets) {
                if (p != null && p.id != null && p.name != null && p.rules != null) out.add(p);
            }
        }
        return out;
    }

    public static Preset find(ModSettings settings, String id) {
        for (Preset p : all(settings)) {
            if (p.id.equals(id)) return p;
        }
        return null;
    }
}
