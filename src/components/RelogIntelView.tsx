import React, { useMemo, useState } from 'react';
import { Check, Copy, ArrowRight } from 'lucide-react';
import type { EntityEntry, LogoffSnapshot, RelogTip } from '../types/slotguard';
import { buildRelogTips } from '../utils/swapPlanner';
import { TACTICAL_PRESETS } from '../data/scenarios';

interface RelogIntelViewProps {
  snapshot: LogoffSnapshot;
  onApplyPreset: (presetId: string) => void;
  onCopyCoords: () => void;
  coordsCopied: boolean;
}

type EntityFilter = 'ALL' | 'PLAYERS' | 'MOBS';

export const RelogIntelView: React.FC<RelogIntelViewProps> = ({
  snapshot,
  onApplyPreset,
  onCopyCoords,
  coordsCopied,
}) => {
  const [filter, setFilter] = useState<EntityFilter>('ALL');
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);

  const tips: RelogTip[] = useMemo(
    () => buildRelogTips(snapshot, TACTICAL_PRESETS),
    [snapshot]
  );

  const filteredEntities = useMemo(() => {
    return snapshot.nearbyEntities.filter((e) => {
      if (filter === 'PLAYERS') return e.type === 'player';
      if (filter === 'MOBS') return e.type !== 'player';
      return true;
    });
  }, [snapshot.nearbyEntities, filter]);

  const harmfulEffects = snapshot.effects.filter((e) => !e.beneficial);
  const beneficialEffects = snapshot.effects.filter((e) => e.beneficial);

  const radarSize = 272;
  const center = radarSize / 2;
  const maxRadius = 112;

  const plotEntity = (ent: EntityEntry) => {
    const dx = ent.x - snapshot.x;
    const dz = ent.z - snapshot.z;
    const scale = maxRadius / 32;
    const px = center + dx * scale;
    const py = center + dz * scale; // Minecraft: -Z is North (up), +Z is South (down)
    return { x: Math.max(12, Math.min(radarSize - 12, px)), y: Math.max(12, Math.min(radarSize - 12, py)) };
  };

  // Player facing cone: Minecraft yaw 0 = +Z (South, down on compass)
  const yawRad = (snapshot.yaw * Math.PI) / 180;
  const facingDirX = -Math.sin(yawRad);
  const facingDirY = Math.cos(yawRad);
  const coneSpread = 0.45;
  const leftAngle = Math.atan2(facingDirY, facingDirX) - coneSpread;
  const rightAngle = Math.atan2(facingDirY, facingDirX) + coneSpread;
  const conePath = `M ${center} ${center} L ${center + Math.cos(leftAngle) * maxRadius} ${center + Math.sin(leftAngle) * maxRadius} A ${maxRadius} ${maxRadius} 0 0 1 ${center + Math.cos(rightAngle) * maxRadius} ${center + Math.sin(rightAngle) * maxRadius} Z`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[#232B38] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6EDF3] sm:text-3xl">
            Relog Intel
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Captured state from {snapshot.serverAddress} · {snapshot.dimension.replace('minecraft:', '')}
          </p>
        </div>
        <button
          type="button"
          onClick={onCopyCoords}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131820] px-3 py-2 text-xs font-medium whitespace-nowrap text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
        >
          {coordsCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {coordsCopied ? 'Copied Coordinates' : 'Copy Coordinates'}
        </button>
      </div>

      {/* Vitals & Hazard Metrics Row */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#232B38] bg-[#232B38] md:grid-cols-3 lg:grid-cols-6">
        <div className="bg-[#131820] p-4">
          <div className="text-xs text-[#94A3B8]">Coordinates</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[#E6EDF3] tabular-nums">
            {snapshot.x.toFixed(0)}, {snapshot.y.toFixed(0)}, {snapshot.z.toFixed(0)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
            Yaw {snapshot.yaw.toFixed(0)}° · Pitch {snapshot.pitch.toFixed(0)}°
          </div>
        </div>
        <div className="bg-[#131820] p-4">
          <div className="text-xs text-[#94A3B8]">Health</div>
          <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${snapshot.health <= 8 ? 'text-red-400' : 'text-[#E6EDF3]'}`}>
            {snapshot.health.toFixed(1)} / {snapshot.maxHealth}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-amber-400 tabular-nums">
            +{snapshot.absorption.toFixed(1)} absorption
          </div>
        </div>
        <div className="bg-[#131820] p-4">
          <div className="text-xs text-[#94A3B8]">Hunger & Air</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[#E6EDF3] tabular-nums">
            {snapshot.foodLevel}/20 · {snapshot.airBubbles}/10
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
            Sat {snapshot.saturation.toFixed(1)} · XP {snapshot.xpLevel}
          </div>
        </div>
        <div className="bg-[#131820] p-4">
          <div className="text-xs text-[#94A3B8]">Fire & Lava</div>
          <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${snapshot.inLava || snapshot.onFireSeconds > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
            {snapshot.inLava ? 'In Lava' : snapshot.onFireSeconds > 0 ? 'On Fire' : 'Clear'}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#64748B] tabular-nums">
            Burn {snapshot.onFireSeconds.toFixed(1)}s
          </div>
        </div>
        <div className="bg-[#131820] p-4">
          <div className="text-xs text-[#94A3B8]">Fall Distance</div>
          <div className={`mt-1 font-mono text-sm font-semibold tabular-nums ${snapshot.fallDistanceBlocks > 6 ? 'text-red-400' : 'text-[#E6EDF3]'}`}>
            {snapshot.fallDistanceBlocks.toFixed(1)} m
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#64748B]">
            {snapshot.fallDistanceBlocks > 3 ? 'Fall damage risk' : 'Grounded'}
          </div>
        </div>
        <div className="bg-[#131820] p-4">
          <div className="text-xs text-[#94A3B8]">Flight State</div>
          <div className="mt-1 font-mono text-sm font-semibold text-[#E6EDF3]">
            {snapshot.isGliding ? 'Gliding' : 'Standing'}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#64748B]">
            {snapshot.nearbyEntities.length} entities ≤32m
          </div>
        </div>
      </div>

      {/* Middle split: Radar + Tactical Tips */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="flex flex-col items-center justify-between rounded-lg border border-[#232B38] bg-[#131820] p-5 lg:col-span-5">
          <div className="mb-2 flex w-full items-center justify-between">
            <h2 className="text-base font-semibold text-[#E6EDF3]">32-Block Compass Radar</h2>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              Yaw {snapshot.yaw.toFixed(0)}°
            </span>
          </div>

          <svg
            width={radarSize}
            height={radarSize}
            viewBox={`0 0 ${radarSize} ${radarSize}`}
            role="img"
            aria-label="Compass radar plotting nearby entities within 32 blocks"
            className="max-w-full"
          >
            <circle cx={center} cy={center} r={maxRadius} fill="#0C0F14" stroke="#232B38" strokeWidth="1" />
            <circle cx={center} cy={center} r={maxRadius * 0.75} fill="none" stroke="#1E2633" strokeDasharray="3 3" />
            <circle cx={center} cy={center} r={maxRadius * 0.5} fill="none" stroke="#1E2633" strokeDasharray="3 3" />
            <circle cx={center} cy={center} r={maxRadius * 0.25} fill="none" stroke="#1E2633" strokeDasharray="3 3" />
            <line x1={center} y1={center - maxRadius} x2={center} y2={center + maxRadius} stroke="#1E2633" />
            <line x1={center - maxRadius} y1={center} x2={center + maxRadius} y2={center} stroke="#1E2633" />

            <path d={conePath} fill="#10B981" fillOpacity="0.14" stroke="#10B981" strokeOpacity="0.35" strokeWidth="0.8" />

            <text x={center} y={13} textAnchor="middle" fill="#94A3B8" fontSize="10" fontFamily="monospace">N</text>
            <text x={center} y={radarSize - 5} textAnchor="middle" fill="#94A3B8" fontSize="10" fontFamily="monospace">S</text>
            <text x={radarSize - 7} y={center + 3} textAnchor="middle" fill="#94A3B8" fontSize="10" fontFamily="monospace">E</text>
            <text x={8} y={center + 3} textAnchor="middle" fill="#94A3B8" fontSize="10" fontFamily="monospace">W</text>

            {/* Entities */}
            {filteredEntities.map((ent) => {
              const p = plotEntity(ent);
              const color = ent.type === 'player' ? '#EF4444' : ent.type === 'hostile' ? '#F59E0B' : '#94A3B8';
              const isSelected = selectedUuid === ent.uuid;
              const flipLeft = p.x > center + 48;
              return (
                <g
                  key={ent.uuid}
                  onClick={() => setSelectedUuid(ent.uuid)}
                  className="cursor-pointer"
                >
                  {isSelected && <circle cx={p.x} cy={p.y} r="9" fill="none" stroke="#E6EDF3" strokeWidth="1.2" />}
                  <circle cx={p.x} cy={p.y} r="4.5" fill={color} />
                  <text
                    x={flipLeft ? p.x - 8 : p.x + 8}
                    y={p.y + 3}
                    textAnchor={flipLeft ? 'end' : 'start'}
                    fill="#E6EDF3"
                    fontSize="9.5"
                    fontFamily="sans-serif"
                  >
                    {ent.name.length > 15 ? ent.name.slice(0, 14) + '…' : ent.name}
                  </text>
                </g>
              );
            })}

            {/* Player center */}
            <circle cx={center} cy={center} r="4" fill="#10B981" stroke="#0C0F14" strokeWidth="1.5" />
          </svg>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-[11px] text-[#94A3B8]">
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-red-500" />Player</span>
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-amber-500" />Hostile</span>
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-slate-400" />Passive</span>
            <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" />You</span>
          </div>
        </section>

        <section className="space-y-4 rounded-lg border border-[#232B38] bg-[#131820] p-5 lg:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-[#E6EDF3]">Relog Assessment</h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Actionable recommendations computed from your hazards, effects, and nearby players.
            </p>
          </div>
          <div className="divide-y divide-[#232B38]">
            {tips.map((tip, i) => (
              <div key={i} className="flex flex-col gap-2 py-3.5 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#E6EDF3]">
                    <span
                      className={`font-mono text-[11px] uppercase ${
                        tip.severity === 'critical'
                          ? 'text-red-400'
                          : tip.severity === 'warning'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {tip.severity}
                    </span>
                    <span aria-hidden="true" className="text-[#475569]">·</span>
                    <span>{tip.title}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">{tip.detail}</p>
                </div>
                {tip.presetId && tip.actionLabel && (
                  <button
                    type="button"
                    onClick={() => onApplyPreset(tip.presetId!)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-emerald-300 transition-colors hover:bg-emerald-500/20"
                  >
                    {tip.actionLabel}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Active Effects inline split */}
          <div className="grid grid-cols-1 gap-4 border-t border-[#232B38] pt-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 text-xs font-medium text-red-400">
                Harmful Effects ({harmfulEffects.length})
              </div>
              {harmfulEffects.length === 0 ? (
                <p className="text-xs text-[#64748B]">None active</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {harmfulEffects.map((fx) => (
                    <li key={fx.id} className="flex items-center justify-between text-[#CBD5E1]">
                      <span>{fx.name} {fx.amplifier + 1}</span>
                      <span className="font-mono text-[#94A3B8] tabular-nums">{fx.durationSeconds}s</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="mb-2 text-xs font-medium text-emerald-400">
                Beneficial Effects ({beneficialEffects.length})
              </div>
              {beneficialEffects.length === 0 ? (
                <p className="text-xs text-[#64748B]">None active</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {beneficialEffects.map((fx) => (
                    <li key={fx.id} className="flex items-center justify-between text-[#CBD5E1]">
                      <span>{fx.name} {fx.amplifier + 1}</span>
                      <span className="font-mono text-[#94A3B8] tabular-nums">{fx.durationSeconds}s</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Nearby Entities table */}
      <section className="rounded-lg border border-[#232B38] bg-[#131820] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#E6EDF3]">
              Nearby Entities ({filteredEntities.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Tracked within 32 blocks including held gear and armor durability.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-md border border-[#232B38] bg-[#0C0F14] p-1">
            {(['ALL', 'PLAYERS', 'MOBS'] as EntityFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  filter === tab
                    ? 'bg-[#1F2937] text-[#E6EDF3]'
                    : 'text-[#94A3B8] hover:text-[#CBD5E1]'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab === 'PLAYERS' ? 'Players' : 'Mobs'}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232B38] text-[#94A3B8]">
                <th className="py-2.5 pr-4 font-medium">Entity</th>
                <th className="py-2.5 pr-4 font-medium">Type</th>
                <th className="py-2.5 pr-4 font-medium">Bearing</th>
                <th className="py-2.5 pr-4 text-right font-medium">Distance</th>
                <th className="py-2.5 pr-4 text-right font-medium">Health</th>
                <th className="py-2.5 pr-4 font-medium">Held Gear</th>
                <th className="py-2.5 font-medium">Armor Durability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232B38]">
              {filteredEntities.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#94A3B8]">
                    No entities match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredEntities.map((ent) => (
                  <tr
                    key={ent.uuid}
                    onClick={() => setSelectedUuid(ent.uuid)}
                    className={`cursor-pointer transition-colors hover:bg-[#19202B] ${
                      selectedUuid === ent.uuid ? 'bg-[#19202B]' : ''
                    }`}
                  >
                    <td className="py-3 pr-4 font-medium text-[#E6EDF3]">{ent.name}</td>
                    <td className="py-3 pr-4 capitalize">
                      <span
                        className={
                          ent.type === 'player'
                            ? 'text-red-400'
                            : ent.type === 'hostile'
                              ? 'text-amber-400'
                              : 'text-[#94A3B8]'
                        }
                      >
                        {ent.type}
                      </span>
                    </td>
                    <td className="py-3 pr-4 font-mono text-[#CBD5E1]">
                      {ent.direction} · {ent.relativeBearing}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-[#E6EDF3] tabular-nums">
                      {ent.distance.toFixed(1)}m
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-[#E6EDF3] tabular-nums">
                      {ent.health.toFixed(1)}/{ent.maxHealth}
                      {ent.absorption > 0 && (
                        <span className="ml-1 text-amber-400">+{ent.absorption.toFixed(0)}</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-[#CBD5E1]">
                      {ent.mainHandItem || '—'}
                      {ent.offHandItem ? ` / ${ent.offHandItem}` : ''}
                    </td>
                    <td className="py-3">
                      {ent.armor.length === 0 ? (
                        <span className="text-[#64748B]">None</span>
                      ) : (
                        <div className="flex flex-wrap gap-3 font-mono text-[11px] tabular-nums">
                          {ent.armor.map((a) => (
                            <span
                              key={a.slot}
                              className={
                                a.durabilityPercent <= 35
                                  ? 'text-red-400'
                                  : a.durabilityPercent <= 70
                                    ? 'text-amber-400'
                                    : 'text-[#CBD5E1]'
                              }
                            >
                              {a.slot[0]}:{a.durabilityPercent}%
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
