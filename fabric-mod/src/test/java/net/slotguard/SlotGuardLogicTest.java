package net.slotguard;

import net.slotguard.SnapshotModels.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.*;

class SlotGuardLogicTest {
    private static SlotEntry item(int index, String id) {
        return new SlotEntry(index, "minecraft:" + id, id, 1, 0, 0, false);
    }

    private static SlotEntry potion(int index, String type) {
        SlotEntry e = item(index, "potion");
        e.potionId = "minecraft:" + type;
        return e;
    }

    private static List<SlotEntry> inv(SlotEntry... entries) {
        return SwapPlanner.normalizeSlots(List.of(entries));
    }

    private static List<String> keys(List<SlotEntry> slots) {
        return slots.stream().map(SlotEntry::itemKey).toList();
    }

    private static LogoffSnapshot snap(String key, long time) {
        LogoffSnapshot s = new LogoffSnapshot();
        s.profileKey = key;
        s.serverAddress = key;
        s.timestampEpochMs = time;
        s.health = 20;
        return s;
    }

    private static ReorderPlan plan(String key) {
        ReorderPlan p = new ReorderPlan();
        p.armed = true;
        p.profileKey = key;
        p.swaps.add(new SwapStep(0, 1, null, null));
        return p;
    }

    private static List<SlotEntry> escape(List<SlotEntry> slots) {
        return SwapPlanner.applyRules(slots, Presets.find(null, "escape-sort").rules);
    }

    @Test
    void swapPlanReachesRandomTargetsAndInverts() {
        Random random = new Random(7);
        for (int round = 0; round < 200; round++) {
            List<SlotEntry> base = new ArrayList<>();
            for (int i = 0; i <= 40; i++) if (random.nextInt(3) > 0) base.add(item(i, "item" + random.nextInt(12)));
            base = SwapPlanner.normalizeSlots(base);
            List<SlotEntry> target = SwapPlanner.normalizeSlots(base);
            for (int i = 0; i < 30; i++) SwapPlanner.swapInPlace(target, random.nextInt(41), random.nextInt(41));
            List<SwapStep> steps = SwapPlanner.computeSwapPlan(base, target);
            List<SlotEntry> result = SwapPlanner.applySwaps(base, steps);
            assertEquals(keys(target), keys(result));
            assertEquals(keys(base), keys(SwapPlanner.applySwaps(result, SwapPlanner.invert(steps))));
        }
    }

    @Test
    void emptySlotsAndIdenticalItemsAreNotShuffled() {
        List<SlotEntry> base = inv(item(0, "dirt"), item(10, "ender_pearl"), item(12, "totem_of_undying"),
            item(13, "totem_of_undying"), item(14, "golden_apple"), item(40, "shield"));
        assertEquals(4, SwapPlanner.computeSwapPlan(base, escape(base)).size());
    }

    @Test
    void escapeSortIgnoresUselessPotions() {
        List<SlotEntry> out = escape(inv(potion(10, "water"), potion(11, "harming"), item(12, "water_bucket")));
        assertEquals("minecraft:water_bucket", out.get(2).itemId);
        out = escape(inv(potion(10, "water"), potion(11, "long_fire_resistance"), item(12, "water_bucket")));
        assertEquals("minecraft:long_fire_resistance", out.get(2).potionId);
    }

    @Test
    void differentPotionsAreNotInterchangeable() {
        List<SlotEntry> base = inv(potion(9, "water"), potion(10, "fire_resistance"));
        List<SlotEntry> target = SwapPlanner.normalizeSlots(base);
        SwapPlanner.swapInPlace(target, 9, 10);
        List<SwapStep> steps = SwapPlanner.computeSwapPlan(base, target);
        assertEquals(1, steps.size());
        assertEquals("minecraft:potion#minecraft:water", steps.get(0).expectedFromItemId);
    }

    @Test
    void presetsNeverTakeWornArmorOrMoveBoundPieces() {
        Preset elytra = Presets.find(null, "sky-elytra");
        SlotEntry chest = item(38, "netherite_chestplate");
        List<SlotEntry> out = SwapPlanner.applyRules(inv(chest), elytra.rules);
        assertEquals("minecraft:netherite_chestplate", out.get(38).itemId);

        out = SwapPlanner.applyRules(inv(chest, item(20, "elytra")), elytra.rules);
        assertEquals("minecraft:elytra", out.get(38).itemId);

        chest.bindingCurse = true;
        out = SwapPlanner.applyRules(inv(chest, item(20, "elytra")), elytra.rules);
        assertEquals("minecraft:netherite_chestplate", out.get(38).itemId);
    }

    @Test
    void layoutRoundTripsThroughRules() {
        List<SlotEntry> layout = inv(item(0, "ender_pearl"), item(5, "ender_pearl"), potion(7, "water"), item(40, "shield"));
        List<SlotEntry> scrambled = inv(item(5, "shield"), item(9, "ender_pearl"), potion(0, "water"), item(30, "ender_pearl"), item(7, "dirt"));
        List<SlotEntry> out = SwapPlanner.applyRules(scrambled, SwapPlanner.rulesFromLayout(layout));
        for (int slot : new int[]{0, 5, 7, 40}) assertEquals(layout.get(slot).itemKey(), out.get(slot).itemKey());
    }

    @Test
    void conditionsFollowPriorityAndRespectFireResistance() {
        ModSettings settings = new ModSettings();
        LogoffSnapshot s = snap("mp:a", 1);
        s.inLava = true;
        s.health = 4;
        assertNull(RelogAdvisor.conditionalPreset(settings, s));
        settings.conditionalPresets.put("IN_LAVA", "nether-lava");
        settings.conditionalPresets.put("LOW_HP", "pearl-totem");
        assertEquals("nether-lava", RelogAdvisor.conditionalPreset(settings, null, s).id);
        EffectEntry fire = new EffectEntry();
        fire.id = "minecraft:fire_resistance";
        s.effects.add(fire);
        assertEquals("pearl-totem", RelogAdvisor.conditionalPreset(settings, s).id);
    }

    @Test
    void serverKeysNormalize() {
        assertEquals("mp:play.example.net", ProfileStore.serverKey(" Play.Example.net:25565"));
        assertNotEquals(ProfileStore.serverKey("a.net:1"), ProfileStore.serverKey("a.net:2"));
        assertNull(ProfileStore.serverKey("Singleplayer"));
    }

    @Test
    void plansStayWithTheirServer(@TempDir Path dir) {
        ProfileStore store = new ProfileStore(dir);
        store.savePlan(plan("mp:a"));
        assertTrue(ProfileStore.isArmed(store.loadPlan("mp:a")));
        assertNull(store.loadPlan("mp:b"));
        store.disarm("mp:a");
        assertFalse(store.anyArmed());
    }

    @Test
    void historyIsNewestFirstAndCapped(@TempDir Path dir) {
        ProfileStore store = new ProfileStore(dir);
        for (long t = 1; t <= 5; t++) store.saveSnapshot(snap("mp:a", t), 3);
        assertEquals(List.of(5L, 4L, 3L), store.history("mp:a").stream().map(s -> s.timestampEpochMs).toList());
    }

    @Test
    void autosaveIsRecoveredOnlyWhenNewer(@TempDir Path dir) {
        ProfileStore store = new ProfileStore(dir);
        store.saveSnapshot(snap("mp:a", 10), 5);
        store.saveAutosave(snap("mp:a", 5));
        assertEquals(0, store.recoverAutosaves(5));
        store.saveAutosave(snap("mp:a", 20));
        assertEquals(1, store.recoverAutosaves(5));
        assertTrue(store.latest("mp:a").recovered);
        assertEquals(20, store.latest("mp:a").timestampEpochMs);
        assertEquals(0, store.recoverAutosaves(5));
    }

    @Test
    void studioPlanIsScopedOnImport(@TempDir Path dir) {
        ProfileStore store = new ProfileStore(dir);
        store.saveSnapshot(snap("mp:a", 1), 5);
        ProfileStore.write(dir.resolve("slotguard_plan.json"), plan(null));
        store.importStudioPlan();
        assertTrue(ProfileStore.isArmed(store.loadPlan("mp:a")));
        assertFalse(Files.exists(dir.resolve("slotguard_plan.json")));

        ReorderPlan world = plan(null);
        world.serverAddress = "Singleplayer";
        ProfileStore.write(dir.resolve("slotguard_plan.json"), world);
        store.importStudioPlan();
        assertTrue(Files.exists(dir.resolve("slotguard_plan.json")), "a plan for an unknown world must not be guessed");
    }

    @Test
    void legacySnapshotIsMigrated(@TempDir Path dir) {
        ProfileStore store = new ProfileStore(dir);
        LogoffSnapshot old = snap(null, 1);
        old.serverAddress = "play.example.net";
        ProfileStore.write(dir.resolve("last_logoff.json"), old);
        store.migrateLegacySnapshot(5);
        assertNotNull(store.latest("mp:play.example.net"));
    }
}
