package net.slotguard;

import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.client.world.ClientWorld;
import net.minecraft.component.DataComponentTypes;
import net.minecraft.component.type.BundleContentsComponent;
import net.minecraft.component.type.ContainerComponent;
import net.minecraft.component.type.ItemEnchantmentsComponent;
import net.minecraft.component.type.PotionContentsComponent;
import net.minecraft.enchantment.Enchantment;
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
import net.minecraft.registry.entry.RegistryEntry;
import net.slotguard.SnapshotModels.*;

import java.util.Comparator;

/** Reads the live client state into a LogoffSnapshot. */
public final class SnapshotCapture {
    private SnapshotCapture() {}

    public static String itemId(ItemStack stack) {
        return stack.isEmpty() ? "minecraft:air" : Registries.ITEM.getId(stack.getItem()).toString();
    }

    /** Same format as {@link SlotEntry#itemKey()}. */
    public static String itemKey(ItemStack stack) {
        String potion = potionId(stack);
        return potion == null ? itemId(stack) : itemId(stack) + "#" + potion;
    }

    private static String potionId(ItemStack stack) {
        PotionContentsComponent potion = stack.get(DataComponentTypes.POTION_CONTENTS);
        return potion == null ? null : potion.potion().map(RegistryEntry::getIdAsString).orElse(null);
    }

    private static SlotEntry toEntry(int index, ItemStack stack) {
        SlotEntry e = new SlotEntry(index, itemId(stack), stack.getName().getString(), stack.getCount(),
            stack.getDamage(), stack.getMaxDamage(), stack.hasEnchantments());
        e.potionId = potionId(stack);

        ItemEnchantmentsComponent enchantments = stack.getEnchantments();
        for (RegistryEntry<Enchantment> ench : enchantments.getEnchantments()) {
            e.enchantments.add(Enchantment.getName(ench, enchantments.getLevel(ench)).getString());
            if ("minecraft:binding_curse".equals(ench.getIdAsString())) e.bindingCurse = true;
        }
        e.enchantments.sort(null);

        ContainerComponent container = stack.get(DataComponentTypes.CONTAINER);
        if (container != null) container.iterateNonEmpty().forEach(s -> addContent(e, s));
        BundleContentsComponent bundle = stack.get(DataComponentTypes.BUNDLE_CONTENTS);
        if (bundle != null) bundle.iterate().forEach(s -> addContent(e, s));
        return e;
    }

    private static void addContent(SlotEntry e, ItemStack s) {
        e.contents.add(s.getName().getString() + " x" + s.getCount());
    }

    public static LogoffSnapshot capture(ClientPlayerEntity player, ClientWorld world, String profileKey, String serverAddress) {
        LogoffSnapshot snap = new LogoffSnapshot();
        snap.timestampEpochMs = System.currentTimeMillis();
        snap.profileKey = profileKey;
        snap.serverAddress = serverAddress;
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
            snap.slots.add(stack.isEmpty()
                ? new SlotEntry(i, "minecraft:air", "", 0, 0, 0, false)
                : toEntry(i, stack));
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
}
