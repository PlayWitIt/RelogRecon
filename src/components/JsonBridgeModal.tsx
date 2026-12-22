import React, { useState } from 'react';
import { Check, Copy, Download, Upload, X } from 'lucide-react';
import type { LogoffSnapshot, ReorderPlan } from '../types/slotguard';
import { parseSnapshotJson, serializePlanJson } from '../utils/swapPlanner';

interface JsonBridgeModalProps {
  open: boolean;
  snapshot: LogoffSnapshot;
  plan: ReorderPlan;
  onClose: () => void;
  onImportSnapshot: (snapshot: LogoffSnapshot) => void;
  onDownloadPlan: () => void;
}

export const JsonBridgeModal: React.FC<JsonBridgeModalProps> = ({
  open,
  snapshot,
  plan,
  onClose,
  onImportSnapshot,
  onDownloadPlan,
}) => {
  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [rawJson, setRawJson] = useState('');
  const [error, setError] = useState('');
  const [copiedPlan, setCopiedPlan] = useState(false);

  if (!open) return null;

  const planJson = serializePlanJson(plan);

  const handleImport = () => {
    setError('');
    if (!rawJson.trim()) {
      setError('Paste a valid last_logoff.json payload or upload a file first.');
      return;
    }
    const result = parseSnapshotJson(rawJson);
    if (result.error || !result.snapshot) {
      setError(result.error || 'Could not parse snapshot.');
      return;
    }
    onImportSnapshot(result.snapshot);
    setRawJson('');
    onClose();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawJson(content);
      setError('');
    };
    reader.readAsText(file);
  };

  const handleCopyPlan = async () => {
    try {
      await navigator.clipboard.writeText(planJson);
      setCopiedPlan(true);
      setTimeout(() => setCopiedPlan(false), 1800);
    } catch {
      setError('Unable to copy to clipboard.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="SlotGuard JSON Bridge"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[#232B38] bg-[#131820]">
        <div className="flex items-center justify-between border-b border-[#232B38] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-[#E6EDF3]">
              JSON Bridge (v2 Schema)
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Compatible with <span className="font-mono">.minecraft/config/slotguard/</span> and the companion app.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close JSON Bridge"
            className="rounded-md p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1F2937] hover:text-[#E6EDF3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-[#232B38] bg-[#0F141B] px-5 py-2">
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'import' ? 'bg-[#1F2937] text-[#E6EDF3]' : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Import last_logoff.json
          </button>
          <button
            type="button"
            onClick={() => setTab('export')}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === 'export' ? 'bg-[#1F2937] text-[#E6EDF3]' : 'text-[#94A3B8] hover:text-[#CBD5E1]'
            }`}
          >
            Export slotguard_plan.json
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'import' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="snapshot-json-input" className="text-xs font-medium text-[#CBD5E1]">
                  Paste snapshot JSON
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRawJson(JSON.stringify(snapshot, null, 2));
                      setError('');
                    }}
                    className="rounded border border-[#232B38] bg-[#0C0F14] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#39465B]"
                  >
                    Load Current JSON
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#232B38] bg-[#0C0F14] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#39465B]">
                    <Upload className="h-3 w-3" />
                    Choose File
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
              <textarea
                id="snapshot-json-input"
                rows={12}
                value={rawJson}
                onChange={(e) => {
                  setRawJson(e.target.value);
                  setError('');
                }}
                placeholder='{"schemaVersion": 2, "dimension": "minecraft:overworld", "slots": [...]}'
                className="w-full rounded-md border border-[#232B38] bg-[#0C0F14] p-3 font-mono text-xs text-[#E6EDF3] placeholder:text-[#475569] focus:border-emerald-500 focus:outline-none"
              />
              {error && <p className="text-xs font-medium text-red-400">{error}</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#CBD5E1]">
                  Armed v2 plan ({plan.swaps.length} swaps)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyPlan}
                    className="inline-flex items-center gap-1.5 rounded border border-[#232B38] bg-[#0C0F14] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:border-[#39465B]"
                  >
                    {copiedPlan ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    {copiedPlan ? 'Copied' : 'Copy JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={onDownloadPlan}
                    className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-[#052E16] hover:bg-emerald-400"
                  >
                    <Download className="h-3 w-3" />
                    Download
                  </button>
                </div>
              </div>
              <pre className="max-h-72 overflow-auto rounded-md border border-[#232B38] bg-[#0C0F14] p-3 font-mono text-xs text-[#CBD5E1]">
                <code>{planJson}</code>
              </pre>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#232B38] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#232B38] bg-[#0C0F14] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:text-[#E6EDF3]"
          >
            Cancel
          </button>
          {tab === 'import' && (
            <button
              type="button"
              onClick={handleImport}
              className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#052E16] hover:bg-emerald-400"
            >
              Load Snapshot
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
