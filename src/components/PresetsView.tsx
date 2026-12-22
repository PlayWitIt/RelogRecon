import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { LogoffSnapshot, TacticalPreset } from '../types/slotguard';
import { applyPresetRules, computeSwapPlan, countClickPackets, formatSlotName } from '../utils/swapPlanner';
import { ItemIcon } from './ItemIcon';

interface PresetsViewProps {
  snapshot: LogoffSnapshot;
  presets: TacticalPreset[];
  activePresetId: string | null;
  onApplyPreset: (presetId: string) => void;
}

export const PresetsView: React.FC<PresetsViewProps> = ({
  snapshot,
  presets,
  activePresetId,
  onApplyPreset,
}) => {
  return (
    <div className="space-y-6">
      <div className="border-b border-[#232B38] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#E6EDF3] sm:text-3xl">
          Tactical Loadout Presets
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Each preset computes the minimum cycle swaps required against your currently loaded log-off snapshot.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {presets.map((preset) => {
          const previewSlots = applyPresetRules(snapshot.slots, preset.rules);
          const swaps = computeSwapPlan(snapshot.slots, previewSlots);
          const packets = countClickPackets(swaps);
          const isCurrent = activePresetId === preset.id;

          return (
            <article
              key={preset.id}
              className={`flex flex-col justify-between rounded-lg border p-5 transition-colors ${
                isCurrent
                  ? 'border-emerald-500/60 bg-[#131D1B]'
                  : 'border-[#232B38] bg-[#131820]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[#E6EDF3]">{preset.name}</h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">{preset.tagline}</p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-[#CBD5E1] tabular-nums">
                    {swaps.length} swaps · {packets} pkts
                  </span>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[#94A3B8]">
                  {preset.situation}
                </p>

                <div className="mt-4 divide-y divide-[#232B38] border-t border-[#232B38]">
                  {preset.rules.map((rule) => {
                    const matched = snapshot.slots.find((s) =>
                      rule.preferredItemIds.includes(s.itemId)
                    );
                    const targetItemId = matched ? matched.itemId : rule.preferredItemIds[0];
                    return (
                      <div
                        key={`${preset.id}-${rule.targetSlot}`}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <ItemIcon itemId={targetItemId} size={18} />
                          <span className="text-[#E6EDF3]">{rule.label}</span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                          <span className={matched ? 'text-emerald-400' : 'text-[#64748B]'}>
                            {matched ? 'Available' : 'Missing'}
                          </span>
                          <span aria-hidden="true" className="text-[#334155]">·</span>
                          <span className="text-[#94A3B8]">{formatSlotName(rule.targetSlot)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end border-t border-[#232B38] pt-4">
                <button
                  type="button"
                  onClick={() => onApplyPreset(preset.id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#052E16] transition-colors hover:bg-emerald-400"
                >
                  Apply & Review Queue
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
