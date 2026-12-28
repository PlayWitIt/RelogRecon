// The mod's real sources, bundled as text, so the studio always shows what is actually built.
import workflowSource from '../../.github/workflows/release-fabric-mod.yml?raw';
import gradlePropertiesSource from '../../fabric-mod/gradle.properties?raw';
import settingsGradle from '../../fabric-mod/settings.gradle?raw';
import buildGradle from '../../fabric-mod/build.gradle?raw';
import fabricModJson from '../../fabric-mod/src/main/resources/fabric.mod.json?raw';
import langJson from '../../fabric-mod/src/main/resources/assets/slotguard/lang/en_us.json?raw';
import snapshotModelsJava from '../../fabric-mod/src/main/java/net/slotguard/SnapshotModels.java?raw';
import swapPlannerJava from '../../fabric-mod/src/main/java/net/slotguard/SwapPlanner.java?raw';
import presetsJava from '../../fabric-mod/src/main/java/net/slotguard/Presets.java?raw';
import relogAdvisorJava from '../../fabric-mod/src/main/java/net/slotguard/RelogAdvisor.java?raw';
import profileStoreJava from '../../fabric-mod/src/main/java/net/slotguard/ProfileStore.java?raw';
import snapshotCaptureJava from '../../fabric-mod/src/main/java/net/slotguard/SnapshotCapture.java?raw';
import swapExecutorJava from '../../fabric-mod/src/main/java/net/slotguard/SwapExecutor.java?raw';
import slotGuardClientModJava from '../../fabric-mod/src/main/java/net/slotguard/SlotGuardClientMod.java?raw';
import logoffSnapshotScreenJava from '../../fabric-mod/src/main/java/net/slotguard/LogoffSnapshotScreen.java?raw';
import slotGuardOptionsScreenJava from '../../fabric-mod/src/main/java/net/slotguard/SlotGuardOptionsScreen.java?raw';
import savePresetScreenJava from '../../fabric-mod/src/main/java/net/slotguard/SavePresetScreen.java?raw';
import modMenuIntegrationJava from '../../fabric-mod/src/main/java/net/slotguard/ModMenuIntegration.java?raw';
import logicTestJava from '../../fabric-mod/src/test/java/net/slotguard/SlotGuardLogicTest.java?raw';

export type RepoLayoutMode = 'subfolder' | 'root';

export interface ModSourceFile {
  path: string;
  label: string;
  language: 'java' | 'gradle' | 'properties' | 'json' | 'yaml' | 'markdown';
  category: 'workflow' | 'build' | 'java' | 'resources' | 'docs';
  summary: string;
  content: string;
}

export interface ModBundleOptions {
  layout: RepoLayoutMode;
  modVersion: string;
  minecraftVersion?: string;
}

function prefixPath(layout: RepoLayoutMode, relPath: string): string {
  if (relPath.startsWith('.github/') || relPath === 'README.md') return relPath;
  return layout === 'subfolder' ? `fabric-mod/${relPath}` : relPath;
}

export function buildFabricModFiles(options: ModBundleOptions): ModSourceFile[] {
  const { layout, modVersion } = options;
  const cleanVersion = modVersion.replace(/^v/, '').trim() || '1.0.0';
  const workDir = layout === 'subfolder' ? 'fabric-mod' : '.';
  const libsPath = layout === 'subfolder' ? 'fabric-mod/build/libs' : 'build/libs';

  const workflowYaml = workflowSource
    .replaceAll('fabric-mod/build/libs', libsPath)
    .replace('working-directory: fabric-mod', `working-directory: ${workDir}`)
    .replace(/e\.g\. v[\d.]+/, `e.g. v${cleanVersion}`);
  const gradleProperties = gradlePropertiesSource.replace(/^mod_version=.*$/m, `mod_version=${cleanVersion}`);

  const readmeMd = `# SlotGuard (Fabric 1.21.11 Client Mod)

Client-side Minecraft **1.21.11** Fabric mod that captures your exact inventory and **Relog Intel** on disconnect, exposes it directly from the Title Screen, and executes a **cycle-minimized** queue of slot swaps on server join.

## Stack & Versions
- Minecraft: \`1.21.11\`
- Yarn Mappings: \`1.21.11+build.6\`
- Fabric Loader: \`0.20.1\` (\`>=0.18.0\`)
- Fabric API: \`0.141.7+1.21.11\`
- Fabric Loom: \`1.15.5\`
- Java: \`21\`
- Gradle: \`9.2.1\`

## Build & Release
Push this directory (${workDir === '.' ? 'at repository root' : 'under `fabric-mod/`'}) along with \`.github/workflows/release-fabric-mod.yml\`, then push a version tag:

\`\`\`bash
git add .
git commit -m "feat: SlotGuard Fabric 1.21.11 v${cleanVersion}"
git tag v${cleanVersion}
git push origin HEAD --tags
\`\`\`

The hardened workflow builds with Temurin JDK 21 + Gradle 9.2.1, stages **only the remapped runtime JAR** (excluding \`-sources.jar\`, \`-dev.jar\`, and \`-javadoc.jar\`), generates \`SHA256SUMS.txt\`, and publishes the GitHub Release.

## Runtime Files (\`.minecraft/config/slotguard/\`)
- \`settings.json\` — Speed, safety, autosave, automatic presets and saved layouts. Editable in game (planner → Options, or Mod Menu).
- \`profiles/<server or world>/\` — Latest snapshot, armed plan and snapshot history, kept separately per server and world.
- \`last_logoff.json\` — Copy of the most recent snapshot, for importing into the studio.
- \`slotguard_plan.json\` — Drop a plan exported from the studio here. It is picked up at the title screen or on join, and only runs on the server its snapshot came from.

## Keys
- \`K\` stops a running plan, \`J\` undoes the last one. Both can be changed in Controls.
- In the planner: drag items, or hover and press \`1\`-\`9\` / \`F\`. \`Ctrl+Z\` / \`Ctrl+Y\` undo and redo.
`;

  return [
    {
      path: '.github/workflows/release-fabric-mod.yml',
      label: 'release-fabric-mod.yml',
      language: 'yaml',
      category: 'workflow',
      summary: 'Hardened GitHub Actions release workflow uploading only the remapped runtime JAR + SHA256 checksums.',
      content: workflowYaml,
    },
    {
      path: prefixPath(layout, 'gradle.properties'),
      label: 'gradle.properties',
      language: 'properties',
      category: 'build',
      summary: 'Pinned MC 1.21.11, Yarn 1.21.11+build.6, Loader 0.20.1, Fabric API 0.141.7+1.21.11, and mod version.',
      content: gradleProperties,
    },
    {
      path: prefixPath(layout, 'settings.gradle'),
      label: 'settings.gradle',
      language: 'gradle',
      category: 'build',
      summary: 'Configures the Fabric Maven repository and root project name slotguard-fabric.',
      content: settingsGradle,
    },
    {
      path: prefixPath(layout, 'build.gradle'),
      label: 'build.gradle',
      language: 'gradle',
      category: 'build',
      summary: 'Fabric Loom 1.15.5 build targeting Java 21 with sources JAR enabled.',
      content: buildGradle,
    },
    {
      path: prefixPath(layout, 'src/main/resources/fabric.mod.json'),
      label: 'fabric.mod.json',
      language: 'json',
      category: 'resources',
      summary: 'Client-only Fabric mod manifest registering net.slotguard.SlotGuardClientMod.',
      content: fabricModJson,
    },
    {
      path: prefixPath(layout, 'src/main/resources/assets/slotguard/lang/en_us.json'),
      label: 'en_us.json',
      language: 'json',
      category: 'resources',
      summary: 'Key binding names.',
      content: langJson,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SnapshotModels.java'),
      label: 'SnapshotModels.java',
      language: 'java',
      category: 'java',
      summary: 'Snapshot, plan, preset and settings data, plus the inventory-to-container slot mapping.',
      content: snapshotModelsJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SwapPlanner.java'),
      label: 'SwapPlanner.java',
      language: 'java',
      category: 'java',
      summary: 'Minimal swap solver, preset rule engine and compass math.',
      content: swapPlannerJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/Presets.java'),
      label: 'Presets.java',
      language: 'java',
      category: 'java',
      summary: 'Built-in loadouts.',
      content: presetsJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/RelogAdvisor.java'),
      label: 'RelogAdvisor.java',
      language: 'java',
      category: 'java',
      summary: 'Hazard warnings and conditions for automatic presets.',
      content: relogAdvisorJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/ProfileStore.java'),
      label: 'ProfileStore.java',
      language: 'java',
      category: 'java',
      summary: 'Per-server snapshots, plans, history and crash recovery.',
      content: profileStoreJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SnapshotCapture.java'),
      label: 'SnapshotCapture.java',
      language: 'java',
      category: 'java',
      summary: 'Reads inventory, vitals, effects and nearby entities.',
      content: snapshotCaptureJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SwapExecutor.java'),
      label: 'SwapExecutor.java',
      language: 'java',
      category: 'java',
      summary: 'Runs a plan: waits for the inventory, verifies items, reports results, stops and undoes.',
      content: swapExecutorJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SlotGuardClientMod.java'),
      label: 'SlotGuardClientMod.java',
      language: 'java',
      category: 'java',
      summary: 'Entry point: title button, join and disconnect handling, keys, autosave.',
      content: slotGuardClientModJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/LogoffSnapshotScreen.java'),
      label: 'LogoffSnapshotScreen.java',
      language: 'java',
      category: 'java',
      summary: 'Planner screen: drag and drop, presets, radar, threats, history.',
      content: logoffSnapshotScreenJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SlotGuardOptionsScreen.java'),
      label: 'SlotGuardOptionsScreen.java',
      language: 'java',
      category: 'java',
      summary: 'Settings screen.',
      content: slotGuardOptionsScreenJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/SavePresetScreen.java'),
      label: 'SavePresetScreen.java',
      language: 'java',
      category: 'java',
      summary: 'Names a saved layout.',
      content: savePresetScreenJava,
    },
    {
      path: prefixPath(layout, 'src/main/java/net/slotguard/ModMenuIntegration.java'),
      label: 'ModMenuIntegration.java',
      language: 'java',
      category: 'java',
      summary: 'Mod Menu settings entry.',
      content: modMenuIntegrationJava,
    },
    {
      path: prefixPath(layout, 'src/test/java/net/slotguard/SlotGuardLogicTest.java'),
      label: 'SlotGuardLogicTest.java',
      language: 'java',
      category: 'java',
      summary: 'Unit tests for planning, presets, conditions and storage.',
      content: logicTestJava,
    },
    {
      path: 'README.md',
      label: 'README.md',
      language: 'markdown',
      category: 'docs',
      summary: 'Build, release tagging, and runtime config file reference.',
      content: readmeMd,
    },
  ];
}
