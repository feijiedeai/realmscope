import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  GNO_NETWORKS,
  RULE_CATALOG,
  analyzeRealmFiles,
  type GnoNetworkConfig,
  type AuditGrade,
  type AuditReport,
  type GnoNetworkId,
  type OnyxStatus,
} from "@realmscope/analyzer";
import {
  Bot,
  Code2,
  ExternalLink,
  Eye,
  Flame,
  GitFork,
  Globe,
  Loader2,
  Radar,
  Search,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { DependencyGraphView } from "./components/DependencyGraphView";
import { SourceInspector } from "./components/SourceInspector";
import { AttestModal } from "./components/AttestModal";
import { OnChainBadgeCard } from "./components/OnChainBadgeCard";
import { checkPublishRegistry, packagePathForNetwork, scanLiveReport } from "./data/liveVerification";
import {
  BUILTIN_SAMPLES,
  LIVE_MAINNET_PRESETS,
  LIVE_ONYX_PRESETS,
  EARLY_REALM_PKG,
  buildCommittedOnyxFallback,
  buildInitialOnyxSnapshot,
} from "./data/presets";

type TabKey = "graph" | "audit" | "gnoweb" | "mcp";

const GRADE_RING: Record<AuditGrade, string> = {
  A: "text-emerald-400 border-emerald-500/50 bg-emerald-500/10",
  B: "text-sky-400 border-sky-500/50 bg-sky-500/10",
  C: "text-amber-400 border-amber-500/50 bg-amber-500/10",
  D: "text-orange-400 border-orange-500/50 bg-orange-500/10",
  F: "text-rose-400 border-rose-500/50 bg-rose-500/10",
};

const DEFAULT_ONYX_REGISTRY_PKG =
  import.meta.env.VITE_REGISTRY_PKG_PATH ||
  GNO_NETWORKS["onyx-1"].defaultRegistryPkgPath;

export default function App() {
  const [networkId, setNetworkId] = useState<GnoNetworkId>("onyx-1");
  const network = GNO_NETWORKS[networkId];
  const [registryByNet, setRegistryByNet] = useState<Record<GnoNetworkId, string>>({
    "onyx-1": DEFAULT_ONYX_REGISTRY_PKG,
    "gnoland-1":
      import.meta.env.VITE_MAINNET_REGISTRY_PKG_PATH ||
      GNO_NETWORKS["gnoland-1"].defaultRegistryPkgPath,
  });

  useLayoutEffect(() => {
    document.querySelector('meta[name="gnoconnect:chainid"]')?.setAttribute("content", network.id);
    document.querySelector('meta[name="gnoconnect:rpc"]')?.setAttribute("content", network.rpcUrl);
    document.querySelector('meta[name="gnoconnect:txdomains"]')
      ?.setAttribute("content", "auto," + new URL(network.gnowebUrl).hostname);
  }, [network]);

  return (
    <NetworkWorkbench
      key={networkId}
      activeNetwork={network}
      onNetworkChange={setNetworkId}
      registryInput={registryByNet[networkId]}
      onRegistryChange={(input) => setRegistryByNet((prev) => ({ ...prev, [networkId]: input }))}
    />
  );
}

interface ReportView {
  source: "live" | "sample" | "snapshot";
  report: AuditReport;
}

interface WorkbenchProps {
  activeNetwork: GnoNetworkConfig;
  onNetworkChange: (networkId: GnoNetworkId) => void;
  registryInput: string;
  onRegistryChange: (input: string) => void;
}

function NetworkWorkbench({
  activeNetwork,
  onNetworkChange,
  registryInput,
  onRegistryChange,
}: WorkbenchProps) {
  const { id: networkId, gnowebUrl } = activeNetwork;
  const onyx = networkId === "onyx-1";
  const registryPkgPath = packagePathForNetwork(registryInput, activeNetwork);
  const [registryRevision, setRegistryRevision] = useState(0);
  const [registryCheck, setRegistryCheck] = useState<{
    path: string;
    error: string | null;
  } | null>(null);
  const registryResult = registryCheck?.path === registryPkgPath ? registryCheck : null;
  const registryVerified = registryResult?.error === null;

  const [query, setQuery] = useState(EARLY_REALM_PKG);
  const [status, setStatus] = useState<OnyxStatus | null>(null);
  const [view, setView] = useState<ReportView | null>(() =>
    onyx ? { source: "snapshot", report: buildInitialOnyxSnapshot() } : null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("graph");
  const [publishScope, setPublishScope] = useState<AbortController | null>(null);
  const scanSeq = useRef(0);

  const closeAttest = () => {
    publishScope?.abort();
    setPublishScope(null);
  };

  useEffect(() => {
    if (!registryPkgPath?.startsWith("gno.land/r/")) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void checkPublishRegistry(registryPkgPath, activeNetwork).then(
        () => {
          if (current) setRegistryCheck({ path: registryPkgPath, error: null });
        },
        (err: unknown) => {
          if (current) {
            setRegistryCheck({
              path: registryPkgPath,
              error: err instanceof Error ? err.message : "The registry could not be verified.",
            });
          }
        }
      );
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [activeNetwork, registryPkgPath, registryRevision]);

  useEffect(() => () => publishScope?.abort(), [publishScope]);

  const performLiveScan = useCallback(async (targetPath: string, seq: number) => {
    try {
      const { report, status } = await scanLiveReport(targetPath, activeNetwork);
      if (seq !== scanSeq.current) return;
      setStatus(status);
      setView({ source: "live", report });
    } catch (err) {
      if (seq !== scanSeq.current) return;
      setError(err instanceof Error ? err.message : "RPC could not verify this package.");
      try {
        const preview = await buildCommittedOnyxFallback(targetPath, activeNetwork.id);
        if (seq === scanSeq.current) {
          setView(preview ? { source: "snapshot", report: preview } : null);
        }
      } catch {
        if (seq === scanSeq.current) setView(null);
      }
    } finally {
      if (seq === scanSeq.current) setLoading(false);
    }
  }, [activeNetwork]);

  useEffect(() => {
    void performLiveScan(EARLY_REALM_PKG, ++scanSeq.current);
    return () => {
      // Every new network mounts a fresh workbench. Reject also the old instance's pending work.
      ++scanSeq.current;
    };
  }, [performLiveScan]);

  const handleScanLive = (input: string) => {
    const path = packagePathForNetwork(input, activeNetwork);
    const seq = ++scanSeq.current;
    closeAttest();
    setView(null);
    setStatus(null);
    if (!path) {
      setError("Enter a package path or a gnoweb URL for the selected network.");
      setLoading(false);
      return;
    }
    setQuery(path);
    setError(null);
    setActiveTab("graph");
    setLoading(true);
    void performLiveScan(path, seq);
  };

  const handleLoadSample = async (key: "realmscope" | "vulnerable") => {
    if (key === "realmscope" && !onyx) return;
    const sample = BUILTIN_SAMPLES[key];
    const seq = ++scanSeq.current;
    closeAttest();
    setView(null);
    setStatus(null);
    setQuery(sample.pkgPath);
    setError(null);
    setLoading(true);
    try {
      const report = await analyzeRealmFiles(sample.pkgPath, sample.files, {
        renderOutput: sample.renderOutput,
        expandRemoteGraph: false,
        chainId: key === "vulnerable" ? "local-demo" : "onyx-1",
      });
      if (seq !== scanSeq.current) return;
      setView({ source: "sample", report });
      setActiveTab(key === "vulnerable" ? "audit" : "graph");
    } catch {
      if (seq === scanSeq.current) setError("Unable to load the local sample.");
    } finally {
      if (seq === scanSeq.current) setLoading(false);
    }
  };

  const switchNetwork = (next: GnoNetworkId) => {
    if (next === networkId) return;
    ++scanSeq.current;
    closeAttest();
    onNetworkChange(next);
  };

  const report = view?.report ?? null;
  const liveVerified =
    !loading && view?.source === "live" && report?.chainId === networkId &&
    report.rpcUrl === activeNetwork.rpcUrl;
  const canPublish = liveVerified && registryVerified &&
    packagePathForNetwork(query, activeNetwork) === report?.pkgPath;
  const provenanceLabel = liveVerified
    ? "Live RPC verified · " + networkId
    : view
      ? "Sample preview · " + (view.report.chainId === "onyx-1" ? "onyx-1" : "local demo")
      : loading
        ? "Checking live RPC"
        : "Unverified";
  const registryLabel = !registryPkgPath?.startsWith("gno.land/r/")
    ? "Unverified: enter a registry realm path for " + networkId + "."
    : registryVerified
      ? "Registry verified on " + networkId
      : registryResult
        ? "Registry unverified on " + networkId + ": " + registryResult.error
        : "Checking registry on " + networkId + "...";

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        realmscope: {
          command: "node",
          args: ["./packages/mcp-server/dist/index.js"],
        },
      },
    },
    null,
    2
  );

  const gnowebRealmUrl = liveVerified && report
    ? gnowebUrl + "/" + report.pkgPath.replace(/^gno\.land\//, "")
    : null;
  const livePresets =
    networkId === "gnoland-1" ? LIVE_MAINNET_PRESETS : LIVE_ONYX_PRESETS;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#07090F]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 p-[1px] shadow-lg shadow-emerald-500/20">
              <div className="w-full h-full rounded-[11px] bg-[#07090F] flex items-center justify-center">
                <Radar className="w-4 h-4 text-emerald-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold tracking-tight text-white text-sm sm:text-base">
                  RealmScope
                </span>
                <span
                  data-testid="active-network-badge"
                  className={`text-[10px] font-mono uppercase px-1.5 py-0.2 rounded border ${
                    networkId === "gnoland-1"
                      ? "bg-sky-500/15 text-sky-300 border-sky-500/40"
                      : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                  }`}
                >
                  {activeNetwork.id}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden lg:block leading-tight">
                Cross-Realm Dependency Star-Map · Blast Radius Engine · On-Chain
                SVG Badges · MCP
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Dual-Network Switcher: Onyx Testnet (onyx-1) / Gno Mainnet (gnoland-1) */}
            <div
              role="group"
              aria-label="Target Gno Network"
              className="flex items-center rounded-xl bg-slate-900/95 border border-slate-800 p-0.5 text-[11px] font-mono"
            >
              <button
                type="button"
                data-testid="net-switch-onyx"
                aria-pressed={onyx}
                onClick={() => switchNetwork("onyx-1")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  networkId === "onyx-1"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>Onyx (onyx-1)</span>
              </button>
              <button
                type="button"
                data-testid="net-switch-mainnet"
                aria-pressed={!onyx}
                onClick={() => switchNetwork("gnoland-1")}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  networkId === "gnoland-1"
                    ? "bg-sky-500/20 text-sky-300 border border-sky-500/40 font-semibold"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                <Globe className="w-3 h-3 text-sky-400" />
                <span>Mainnet (gnoland-1)</span>
              </button>
            </div>

            <div
              data-testid="rpc-status-pill"
              className="hidden xl:flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/90 border border-slate-800 text-xs"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  liveVerified ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                }`}
              />
              <span className="text-slate-300">{provenanceLabel}</span>
              {status && (
                <span className="font-mono text-emerald-300">
                  #{status.latestBlockHeight}
                </span>
              )}
            </div>

            <button
              onClick={() => {
                if (canPublish && !publishScope) setPublishScope(new AbortController());
              }}
              disabled={!canPublish}
              aria-describedby="publish-readiness"
              data-testid="open-attest-btn"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition shadow-lg shadow-emerald-500/15 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <UploadCloud className="w-4 h-4" />
              <span>Publish Audit On-Chain</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-3 space-y-3 flex-1">
        {/* Compact Hero Scan Bar */}
        <section className="rounded-xl border border-slate-800/90 bg-[#0B0F19]/85 p-3 shadow-xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleScanLive(query);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Package path to audit"
                value={query}
                onChange={(e) => {
                  closeAttest();
                  setQuery(e.target.value);
                }}
                placeholder={`Enter any Gno.land ${activeNetwork.name} realm path, e.g. gno.land/r/sys/users`}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 focus:border-emerald-500/70 focus:outline-none text-xs sm:text-sm font-mono text-slate-100 placeholder:text-slate-600"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-400 hover:to-sky-400 text-slate-950 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {loading
                  ? `Scanning ${activeNetwork.id}...`
                  : "Scan Live Realm"}
              </span>
            </button>
          </form>

          {/* Presets */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 font-medium mr-0.5">
              Live {activeNetwork.id}:
            </span>
            {livePresets.map((p) => (
              <button
                key={p.pkgPath}
                onClick={() => handleScanLive(p.pkgPath)}
                className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 font-mono transition cursor-pointer"
              >
                {p.pkgPath.replace("gno.land/", "")}
              </button>
            ))}
            <span className="text-slate-700 mx-0.5">|</span>
            <span className="text-slate-500 font-medium">Instant Demos:</span>
            {onyx && (
              <button
                onClick={() => handleLoadSample("realmscope")}
                data-testid="sample-realmscope"
                className="px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 transition cursor-pointer"
              >
                RealmScope (Onyx sample)
              </button>
            )}
            <button
              onClick={() => handleLoadSample("vulnerable")}
              data-testid="sample-vulnerable"
              className="px-2 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 transition cursor-pointer"
            >
              Vulnerable Vault (Grade F)
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              role="status"
              data-testid="report-provenance"
              className={liveVerified ? "text-emerald-300" : "text-amber-200"}
            >
              {provenanceLabel}
            </span>
            <span id="publish-readiness" className="text-slate-400">
              {canPublish
                ? "Ready to review on-chain publishing"
                : "Publishing requires a live audit for the entered package and a verified registry on this network."}
            </span>
          </div>
          {error && (
            <div role="status" className="mt-2 px-3 py-1.5 rounded-lg bg-amber-950/50 border border-amber-800/70 text-xs text-amber-200">
              Unverified live source: {error}
            </div>
          )}
          <details className="mt-2 text-xs text-slate-400">
            <summary className="cursor-pointer" data-testid="registry-status">{registryLabel}</summary>
            <label htmlFor="registry-path" className="mt-2 block">Target Registry Realm Path ({networkId})</label>
            <div className="mt-1 flex gap-2">
              <input
                id="registry-path"
                value={registryInput}
                onChange={(e) => {
                  const next = e.target.value;
                  closeAttest();
                  if (packagePathForNetwork(next, activeNetwork) !== registryPkgPath) {
                    setRegistryCheck(null);
                  }
                  onRegistryChange(next);
                }}
                placeholder={activeNetwork.defaultRegistryPkgPath}
                className="min-w-0 flex-1 px-3 py-1 rounded-lg bg-slate-950 border border-slate-800 font-mono text-emerald-200"
              />
              <button
                type="button"
                onClick={() => {
                  closeAttest();
                  setRegistryCheck(null);
                  setRegistryRevision((revision) => revision + 1);
                }}
                disabled={!registryPkgPath?.startsWith("gno.land/r/")}
                className="rounded-lg bg-slate-800 px-3 text-slate-100 cursor-pointer disabled:opacity-50"
              >
                Recheck registry
              </button>
            </div>
          </details>
        </section>

        {!report && (
          <p className="py-5 text-center text-sm text-slate-400">
            {loading ? "Waiting for live Gno source." : "No report available for this package on this network."}
          </p>
        )}
        {report && (
        <section className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3 rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 p-3 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">Security Score</div>
              <div className="text-2xl font-bold text-white mt-0.5 font-mono">
                {report.summary.score}
                <span className="text-sm text-slate-500 font-normal">/100</span>
              </div>
              <div
                data-testid="kpi-findings-breakdown"
                className="text-[11px] text-slate-400 mt-0.5 font-mono"
              >
                {report.summary.counts.high + report.summary.counts.critical}H ·{" "}
                {report.summary.counts.medium}M · {report.summary.counts.low}L
                {report.summary.counts.info > 0
                  ? ` · ${report.summary.counts.info}I`
                  : ""}{" "}
                ({report.findings.length})
              </div>
            </div>
            <div
              className={`w-12 h-12 rounded-xl border-2 flex items-center justify-center text-xl font-extrabold font-mono ${GRADE_RING[report.summary.grade]}`}
            >
              {report.summary.grade}
            </div>
          </div>

          <div className="md:col-span-4 rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 p-3 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-rose-400" />
                <span>Blast Surface &amp; SHA-256</span>
              </span>
              {gnowebRealmUrl && (
                <a
                  href={gnowebRealmUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
                >
                  <span>gnoweb</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="font-mono text-lg font-bold text-white">
                {report.blastSummary.rootBlastTier}
              </span>
              <span className="font-mono text-xs text-rose-300">
                {report.blastSummary.rootBlastScore}% blast
              </span>
              <span className="text-slate-600">·</span>
              <span className="font-mono text-xs text-slate-300">
                {report.graph.stats.totalNodes} nodes /{" "}
                {report.graph.stats.totalEdges} edges
              </span>
            </div>
            <div className="font-mono text-[11px] text-emerald-300/90 mt-1.5 bg-slate-950 border border-slate-800 rounded px-2 py-0.5 truncate">
              {report.pkgPath} · sha256:{report.summary.sourceHash.slice(0, 14)}…
            </div>
          </div>

          <div className="md:col-span-5">
            <OnChainBadgeCard
              targetPkg={report.pkgPath}
              grade={report.summary.grade}
              score={report.summary.score}
              blastTier={report.blastSummary.rootBlastTier}
              blastScore={report.blastSummary.rootBlastScore}
              depCount={report.blastSummary.totalDependencies}
              registryPkgPath={canPublish ? registryPkgPath : null}
              networkLabel={liveVerified ? "Live RPC verified" : "Sample preview"}
            />
          </div>
        </section>
        )}

        {/* Hero Workbench Tabs (Graph is default #1 view right above the fold!) */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-1.5">
            {(
              [
                {
                  id: "graph",
                  label: "Dependency Star-Map & Blast Radius",
                  icon: GitFork,
                },
                {
                  id: "audit",
                  label: `Security Audit & Source (${report?.findings.length ?? 0})`,
                  icon: Code2,
                },
                { id: "gnoweb", label: "gnoweb Render Preview", icon: Eye },
                { id: "mcp", label: "MCP / gnomcp Agent", icon: Bot },
              ] as const
            ).filter((tab) => report || tab.id === "mcp").map((tab) => {
              const Icon = tab.icon;
              const active = (report ? activeTab : "mcp") === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  data-testid={`tab-${tab.id}`}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                    active
                      ? "bg-slate-800 text-white border border-slate-700"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/70"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {report && activeTab === "graph" && (
            <DependencyGraphView
              graph={report.graph}
              onScanNode={(p) => handleScanLive(p)}
            />
          )}

          {report && activeTab === "audit" && (
            <SourceInspector files={report.files} findings={report.findings} />
          )}

          {report && activeTab === "gnoweb" && (
            <div className="rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800/80 bg-slate-950/60 flex items-center justify-between text-xs">
                <span className="font-mono text-slate-300">
                  {liveVerified ? "vm/qrender" : "Sample render (not live)"} → {report.pkgPath}:
                </span>
                {gnowebRealmUrl && (
                  <a
                    href={gnowebRealmUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-400 hover:text-sky-300 flex items-center gap-1"
                  >
                    <span>Open on {gnowebUrl}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <pre className="p-5 font-mono text-xs text-slate-200 whitespace-pre-wrap leading-relaxed max-h-[500px] overflow-auto">
                {report.renderOutput ||
                  "(This package does not expose a Render() view or returned empty output.)"}
              </pre>
            </div>
          )}

          {(activeTab === "mcp" || !report) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Bot className="w-4 h-4 text-emerald-400" />
                  <span>Plug into Claude / Cursor / Antigravity</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  RealmScope ships a native Model Context Protocol (MCP) server
                  designed to complement{" "}
                  <code className="text-emerald-300">gnomcp</code>. AI coding
                  agents can audit live Onyx realms, compute node-level Blast
                  Radius, traverse multi-hop imports, and prepare GnoConnect
                  attestation txlinks directly inside your IDE.
                </p>
                <pre className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 font-mono text-xs text-emerald-200 overflow-x-auto">
                  {mcpSnippet}
                </pre>
                <div className="text-xs text-slate-400 space-y-1 pt-2">
                  <div className="font-semibold text-slate-200">
                    Exposed MCP Tools (5):
                  </div>
                  <ul className="list-disc pl-5 space-y-1 font-mono text-[11px] text-slate-300">
                    <li>scan_onyx_realm — Live Onyx audit + 10 Gno rules</li>
                    <li>
                      compute_blast_radius — Upstream/Downstream SPOF impact
                    </li>
                    <li>build_dependency_graph — JSON + Mermaid topology</li>
                    <li>inspect_onyx_file — Read on-chain .gno via vm/qfile</li>
                    <li>
                      prepare_audit_txlink — Ready-to-sign SubmitAudit tx
                    </li>
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 p-5 space-y-3">
                <div className="text-sm font-semibold text-white">
                  Built-in Gno 0.9 Security Rule Catalog ({RULE_CATALOG.length})
                </div>
                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                  {RULE_CATALOG.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-lg bg-slate-950/70 border border-slate-800/80 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-emerald-300">
                          {r.id}
                        </span>
                        <span className="uppercase text-[10px] font-mono text-slate-400">
                          {r.severity} · {r.category}
                        </span>
                      </div>
                      <div className="font-medium text-slate-100 mt-0.5">
                        {r.title}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-900 py-4 text-center text-xs text-slate-500">
        Built for Gno.land Gnome Tavern Hackathon (Onyx{" "}
        <span className="font-mono">onyx-1</span> + Mainnet{" "}
        <span className="font-mono">gnoland-1</span>) · Open Source MIT
      </footer>

      {publishScope && canPublish && report && registryPkgPath && (
        <AttestModal
          report={report}
          network={activeNetwork}
          registryPkgPath={registryPkgPath}
          signal={publishScope.signal}
          onClose={closeAttest}
        />
      )}
    </div>
  );
}
