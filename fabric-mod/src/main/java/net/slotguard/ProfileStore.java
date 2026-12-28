package net.slotguard;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.slotguard.SnapshotModels.LogoffSnapshot;
import net.slotguard.SnapshotModels.ReorderPlan;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;

/**
 * Per-server storage under config/slotguard/profiles/&lt;profile&gt;/:
 * last_logoff.json, plan.json, autosave.json (only while playing) and history/.
 *
 * <p>The root last_logoff.json and slotguard_plan.json remain as the exchange files for the
 * companion studio. All methods are synchronized because autosaves run off-thread.
 */
public final class ProfileStore {
    private static final Logger LOGGER = LoggerFactory.getLogger("slotguard");
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    private final Path root;
    private final Path profiles;

    public ProfileStore(Path root) {
        this.root = root;
        this.profiles = root.resolve("profiles");
    }

    public static String serverKey(String address) {
        if (address == null || address.isBlank()) return null;
        String a = address.trim().toLowerCase(Locale.ROOT);
        if (a.endsWith(":25565")) a = a.substring(0, a.length() - 6);
        if (a.endsWith(".")) a = a.substring(0, a.length() - 1);
        return a.startsWith("singleplayer") ? null : "mp:" + a;
    }

    public static String worldKey(String folderName) {
        return "sp:" + folderName;
    }

    private Path dir(String key) {
        String safe = key.replaceAll("[^A-Za-z0-9._-]", "_");
        if (safe.length() > 60) safe = safe.substring(0, 60);
        // The hash keeps keys apart that sanitize to the same name
        return profiles.resolve(safe + "-" + Integer.toHexString(key.hashCode()));
    }

    // ---- Snapshots ----

    public synchronized void saveSnapshot(LogoffSnapshot snap, int historyLimit) {
        if (snap == null || snap.profileKey == null) return;
        Path dir = dir(snap.profileKey);
        write(dir.resolve("last_logoff.json"), snap);
        write(root.resolve("last_logoff.json"), snap);
        write(dir.resolve("history").resolve(snap.timestampEpochMs + ".json"), snap);
        List<Path> old = historyFiles(snap.profileKey);
        for (int i = Math.max(1, historyLimit); i < old.size(); i++) delete(old.get(i));
        delete(dir.resolve("autosave.json"));
    }

    public synchronized void saveAutosave(LogoffSnapshot snap) {
        if (snap != null && snap.profileKey != null) write(dir(snap.profileKey).resolve("autosave.json"), snap);
    }

    /** Autosaves only survive if the game died before disconnecting, so promote any that remain. */
    public synchronized int recoverAutosaves(int historyLimit) {
        int recovered = 0;
        for (Path dir : profileDirs()) {
            Path file = dir.resolve("autosave.json");
            if (!Files.exists(file)) continue;
            LogoffSnapshot snap = read(file, LogoffSnapshot.class);
            LogoffSnapshot last = read(dir.resolve("last_logoff.json"), LogoffSnapshot.class);
            if (snap != null && snap.profileKey != null
                && (last == null || last.timestampEpochMs < snap.timestampEpochMs)) {
                snap.recovered = true;
                saveSnapshot(snap, historyLimit);
                recovered++;
            }
            delete(file);
        }
        return recovered;
    }

    public synchronized LogoffSnapshot latest(String key) {
        return key == null ? null : read(dir(key).resolve("last_logoff.json"), LogoffSnapshot.class);
    }

    /** Latest snapshot of every known server or world, newest first. */
    public synchronized List<LogoffSnapshot> latestPerProfile() {
        List<LogoffSnapshot> out = new ArrayList<>();
        for (Path dir : profileDirs()) {
            LogoffSnapshot s = read(dir.resolve("last_logoff.json"), LogoffSnapshot.class);
            if (s != null && s.profileKey != null) out.add(s);
        }
        out.sort(Comparator.comparingLong((LogoffSnapshot s) -> s.timestampEpochMs).reversed());
        return out;
    }

    /** All kept snapshots of one profile, newest first. */
    public synchronized List<LogoffSnapshot> history(String key) {
        List<LogoffSnapshot> out = new ArrayList<>();
        for (Path p : historyFiles(key)) {
            LogoffSnapshot s = read(p, LogoffSnapshot.class);
            if (s != null) out.add(s);
        }
        return out;
    }

    private List<Path> historyFiles(String key) {
        List<Path> files = list(dir(key).resolve("history"));
        files.removeIf(p -> !p.getFileName().toString().matches("\\d+\\.json"));
        files.sort(Comparator.comparingLong(ProfileStore::fileTime).reversed());
        return files;
    }

    private static long fileTime(Path p) {
        String n = p.getFileName().toString();
        return Long.parseLong(n.substring(0, n.length() - 5));
    }

    /** Pre-1.1 installs only have the root snapshot. Give it a profile if its server is known. */
    public synchronized void migrateLegacySnapshot(int historyLimit) {
        LogoffSnapshot legacy = read(root.resolve("last_logoff.json"), LogoffSnapshot.class);
        if (legacy == null || legacy.profileKey != null) return;
        legacy.profileKey = serverKey(legacy.serverAddress);
        if (legacy.profileKey != null && latest(legacy.profileKey) == null) saveSnapshot(legacy, historyLimit);
    }

    // ---- Plans ----

    public synchronized ReorderPlan loadPlan(String key) {
        return key == null ? null : read(dir(key).resolve("plan.json"), ReorderPlan.class);
    }

    public synchronized boolean savePlan(ReorderPlan plan) {
        return plan != null && plan.profileKey != null && write(dir(plan.profileKey).resolve("plan.json"), plan);
    }

    public synchronized void disarm(String key) {
        ReorderPlan plan = loadPlan(key);
        if (plan != null && plan.armed) {
            plan.armed = false;
            savePlan(plan);
        }
    }

    public synchronized boolean anyArmed() {
        for (Path dir : profileDirs()) {
            if (isArmed(read(dir.resolve("plan.json"), ReorderPlan.class))) return true;
        }
        return false;
    }

    public static boolean isArmed(ReorderPlan plan) {
        return plan != null && plan.armed && plan.swaps != null && !plan.swaps.isEmpty();
    }

    /**
     * Moves an armed studio plan from the root folder into its profile. A plan that names no server
     * belongs to the last snapshot, which is what the studio plans against.
     */
    public synchronized void importStudioPlan() {
        Path file = root.resolve("slotguard_plan.json");
        ReorderPlan plan = read(file, ReorderPlan.class);
        if (!isArmed(plan)) return;
        if (plan.profileKey == null) plan.profileKey = serverKey(plan.serverAddress);
        if (plan.profileKey == null && plan.serverAddress == null) {
            LogoffSnapshot last = read(root.resolve("last_logoff.json"), LogoffSnapshot.class);
            if (last != null) {
                plan.profileKey = last.profileKey;
                plan.serverAddress = last.serverAddress;
            }
        }
        if (plan.profileKey == null) {
            LOGGER.warn("[SlotGuard] Ignoring slotguard_plan.json: cannot tell which server or world it is for");
            return;
        }
        if (savePlan(plan)) {
            try {
                Files.move(file, root.resolve("slotguard_plan.imported.json"), StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException e) {
                LOGGER.error("[SlotGuard] Failed to retire imported plan", e);
            }
        }
    }

    // ---- Files ----

    private List<Path> profileDirs() {
        List<Path> dirs = list(profiles);
        dirs.removeIf(p -> !Files.isDirectory(p));
        return dirs;
    }

    private static List<Path> list(Path dir) {
        if (!Files.isDirectory(dir)) return new ArrayList<>();
        try (Stream<Path> s = Files.list(dir)) {
            return new ArrayList<>(s.toList());
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to list {}", dir, e);
            return new ArrayList<>();
        }
    }

    static <T> T read(Path file, Class<T> type) {
        if (!Files.exists(file)) return null;
        try {
            return GSON.fromJson(Files.readString(file, StandardCharsets.UTF_8), type);
        } catch (Exception e) {
            LOGGER.error("[SlotGuard] Failed to read {}", file, e);
            return null;
        }
    }

    /** Writes via a temp file so a crash cannot leave half a JSON document behind. */
    static boolean write(Path file, Object value) {
        try {
            Files.createDirectories(file.getParent());
            Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
            Files.writeString(tmp, GSON.toJson(value), StandardCharsets.UTF_8);
            try {
                Files.move(tmp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
            }
            return true;
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to write {}", file, e);
            return false;
        }
    }

    private static void delete(Path file) {
        try {
            Files.deleteIfExists(file);
        } catch (IOException e) {
            LOGGER.error("[SlotGuard] Failed to delete {}", file, e);
        }
    }
}
