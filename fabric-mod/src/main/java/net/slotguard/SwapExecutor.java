package net.slotguard;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.network.ClientPlayerEntity;
import net.minecraft.item.ItemStack;
import net.minecraft.screen.PlayerScreenHandler;
import net.minecraft.screen.slot.SlotActionType;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.slotguard.SnapshotModels.ReorderPlan;
import net.slotguard.SnapshotModels.SwapStep;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Runs one plan at a time on the client thread and reports what really happened. */
public final class SwapExecutor {
    private enum State { IDLE, WAITING, RUNNING, SETTLING }

    /** Ticks to let the server correct mispredicted clicks before reporting. */
    private static final int SETTLE_TICKS = 10;

    private State state = State.IDLE;
    private ReorderPlan plan;
    private String title = "";
    private Runnable onStarted = () -> {};
    private int nextStep;
    private int warmup;
    private int waited;
    private int timeout;
    private int delay;
    private int settle;
    private int skipped;
    private boolean undoing;
    private final List<SwapStep> applied = new ArrayList<>();
    private List<SwapStep> undoable = List.of();

    /** Outcome of the last finished run, exposed for tests. */
    public record Result(int applied, int skipped, int reverted) {}

    private Result lastResult;

    public boolean isBusy() {
        return state != State.IDLE;
    }

    public Result lastResult() {
        return lastResult;
    }

    /** @param onStarted called right before the first click, so a plan can never run twice */
    public void start(ReorderPlan plan, String title, int timeoutTicks, Runnable onStarted) {
        begin(plan, title, timeoutTicks, onStarted, false);
    }

    private void begin(ReorderPlan plan, String title, int timeoutTicks, Runnable onStarted, boolean undoing) {
        this.plan = plan;
        this.title = title;
        this.onStarted = onStarted;
        this.undoing = undoing;
        this.timeout = Math.max(0, timeoutTicks);
        this.warmup = Math.max(0, plan.joinWarmupTicks);
        this.nextStep = 0;
        this.waited = 0;
        this.delay = 0;
        this.skipped = 0;
        this.applied.clear();
        this.lastResult = null;
        this.state = State.WAITING;
    }

    /** Forget everything, including undo: the inventory it refers to is gone. */
    public void reset() {
        state = State.IDLE;
        plan = null;
        applied.clear();
        undoable = List.of();
    }

    public void cancel(MinecraftClient client) {
        if (state == State.IDLE) return;
        int left = plan.swaps.size() - nextStep;
        rememberUndo();
        state = State.IDLE;
        say(client, "Stopped: " + applied.size() + " applied, " + left + " cancelled", Formatting.YELLOW);
    }

    public void undo(MinecraftClient client) {
        if (state != State.IDLE) {
            say(client, "Still applying a plan", Formatting.YELLOW);
            return;
        }
        if (undoable.isEmpty()) {
            say(client, "Nothing to undo", Formatting.GRAY);
            return;
        }
        ReorderPlan reverse = new ReorderPlan();
        reverse.tickDelay = plan.tickDelay;
        reverse.joinWarmupTicks = 0;
        reverse.verifyItemIds = true;
        reverse.swaps = SwapPlanner.invert(undoable);
        begin(reverse, "Undo", 0, () -> {}, true);
    }

    public void tick(MinecraftClient client) {
        if (state == State.IDLE) return;
        ClientPlayerEntity player = client.player;
        if (player == null || client.world == null || client.interactionManager == null) return;

        if (player.isDead()) {
            cancel(client);
            return;
        }
        if (state == State.SETTLING) {
            if (--settle <= 0) finish(client);
            return;
        }
        if (warmup > 0) {
            warmup--;
            return;
        }
        // Clicks sent while a container is open, or an item is on the cursor, would be lost
        if (player.currentScreenHandler != player.playerScreenHandler
            || !player.playerScreenHandler.getCursorStack().isEmpty()) {
            say(client, title + ": paused, close the open container", Formatting.YELLOW);
            return;
        }
        if (state == State.WAITING) {
            if (!inventoryReady(player) && waited++ < timeout) return;
            state = State.RUNNING;
            onStarted.run();
        }
        if (plan.abortIfHpBelow > 0.0f && player.getHealth() <= plan.abortIfHpBelow) {
            say(client, String.format("Aborted: health %.0f is at or below %.0f, %d swaps not applied",
                player.getHealth(), plan.abortIfHpBelow, plan.swaps.size() - nextStep), Formatting.RED);
            rememberUndo();
            state = State.IDLE;
            return;
        }
        if (delay > 0) {
            delay--;
            return;
        }
        do {
            SwapStep step = plan.swaps.get(nextStep++);
            if (execute(client, player, step)) applied.add(step);
            else skipped++;
        } while (plan.tickDelay <= 0 && nextStep < plan.swaps.size());

        if (nextStep < plan.swaps.size()) {
            delay = plan.tickDelay - 1;
            say(client, title + ": " + nextStep + "/" + plan.swaps.size(), Formatting.GREEN);
        } else {
            settle = SETTLE_TICKS;
            state = State.SETTLING;
        }
    }

    /** The inventory arrives some ticks after joining. Wait until it looks like the plan expects. */
    private boolean inventoryReady(ClientPlayerEntity player) {
        Map<Integer, String> firstSeen = new HashMap<>();
        for (SwapStep s : plan.swaps) {
            if (s == null) continue;
            firstSeen.putIfAbsent(s.fromInventoryIndex, s.expectedFromItemId);
            firstSeen.putIfAbsent(s.toInventoryIndex, s.expectedToItemId);
        }
        for (Map.Entry<Integer, String> e : firstSeen.entrySet()) {
            if (SwapStep.toContainerSlot(e.getKey()) < 0) continue;
            if (!matches(e.getValue(), player.getInventory().getStack(e.getKey()))) return false;
        }
        return true;
    }

    private static boolean matches(String expected, ItemStack stack) {
        if (expected == null) return true;
        // Studio plans may carry a bare item ID; the mod's own include the potion type
        String actual = expected.contains("#") ? SnapshotCapture.itemKey(stack) : SnapshotCapture.itemId(stack);
        return expected.equals(actual);
    }

    /** @return whether the client now shows the two stacks exchanged */
    private boolean execute(MinecraftClient client, ClientPlayerEntity player, SwapStep step) {
        if (step == null) return false;
        int from = step.fromInventoryIndex;
        int to = step.toInventoryIndex;
        int fromC = SwapStep.toContainerSlot(from);
        int toC = SwapStep.toContainerSlot(to);
        if (fromC < 0 || toC < 0 || fromC == toC) return false;

        ItemStack before = player.getInventory().getStack(from).copy();
        ItemStack beforeTo = player.getInventory().getStack(to).copy();
        if (plan.verifyItemIds
            && (!matches(step.expectedFromItemId, before) || !matches(step.expectedToItemId, beforeTo))) {
            SlotGuardClientMod.LOGGER.warn("[SlotGuard] Skipped {} <-> {}: expected {} / {}, found {} / {}",
                SwapPlanner.slotName(from), SwapPlanner.slotName(to),
                step.expectedFromItemId, step.expectedToItemId,
                SnapshotCapture.itemKey(before), SnapshotCapture.itemKey(beforeTo));
            return false;
        }

        PlayerScreenHandler handler = player.playerScreenHandler;
        if (toC >= 36) {
            click(client, player, handler, fromC, hotbarButton(to), SlotActionType.SWAP);
        } else if (fromC >= 36) {
            click(client, player, handler, toC, hotbarButton(from), SlotActionType.SWAP);
        } else {
            // Clicking a stack onto an identical one would merge them instead of swapping
            if (!before.isEmpty() && ItemStack.areItemsAndComponentsEqual(before, beforeTo)) return true;
            // Start from the non-empty side: two clicks are then enough to move into an empty slot
            int first = before.isEmpty() ? toC : fromC;
            int second = before.isEmpty() ? fromC : toC;
            click(client, player, handler, first, 0, SlotActionType.PICKUP);
            click(client, player, handler, second, 0, SlotActionType.PICKUP);
            if (!handler.getCursorStack().isEmpty()) {
                click(client, player, handler, first, 0, SlotActionType.PICKUP);
            }
        }
        return ItemStack.areEqual(player.getInventory().getStack(from), beforeTo)
            && ItemStack.areEqual(player.getInventory().getStack(to), before);
    }

    /** SWAP takes the hotbar index, or 40 for the offhand; both are the inventory index. */
    private static int hotbarButton(int inventoryIndex) {
        return inventoryIndex;
    }

    private static void click(MinecraftClient client, ClientPlayerEntity player, PlayerScreenHandler handler,
                              int slot, int button, SlotActionType type) {
        client.interactionManager.clickSlot(handler.syncId, slot, button, type, player);
    }

    private void finish(MinecraftClient client) {
        // Compare against where each item should have ended up, in case the server refused a click
        Map<Integer, String> expected = new HashMap<>();
        for (SwapStep s : applied) {
            expected.put(s.fromInventoryIndex, s.expectedToItemId);
            expected.put(s.toInventoryIndex, s.expectedFromItemId);
        }
        int reverted = 0;
        for (Map.Entry<Integer, String> e : expected.entrySet()) {
            if (plan.verifyItemIds && !matches(e.getValue(), client.player.getInventory().getStack(e.getKey()))) reverted++;
        }
        rememberUndo();
        lastResult = new Result(applied.size(), skipped, reverted);
        state = State.IDLE;

        String text = title + ": " + applied.size() + " applied";
        if (skipped > 0) text += ", " + skipped + " skipped";
        if (reverted > 0) text += ", " + reverted + " slots changed back";
        boolean clean = skipped == 0 && reverted == 0;
        say(client, text, clean ? Formatting.GREEN : (applied.isEmpty() ? Formatting.RED : Formatting.YELLOW));
    }

    private void rememberUndo() {
        undoable = undoing ? List.of() : List.copyOf(applied);
    }

    private static void say(MinecraftClient client, String text, Formatting color) {
        if (client.player != null) {
            client.player.sendMessage(Text.literal("[SlotGuard] " + text).formatted(color), true);
        }
    }
}
