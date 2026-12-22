import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderGit2, PackageCheck } from 'lucide-react';
import JSZip from 'jszip';
import { buildFabricModFiles, type ModSourceFile, type RepoLayoutMode } from '../data/fabricModFiles';

const COMPILED_JAR_NAME = 'slotguard-1.0.1-mc1.21.11.jar';
const COMPILED_JAR_SHA256 = 'adb57bce9dbc28ba96ecb99664af11d5c8ca56e6a6c1fc6430c9af42224105f3';
const COMPILED_JAR_SIZE = '33 KB';

interface FabricModStudioViewProps {
  onShowNotice: (message: string) => void;
}

export const FabricModStudioView: React.FC<FabricModStudioViewProps> = ({ onShowNotice }) => {
  const [layout, setLayout] = useState<RepoLayoutMode>('subfolder');
  const [modVersion, setModVersion] = useState('1.0.1');
  const [selectedPath, setSelectedPath] = useState<string>('.github/workflows/release-fabric-mod.yml');
  const [copiedFile, setCopiedFile] = useState(false);
  const [copiedSha, setCopiedSha] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const files = useMemo(
    () => buildFabricModFiles({ layout, modVersion }),
    [layout, modVersion]
  );

  const activeFile: ModSourceFile =
    files.find((f) => f.path === selectedPath) ??
    files.find((f) => f.label === selectedPath.split('/').pop()) ??
    files[0];

  const cleanTag = `v${modVersion.replace(/^v/, '').trim() || '1.0.0'}`;

  const handleCopyFile = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 1800);
    } catch {
      onShowNotice('Clipboard unavailable — select and copy text from the viewer.');
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
      const zip = new JSZip();
      for (const file of files) {
        zip.file(file.path, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `slotguard-fabric-1.21.11-${cleanTag}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onShowNotice(`Downloaded slotguard-fabric-1.21.11-${cleanTag}.zip (${files.length} files).`);
    } catch {
      onShowNotice('Failed to build ZIP bundle.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyReleaseCommands = async () => {
    const cmd = [
      'git add .',
      `git commit -m "feat: SlotGuard Fabric 1.21.11 ${cleanTag}"`,
      `git tag ${cleanTag}`,
      'git push origin HEAD --tags',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(cmd);
      onShowNotice(`Copied git tag & release commands for ${cleanTag}.`);
    } catch {
      onShowNotice('Unable to copy commands.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#232B38] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6EDF3] sm:text-3xl">
            Fabric 1.21.11 Mod Studio
          </h1>
          <p className="text-sm text-[#94A3B8]">
            Compiled with Temurin JDK 21, Gradle 9.2.1, and Fabric Loom 1.15.5 (Intermediary-remapped for Minecraft 1.21.11). Ready to drop into <span className="font-mono whitespace-nowrap text-[#CBD5E1]">.minecraft/mods/</span> or attach to a GitHub Release.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/releases/${COMPILED_JAR_NAME}`}
            download={COMPILED_JAR_NAME}
            onClick={() => onShowNotice(`Downloading compiled ${COMPILED_JAR_NAME} (${COMPILED_JAR_SIZE}).`)}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-500 px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-[#052E16] transition-colors hover:bg-emerald-400"
          >
            <Download className="h-4 w-4" />
            Download {COMPILED_JAR_NAME}
          </a>
          <button
            type="button"
            onClick={handleDownloadZip}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#232B38] bg-[#131820] px-3.5 py-2.5 text-xs font-medium whitespace-nowrap text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3] disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {downloading ? 'Building…' : 'Source Bundle (.zip)'}
          </button>
        </div>
      </div>

      {/* Verified Release Artifact Strip */}
      <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/35 bg-[#101B18] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <PackageCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-[#E6EDF3]">
              <span className="font-mono">{COMPILED_JAR_NAME}</span>
              <span aria-hidden="true" className="text-[#475569]">·</span>
              <span className="font-mono text-xs font-normal text-emerald-300">{COMPILED_JAR_SIZE}</span>
              <span aria-hidden="true" className="text-[#475569]">·</span>
              <span className="text-xs font-normal text-[#94A3B8]">Fabric Loader ≥0.16.0 · MC 1.21.11 · Java 21</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#94A3B8]">
              <span className="truncate">SHA-256: {COMPILED_JAR_SHA256}</span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(COMPILED_JAR_SHA256);
                    setCopiedSha(true);
                    setTimeout(() => setCopiedSha(false), 1800);
                  } catch {
                    onShowNotice('Could not copy checksum.');
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 text-emerald-400 hover:text-emerald-300"
              >
                {copiedSha ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedSha ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>

        <a
          href="/releases/SHA256SUMS.txt"
          download="SHA256SUMS.txt"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-500/40 bg-[#0C0F14] px-3 py-2 text-xs font-medium whitespace-nowrap text-emerald-300 transition-colors hover:bg-emerald-500/15"
        >
          <Download className="h-3.5 w-3.5" />
          SHA256SUMS.txt
        </a>
      </div>

      {/* Build & Release Options */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-[#232B38] bg-[#131820] p-4 sm:grid-cols-3 sm:items-end">
        <div>
          <label className="mb-1.5 block text-[11px] font-medium text-[#94A3B8]">
            Target Repository Layout
          </label>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-[#232B38] bg-[#0C0F14] p-1">
            <button
              type="button"
              onClick={() => setLayout('subfolder')}
              className={`rounded px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                layout === 'subfolder'
                  ? 'bg-[#1F2937] text-[#E6EDF3]'
                  : 'text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              fabric-mod/
            </button>
            <button
              type="button"
              onClick={() => setLayout('root')}
              className={`rounded px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                layout === 'root'
                  ? 'bg-[#1F2937] text-[#E6EDF3]'
                  : 'text-[#94A3B8] hover:text-[#CBD5E1]'
              }`}
            >
              Repo Root
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="mod-version-input" className="mb-1.5 block text-[11px] font-medium text-[#94A3B8]">
            Release Version
          </label>
          <input
            id="mod-version-input"
            type="text"
            value={modVersion}
            onChange={(e) => setModVersion(e.target.value)}
            placeholder="1.0.1"
            className="w-full rounded-md border border-[#232B38] bg-[#0C0F14] px-3 py-2 font-mono text-xs text-[#E6EDF3] focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-[#94A3B8]">
            Tag & Release Trigger
          </span>
          <button
            type="button"
            onClick={handleCopyReleaseCommands}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#232B38] bg-[#0C0F14] px-3 py-2 font-mono text-xs text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            Copy git tag {cleanTag} commands
          </button>
        </div>
      </div>

      {/* Key Upgrades Included Summary */}
      <div className="grid grid-cols-1 gap-x-6 gap-y-2 border-b border-[#232B38] pb-5 text-xs text-[#94A3B8] sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <span className="font-medium text-[#E6EDF3]">Yarn 1.21.11+build.6 compiled:</span>{' '}
          <span className="font-mono">player.isGliding()</span>, <span className="font-mono">drawStrokedRectangle</span>, <span className="font-mono">drawStackOverlay</span>.
        </div>
        <div>
          <span className="font-medium text-[#E6EDF3]">Cycle-minimized swaps:</span>{' '}
          <span className="font-mono">SwapPlanner.java</span> ports exact pair-wise permutation diffing.
        </div>
        <div>
          <span className="font-medium text-[#E6EDF3]">Hardened release workflow:</span>{' '}
          Filters out <span className="font-mono">-sources.jar</span> &amp; <span className="font-mono">-dev.jar</span>, adds <span className="font-mono">SHA256SUMS.txt</span>.
        </div>
      </div>

      {/* Code Browser */}
      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-[#232B38] bg-[#131820] lg:grid-cols-12">
        <aside className="border-b border-[#232B38] p-3 lg:col-span-4 lg:border-r lg:border-b-0 xl:col-span-3">
          <div className="mb-2 px-2 text-[11px] font-medium text-[#94A3B8]">
            Bundle Files ({files.length})
          </div>
          <nav className="space-y-0.5" aria-label="Fabric mod source files">
            {files.map((file) => {
              const active = file.path === activeFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                    active
                      ? 'bg-emerald-500/15 font-medium text-emerald-300'
                      : 'text-[#CBD5E1] hover:bg-[#19202B] hover:text-[#E6EDF3]'
                  }`}
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  <span className="truncate font-mono">{file.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-col lg:col-span-8 xl:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B38] bg-[#0F141B] px-4 py-2.5">
            <div className="min-w-0">
              <div className="truncate font-mono text-xs font-medium text-[#E6EDF3]">
                {activeFile.path}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#94A3B8]">
                {activeFile.summary}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyFile}
              className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[#232B38] bg-[#131820] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#39465B] hover:text-[#E6EDF3]"
            >
              {copiedFile ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedFile ? 'Copied' : 'Copy File'}
            </button>
          </div>
          <pre className="max-h-[540px] overflow-auto bg-[#0C0F14] p-4 font-mono text-xs leading-relaxed text-[#CBD5E1]">
            <code>{activeFile.content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
