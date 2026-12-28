import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { LogoffSnapshot, ReorderPlan, SlotEntry } from './types/slotguard';
import { BUILT_IN_SCENARIOS, TACTICAL_PRESETS } from './data/scenarios';
import {
  applyPresetRules,
  buildEscapeSort,
  computeSwapPlan,
  normalizeSlots,
  serializePlanJson,
  swapSlotEntries,
} from './utils/swapPlanner';
import { InventoryPlannerView } from './components/InventoryPlannerView';
import { RelogIntelView } from './components/RelogIntelView';
import { PresetsView } from './components/PresetsView';
import { FabricModStudioView } from './components/FabricModStudioView';
import { JsonBridgeModal } from './components/JsonBridgeModal';

type AppTab = 'planner' | 'intel' | 'presets' | 'mod';

const STORAGE_KEY = 'slotguard_workspace_v1';

interface PersistedState {
  scenarioId: string;
  snapshot: LogoffSnapshot;
  draftSlots: SlotEntry[];
  armed: boolean;
  tickDelay: number;
  abortIfHpBelow: number;
  verifyItemIds: boolean;
  activePresetId: string | null;
}

function loadPersisted(): PersistedState {
  const fallback = BUILT_IN_SCENARIOS[0];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed.snapshot && Array.isArray(parsed.draftSlots)) {
        return {
          scenarioId: parsed.scenarioId ?? 'custom',
          snapshot: {
            ...parsed.snapshot,
            slots: normalizeSlots(parsed.snapshot.slots),
          },
          draftSlots: normalizeSlots(parsed.draftSlots),
          armed: Boolean(parsed.armed),
          tickDelay: typeof parsed.tickDelay === 'number' ? parsed.tickDelay : 0,
          abortIfHpBelow: typeof parsed.abortIfHpBelow === 'number' ? parsed.abortIfHpBelow : 0,
          verifyItemIds: parsed.verifyItemIds !== false,
          activePresetId: parsed.activePresetId ?? null,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    scenarioId: fallback.id,
    snapshot: fallback.snapshot,
    draftSlots: normalizeSlots(fallback.snapshot.slots),
    armed: false,
    tickDelay: 1,
    abortIfHpBelow: 0,
    verifyItemIds: true,
    activePresetId: null,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('planner');
  const [state, setState] = useState<PersistedState>(() => loadPersisted());
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [coordsCopied, setCoordsCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const swaps = useMemo(
    () => computeSwapPlan(state.snapshot.slots, state.draftSlots),
    [state.snapshot.slots, state.draftSlots]
  );

  const plan: ReorderPlan = useMemo(
    () => ({
      schemaVersion: 3,
      armed: state.armed && swaps.length > 0,
      profileKey: state.snapshot.profileKey,
      serverAddress: state.snapshot.serverAddress,
      snapshotEpochMs: state.snapshot.timestampEpochMs,
      createdAtEpochMs: Date.now(),
      sourceLabel: state.activePresetId
        ? TACTICAL_PRESETS.find((p) => p.id === state.activePresetId)?.name ?? 'Preset'
        : 'Manual',
      tickDelay: state.tickDelay,
      joinWarmupTicks: 2,
      abortIfHpBelow: state.abortIfHpBelow,
      verifyItemIds: state.verifyItemIds,
      swaps,
    }),
    [state.snapshot, state.armed, state.activePresetId, state.tickDelay, state.abortIfHpBelow, state.verifyItemIds, swaps]
  );

  const handleSelectScenario = (scenarioId: string) => {
    const scenario = BUILT_IN_SCENARIOS.find((s) => s.id === scenarioId);
    if (!scenario) return;
    setSelectedSlot(null);
    setState((prev) => ({
      ...prev,
      scenarioId: scenario.id,
      snapshot: scenario.snapshot,
      draftSlots: normalizeSlots(scenario.snapshot.slots),
      armed: false,
      activePresetId: null,
    }));
    showNotice(`Loaded scenario: ${scenario.name}`);
  };

  const handleSelectSlot = (slotIndex: number) => {
    if (selectedSlot === null) {
      setSelectedSlot(slotIndex);
      return;
    }
    if (selectedSlot === slotIndex) {
      setSelectedSlot(null);
      return;
    }
    setState((prev) => ({
      ...prev,
      draftSlots: swapSlotEntries(prev.draftSlots, selectedSlot, slotIndex),
      activePresetId: null,
      armed: false,
    }));
    setSelectedSlot(null);
  };

  const handleEscapeSort = () => {
    setSelectedSlot(null);
    setState((prev) => ({
      ...prev,
      draftSlots: buildEscapeSort(prev.draftSlots),
      activePresetId: null,
      armed: true,
    }));
    showNotice('Applied Escape Sort and armed minimal swap queue.');
  };

  const handleResetDraft = () => {
    setSelectedSlot(null);
    setState((prev) => ({
      ...prev,
      draftSlots: normalizeSlots(prev.snapshot.slots),
      armed: false,
      activePresetId: null,
    }));
    showNotice('Cleared swap queue back to log-off snapshot.');
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = TACTICAL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedSlot(null);
    setState((prev) => ({
      ...prev,
      draftSlots: applyPresetRules(prev.snapshot.slots, preset.rules),
      activePresetId: preset.id,
      armed: true,
    }));
    setActiveTab('planner');
    showNotice(`Applied "${preset.name}" — review queued swaps before export.`);
  };

  const handleUpdatePlanSettings = (
    patch: Partial<Pick<ReorderPlan, 'tickDelay' | 'abortIfHpBelow' | 'verifyItemIds'>>
  ) => {
    setState((prev) => ({
      ...prev,
      tickDelay: patch.tickDelay ?? prev.tickDelay,
      abortIfHpBelow: patch.abortIfHpBelow ?? prev.abortIfHpBelow,
      verifyItemIds: patch.verifyItemIds ?? prev.verifyItemIds,
    }));
  };

  const handleToggleArmed = () => {
    if (swaps.length === 0) return;
    setState((prev) => {
      const next = !prev.armed;
      showNotice(
        next
          ? `Armed ${swaps.length} minimal swap(s) for server join.`
          : 'Disarmed swap plan.'
      );
      return { ...prev, armed: next };
    });
  };

  const handleExportPlan = () => {
    const blob = new Blob([serializePlanJson(plan)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'slotguard_plan.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice('Exported slotguard_plan.json');
  };

  const handleImportSnapshot = (imported: LogoffSnapshot) => {
    setSelectedSlot(null);
    setState((prev) => ({
      ...prev,
      scenarioId: 'imported',
      snapshot: imported,
      draftSlots: normalizeSlots(imported.slots),
      armed: false,
      activePresetId: null,
    }));
    setActiveTab('planner');
    showNotice(`Imported snapshot (${imported.dimension.replace('minecraft:', '')})`);
  };

  const handleCopyCoords = async () => {
    const text = `${state.snapshot.x.toFixed(1)} ${state.snapshot.y.toFixed(1)} ${state.snapshot.z.toFixed(1)} (${state.snapshot.dimension})`;
    try {
      await navigator.clipboard.writeText(text);
      setCoordsCopied(true);
      setTimeout(() => setCoordsCopied(false), 1800);
    } catch {
      showNotice(`Coordinates: ${text}`);
    }
  };

  const navItems: { id: AppTab; label: string }[] = [
    { id: 'planner', label: 'Planner' },
    { id: 'intel', label: 'Relog Intel' },
    { id: 'presets', label: 'Presets' },
    { id: 'mod', label: 'Fabric Mod' },
  ];

  return (
    <div className="min-h-screen bg-[#0C0F14] text-[#E6EDF3]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#232B38] bg-[#0C0F14]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('planner')}
            className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0 text-[#E6EDF3] transition-colors hover:text-emerald-400"
          >
            SlotGuard
          </button>

          <nav className="flex items-center gap-4 overflow-x-auto sm:gap-6" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'text-[#E6EDF3]' : 'text-[#94A3B8] hover:text-[#E6EDF3]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-500" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('mod')}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 text-[#052E16] transition-colors hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Download Mod</span>
              <span className="sm:hidden">Mod</span>
            </button>
          </div>
        </div>
      </header>

      {/* Secondary Scenario Toolbar (keeps header strictly 3-zone) */}
      <div className="border-b border-[#1A2230] bg-[#0F131A]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#64748B]">Scenario</span>
            <div className="flex items-center gap-1">
              {BUILT_IN_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => handleSelectScenario(sc.id)}
                  className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    state.scenarioId === sc.id
                      ? 'bg-[#1E2736] text-[#E6EDF3]'
                      : 'text-[#94A3B8] hover:text-[#CBD5E1]'
                  }`}
                >
                  {sc.name}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 font-mono text-[11px] text-[#94A3B8] tabular-nums">
            <span>MC 1.21.11</span>
            <span aria-hidden="true">·</span>
            <span className={plan.armed ? 'text-emerald-400' : 'text-[#94A3B8]'}>
              {plan.armed ? `Armed (${swaps.length})` : `${swaps.length} queued`}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 sm:py-8">
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 flex items-center justify-between rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-200"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="ml-4 text-emerald-300/80 hover:text-emerald-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'planner' && (
          <InventoryPlannerView
            snapshot={state.snapshot}
            draftSlots={state.draftSlots}
            plan={plan}
            selectedSlot={selectedSlot}
            onSelectSlot={handleSelectSlot}
            onEscapeSort={handleEscapeSort}
            onResetDraft={handleResetDraft}
            onToggleArmed={handleToggleArmed}
            onUpdatePlanSettings={handleUpdatePlanSettings}
            onExportPlan={handleExportPlan}
            onOpenImportModal={() => setJsonModalOpen(true)}
            onCopyCoords={handleCopyCoords}
            coordsCopied={coordsCopied}
          />
        )}

        {activeTab === 'intel' && (
          <RelogIntelView
            snapshot={state.snapshot}
            onApplyPreset={handleApplyPreset}
            onCopyCoords={handleCopyCoords}
            coordsCopied={coordsCopied}
          />
        )}

        {activeTab === 'presets' && (
          <PresetsView
            snapshot={state.snapshot}
            presets={TACTICAL_PRESETS}
            activePresetId={state.activePresetId}
            onApplyPreset={handleApplyPreset}
          />
        )}

        {activeTab === 'mod' && <FabricModStudioView onShowNotice={showNotice} />}
      </main>

      <footer className="mt-8 border-t border-[#232B38] py-6">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-4 text-xs text-[#64748B] sm:px-6">
          <span>SlotGuard · Minecraft Fabric 1.21.11 client mod &amp; relog planner</span>
          <span>Local browser storage · Export JSON directly to .minecraft/config/slotguard/</span>
        </div>
      </footer>

      <JsonBridgeModal
        open={jsonModalOpen}
        snapshot={state.snapshot}
        plan={plan}
        onClose={() => setJsonModalOpen(false)}
        onImportSnapshot={handleImportSnapshot}
        onDownloadPlan={handleExportPlan}
      />
    </div>
  );
}
