import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Download,
  Play,
  RotateCcw,
  ShieldAlert,
  Upload,
  Zap,
} from 'lucide-react';
import type { LogoffSnapshot, ReorderPlan, SlotEntry, SpeedMode, SwapStep } from '../types/slotguard';
import {
  countClickPackets,
  formatSlotName,
  isSlotEmpty,
  shortItemLabel,
  simulateExecutionTimeline,
  SPEED_MODE_CONFIG,
  speedModeFromTickDelay,
  toContainerSlot,
  usesHotbarShortcut,
} from '../utils/swapPlanner';
import { ItemIcon } from './ItemIcon';

interface InventoryPlannerViewProps {
  snapshot: LogoffSnapshot;
  draftSlots: SlotEntry[];
  plan: ReorderPlan;
  selectedSlot: number | null;
  onSelectSlot: (slotIndex: number) => void;
  onEscapeSort: () => void;
  onResetDraft: () => void;
  onToggleArmed: () => void;
  onUpdatePlanSettings: (patch: Partial<Pick<ReorderPlan, 'tickDelay' | 'abortIfHpBelow' | 'verifyItemIds'>>) => void;
  onExportPlan: () => void;
  onOpenImportModal: () => void;
  onCopyCoords: () => void;
  coordsCopied: boolean;
}

const ARMOR_SLOTS = [39, 38, 37, 36]; // Helmet, Chestplate, Leggings, Boots
const HOTBAR_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const MAIN_ROWS = [
  [9, 10, 11, 12, 13, 14, 15, 16, 17],
  [18, 19, 20, 21, 22, 23, 24, 25, 26],
  [27, 28, 29, 30, 31, 32, 33, 34, 35],
];

const ABORT_OPTIONS = [0, 4, 8, 12];

export const InventoryPlannerView: React.FC<InventoryPlannerViewProps> = ({
  snapshot,
  draftSlots,
  plan,
  selectedSlot,
  onSelectSlot,
  onEscapeSort,
  onResetDraft,
  onToggleArmed,
  onUpdatePlanSettings,
  onExportPlan,
  onOpenImportModal,
  onCopyCoords,
  coordsCopied,
}) => {
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const [showSimulator, setShowSimulator] = useState(false);
  const [simHp, setSimHp] = useState(snapshot.health);

  const slotMap = useMemo(() => {
    const map = new Map<number, SlotEntry>();
    draftSlots.forEach((s) => map.set(s.index, s));
    return map;
  }, [draftSlots]);

  const changedIndices = useMemo(() => {
    const set = new Set<number>();
    plan.swaps.forEach((step) => {
      set.add(step.fromInventoryIndex);
      set.add(step.toInventoryIndex);
    });
    return set;
  }, [plan.swaps]);

  const totalPackets = useMemo(() => countClickPackets(plan.swaps), [plan.swaps]);
  const currentSpeedMode = speedModeFromTickDelay(plan.tickDelay);

  const timeline = useMemo(
    () => (showSimulator ? simulateExecutionTimeline(plan, simHp) : []),
    [showSimulator, plan, simHp]
  );

  const activeHazardList = useMemo(() => {
    const list: { label: string; severity: 'critical' | 'warning' }[] = [];
    if (snapshot.inLava) list.push({ label: 'Submerged in lava', severity: 'critical' });
    if (snapshot.onFireSeconds > 0)
      list.push({ label: `Burning ${snapshot.onFireSeconds.toFixed(1)}s`, severity: 'warning' });
    if (snapshot.fallDistanceBlocks > 2)
      list.push({ label: `Fall ${snapshot.fallDistanceBlocks.toFixed(1)}m`, severity: 'critical' });
    if (snapshot.isGliding) list.push({ label: 'Elytra gliding', severity: 'warning' });
    return list;
  }, [snapshot]);

  const inspectedSlotIndex = hoveredSlot ?? selectedSlot;
  const inspectedEntry = inspectedSlotIndex !== null ? slotMap.get(inspectedSlotIndex) : undefined;

  const renderSlotCell = (slotIndex: number) => {
    const entry = slotMap.get(slotIndex);
    const empty = isSlotEmpty(entry);
    const isSelected = selectedSlot === slotIndex;
    const isQueued = changedIndices.has(slotIndex);
    const label = !empty
      ? `${entry!.displayName || shortItemLabel(entry!.itemId)} x${entry!.count}, ${formatSlotName(slotIndex)}`
      : `Empty ${formatSlotName(slotIndex)}`;

    return (
      <button
        key={slotIndex}
        type="button"
        onClick={() => onSelectSlot(slotIndex)}
        onMouseEnter={() => setHoveredSlot(slotIndex)}
        onMouseLeave={() => setHoveredSlot((prev) => (prev === slotIndex ? null : prev))}
        aria-label={label}
        aria-pressed={isSelected}
        className={`relative flex h-12 w-full min-w-[44px] items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400 sm:h-13 ${
          isSelected
            ? 'border-emerald-400 bg-emerald-500/15'
            : isQueued
              ? 'border-amber-500/70 bg-amber-500/10 hover:bg-amber-500/15'
              : 'border-[#232B38] bg-[#0C0F14] hover:border-[#39465B] hover:bg-[#171E29]'
        }`}
      >
        {!empty && entry && (
          <>
            <ItemIcon itemId={entry.itemId} size={28} />
            {entry.enchanted && (
              <span
                className="pointer-events-none absolute top-0.5 right-1 text-[9px] font-semibold text-fuchsia-300"
                title="Enchanted"
              >
                +
              </span>
            )}
            {entry.count > 1 && (
              <span className="pointer-events-none absolute right-1 bottom-0.5 font-mono text-[11px] font-semibold text-[#E6EDF3] tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                {entry.count}
              </span>
            )}
            {entry.maxDamage > 0 && entry.durabilityPercent < 98 && (
              <span className="pointer-events-none absolute inset-x-1.5 bottom-1 h-0.5 overflow-hidden rounded-full bg-black/70">
                <span
                  className={`block h-full ${
                    entry.durabilityPercent <= 30
                      ? 'bg-red-500'
                      : entry.durabilityPercent <= 65
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{ width: `${entry.durabilityPercent}%` }}
                />
              </span>
            )}
          </>
        )}
        {slotIndex < 9 && (
          <span className="pointer-events-none absolute top-0.5 left-1 font-mono text-[9px] text-[#64748B] tabular-nums">
            {slotIndex + 1}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Compact snapshot status line (zero-pill metadata) */}
      <div className="flex flex-col gap-4 border-b border-[#232B38] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6EDF3] sm:text-3xl">
            Relog Inventory Planner
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-[#94A3B8] tabular-nums">
            <span>{snapshot.dimension.replace('minecraft:', '')}</span>
            <span aria-hidden="true">·</span>
            <span>
              X {snapshot.x.toFixed(1)} Y {snapshot.y.toFixed(1)} Z {snapshot.z.toFixed(1)}
            </span>
            <span aria-hidden="true">·</span>
            <span className={snapshot.health <= 8 ? 'font-medium text-red-400' : 'text-[#CBD5E1]'}>
              HP {snapshot.health.toFixed(1)}/{snapshot.maxHealth}
              {snapshot.absorption > 0 ? ` (+${snapshot.absorption.toFixed(1)})` : ''}
            </span>
            <span aria-hidden="true">·</span>
            <span>Food {snapshot.foodLevel}/20</span>
            <span aria-hidden="true">·</span>
            <span>Air {snapshot.airBubbles}/10</span>
            <span aria-hidden="true">·</span>
            <span>XP {snapshot.xpLevel}</span>
          </div>
          {activeHazardList.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs font-medium">
              {activeHazardList.map((h) => (
                <span
                  key={h.label}
                  className={h.severity === 'critical' ? 'text-red-400' : 'text-amber-400'}
                >
                  {h.label}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCopyCoords}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131820] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
          >
            {coordsCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {coordsCopied ? 'Copied Coords' : 'Copy Coords'}
          </button>
          <button
            type="button"
            onClick={onOpenImportModal}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131820] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={onExportPlan}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131820] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
          >
            <Download className="h-3.5 w-3.5" />
            Export Plan
          </button>
        </div>
      </div>

      {/* Main 2-column workbench */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Left: Inventory Grid */}
        <section className="rounded-lg border border-[#232B38] bg-[#131820] p-4 sm:p-5 xl:col-span-7">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#E6EDF3]">
                Title-Screen Inventory Grid
              </h2>
              <p className="mt-0.5 text-xs text-[#94A3B8]">
                Click any two slots to stage a swap. The solver keeps only the minimum cycle steps.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onEscapeSort}
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-emerald-300 transition-colors hover:bg-emerald-500/20"
              >
                <Zap className="h-3.5 w-3.5" />
                Escape Sort
              </button>
              <button
                type="button"
                onClick={onResetDraft}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#0C0F14] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Clear Queue
              </button>
            </div>
          </div>

          {/* Armor + Offhand row */}
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-[#232B38] pb-4">
            <div className="flex-1">
              <div className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
                Armor (39–36)
              </div>
              <div className="grid max-w-[260px] grid-cols-4 gap-1.5">
                {ARMOR_SLOTS.map((idx) => renderSlotCell(idx))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
                Offhand (40)
              </div>
              <div className="w-[62px]">{renderSlotCell(40)}</div>
            </div>
          </div>

          {/* Main Inventory 9x3 */}
          <div className="mb-3">
            <div className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
              Main Inventory (9–35)
            </div>
            <div className="space-y-1.5">
              {MAIN_ROWS.map((row, rowIndex) => (
                <div key={rowIndex} className="grid grid-cols-9 gap-1.5 overflow-x-auto">
                  {row.map((idx) => renderSlotCell(idx))}
                </div>
              ))}
            </div>
          </div>

          {/* Hotbar 0..8 */}
          <div className="border-t border-[#232B38] pt-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[#94A3B8]">
              <span>Hotbar (0–8 → container 36–44)</span>
              {selectedSlot !== null && (
                <span className="text-emerald-400">
                  Selected: {formatSlotName(selectedSlot)} — pick destination
                </span>
              )}
            </div>
            <div className="grid grid-cols-9 gap-1.5">
              {HOTBAR_SLOTS.map((idx) => renderSlotCell(idx))}
            </div>
          </div>

          {/* Live Slot Inspector bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#232B38] pt-3 text-xs">
            {inspectedSlotIndex !== null ? (
              <>
                <div className="flex items-center gap-2.5 text-[#E6EDF3]">
                  {inspectedEntry && !isSlotEmpty(inspectedEntry) ? (
                    <>
                      <ItemIcon itemId={inspectedEntry.itemId} size={20} />
                      <span className="font-medium">
                        {inspectedEntry.displayName || shortItemLabel(inspectedEntry.itemId)}
                      </span>
                      <span className="font-mono text-[#94A3B8]">
                        {inspectedEntry.itemId}
                      </span>
                      {inspectedEntry.maxDamage > 0 && (
                        <span className="font-mono text-[#CBD5E1] tabular-nums">
                          · {inspectedEntry.durabilityPercent}% dur
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[#94A3B8]">
                      Empty slot ({formatSlotName(inspectedSlotIndex)})
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                  inv {inspectedSlotIndex} → container {toContainerSlot(inspectedSlotIndex)}
                </span>
              </>
            ) : (
              <span className="text-[#94A3B8]">
                Hover or select a slot to inspect its item ID, durability, and container mapping.
              </span>
            )}
          </div>
        </section>

        {/* Right: Cycle-Minimized Swap Queue & Guards */}
        <section className="rounded-lg border border-[#232B38] bg-[#131820] p-4 sm:p-5 xl:col-span-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#E6EDF3]">
                Swap Queue & Join Guards
              </h2>
              <p className="mt-0.5 font-mono text-xs text-[#94A3B8] tabular-nums">
                {plan.swaps.length} minimal swap{plan.swaps.length === 1 ? '' : 's'} · {totalPackets} click packet{totalPackets === 1 ? '' : 's'} · {plan.joinWarmupTicks}t warmup
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleArmed}
              disabled={plan.swaps.length === 0 && !plan.armed}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                plan.armed
                  ? 'bg-emerald-500 text-[#052E16] hover:bg-emerald-400'
                  : 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              }`}
            >
              {plan.armed ? <Check className="h-3.5 w-3.5" /> : <ArrowLeftRight className="h-3.5 w-3.5" />}
              {plan.armed ? 'Armed for Join' : 'Arm Instant'}
            </button>
          </div>

          {/* Speed Mode segmented control */}
          <div className="mb-4 space-y-1.5">
            <label className="text-[11px] font-medium text-[#94A3B8]">
              Tick Delay Speed
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-md border border-[#232B38] bg-[#0C0F14] p-1">
              {(['INSTANT_BURST', 'BALANCED', 'SAFE_STEALTH'] as SpeedMode[]).map((mode) => {
                const cfg = SPEED_MODE_CONFIG[mode];
                const active = currentSpeedMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdatePlanSettings({ tickDelay: cfg.tickDelay })}
                    className={`rounded px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#1F2937] text-[#E6EDF3]'
                        : 'text-[#94A3B8] hover:text-[#CBD5E1]'
                    }`}
                  >
                    {cfg.shortLabel}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#94A3B8]">
              {SPEED_MODE_CONFIG[currentSpeedMode].description}
            </p>
          </div>

          {/* Abort HP Guard & Exact Item ID Verification */}
          <div className="mb-4 grid grid-cols-1 gap-3 border-y border-[#232B38] py-3.5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
                Abort if HP at or below
              </div>
              <div className="grid grid-cols-4 gap-1">
                {ABORT_OPTIONS.map((hp) => {
                  const active = plan.abortIfHpBelow === hp;
                  return (
                    <button
                      key={hp}
                      type="button"
                      onClick={() => onUpdatePlanSettings({ abortIfHpBelow: hp })}
                      className={`rounded border px-1.5 py-1.5 font-mono text-[11px] tabular-nums transition-colors ${
                        active
                          ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                          : 'border-[#232B38] bg-[#0C0F14] text-[#94A3B8] hover:text-[#E6EDF3]'
                      }`}
                    >
                      {hp === 0 ? 'Off' : `${hp}HP`}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col justify-between">
              <div className="mb-1.5 text-[11px] font-medium text-[#94A3B8]">
                Packet Safety Check
              </div>
              <button
                type="button"
                onClick={() => onUpdatePlanSettings({ verifyItemIds: !plan.verifyItemIds })}
                aria-pressed={plan.verifyItemIds}
                className={`flex items-center justify-between rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                  plan.verifyItemIds
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                    : 'border-[#232B38] bg-[#0C0F14] text-[#94A3B8]'
                }`}
              >
                <span>Verify Item IDs</span>
                <span className="font-mono text-[11px]">
                  {plan.verifyItemIds ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>

          {/* Swap list */}
          <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
            {plan.swaps.length === 0 ? (
              <div className="rounded-md border border-dashed border-[#232B38] bg-[#0C0F14] px-4 py-8 text-center">
                <p className="text-sm font-medium text-[#CBD5E1]">No swaps queued</p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Click two slots on the grid, click Escape Sort, or apply a preset to generate a minimal swap cycle.
                </p>
              </div>
            ) : (
              plan.swaps.map((step: SwapStep, index: number) => {
                const isHotbar = usesHotbarShortcut(step);
                const fromC = toContainerSlot(step.fromInventoryIndex);
                const toC = toContainerSlot(step.toInventoryIndex);
                return (
                  <div
                    key={`${step.fromInventoryIndex}-${step.toInventoryIndex}-${index}`}
                    className="flex items-center justify-between gap-2 rounded-md border border-[#232B38] bg-[#0C0F14] px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                        {index + 1}.
                      </span>
                      <ItemIcon itemId={step.expectedFromItemId} size={18} />
                      <div className="min-w-0 truncate font-medium text-[#E6EDF3]">
                        {formatSlotName(step.fromInventoryIndex)} ↔ {formatSlotName(step.toInventoryIndex)}
                      </div>
                      <ItemIcon itemId={step.expectedToItemId} size={18} />
                    </div>
                    <div className="shrink-0 font-mono text-[11px] text-[#94A3B8] tabular-nums">
                      c{fromC}↔c{toC} · {isHotbar ? 'SWAP (1)' : 'PICKUP (3)'}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Join Execution Simulator toggle */}
          <div className="mt-4 border-t border-[#232B38] pt-3.5">
            <button
              type="button"
              onClick={() => {
                setSimHp(snapshot.health);
                setShowSimulator((v) => !v);
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-[#232B38] bg-[#0C0F14] px-3 py-2 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
            >
              <Play className="h-3.5 w-3.5" />
              {showSimulator ? 'Hide Join Execution Trace' : 'Simulate Server Join Execution'}
            </button>

            {showSimulator && (
              <div className="mt-3 space-y-3 rounded-md border border-[#232B38] bg-[#0C0F14] p-3">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="sim-hp-slider" className="text-xs font-medium text-[#CBD5E1]">
                    Simulated HP at join
                  </label>
                  <span className="font-mono text-xs text-[#E6EDF3] tabular-nums">
                    {simHp.toFixed(1)} / {snapshot.maxHealth}
                  </span>
                </div>
                <input
                  id="sim-hp-slider"
                  type="range"
                  min={1}
                  max={snapshot.maxHealth}
                  step={0.5}
                  value={simHp}
                  onChange={(e) => setSimHp(parseFloat(e.target.value))}
                  className="w-full accent-emerald-500"
                />
                <div className="max-h-40 space-y-1 overflow-y-auto font-mono text-[11px] tabular-nums">
                  {timeline.map((ev, i) => (
                    <div
                      key={i}
                      className={`flex items-start gap-2 ${
                        ev.aborted
                          ? 'text-red-400'
                          : ev.phase === 'complete'
                            ? 'text-emerald-400'
                            : ev.phase === 'warmup'
                              ? 'text-[#64748B]'
                              : 'text-[#CBD5E1]'
                      }`}
                    >
                      <span className="shrink-0 text-[#64748B]">t+{ev.tick}</span>
                      <span>
                        {ev.aborted && <ShieldAlert className="mr-1 inline h-3 w-3" />}
                        {ev.description}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
