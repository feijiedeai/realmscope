import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_ONYX_GNOWEB_URL,
  DEFAULT_ONYX_RPC,
  RULE_CATALOG,
  analyzeRealmFiles,
  fetchOnyxStatus,
  scanOnyxRealm,
  type AuditGrade,
  type AuditReport,
  type OnyxStatus,
} from "@realmscope/analyzer";
import {
  Bot,
  Code2,
  ExternalLink,
  Eye,
  Flame,
  GitFork,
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
import {
  BUILTIN_SAMPLES,
  LIVE_ONYX_PRESETS,
  ONYX_NAMESPACE,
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

const DEFAULT_REGISTRY_PKG_PATH =
  import.meta.env.VITE_REGISTRY_PKG_PATH ||
  "gno.land/r/nym-realmscope001/realmscope/registry";

export default function App() {
  const [query, setQuery] = useState("gno.land/r/sys/users");
  const [rpcUrl] = useState(DEFAULT_ONYX_RPC);
  const [registryPkgPath, setRegistryPkgPath] = useState(
    DEFAULT_REGISTRY_PKG_PATH
  );
  const [status, setStatus] = useState<OnyxStatus | null>(null);
  // Instant frame-0 multi-hop Onyx snapshot (0 blank screen!)
  const [report, setReport] = useState<AuditReport>(() =>
    buildInitialOnyxSnapshot()
  );
  const [dataSource, setDataSource] = useState<"snapshot" | "live" | "sample">(
    "snapshot"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gpaoNotice, setGpaoNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("graph");
  const [showAttest, setShowAttest] = useState(false);
  // Monotonic sequence guard so stale background Onyx RPC never overwrites user selection
  const scanSeqRef = useRef(0);

  // Immediately sync live Onyx-1 status + live multi-hop r/sys/users scan on mount
  useEffect(() => {
    let cancelled = false;
    const seq = ++scanSeqRef.current;

    fetchOnyxStatus(rpcUrl)
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });

    scanOnyxRealm("gno.land/r/sys/users", {
      rpcUrl,
      expandRemoteGraph: true,
      maxDepth: 2,
    })
      .then((liveReport) => {
        if (!cancelled && scanSeqRef.current === seq) {
          setReport(liveReport);
          setDataSource("live");
        }
      })
      .catch(() => {
        // Keep instant Onyx snapshot gracefully if RPC is transiently unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [rpcUrl]);

  const handleScanLive = async (targetPath: string) => {
    const trimmed = targetPath.trim();
    if (!trimmed) return;
    const seq = ++scanSeqRef.current;
    setQuery(trimmed);
    setLoading(true);
    setError(null);
    setGpaoNotice(null);
    try {
      const res = await scanOnyxRealm(trimmed, {
        rpcUrl,
        expandRemoteGraph: true,
        maxDepth: 2,
      });
      if (scanSeqRef.current !== seq) return;
      setReport(res);
      setDataSource("live");
      setActiveTab("graph");
    } catch (err) {
      if (scanSeqRef.current !== seq) return;
      const normalized = trimmed
        .replace(/^https?:\/\/[^/]+\//, "")
        .replace(/^\/+/, "")
        .replace(/\/+$/, "");
      const fullPkg =
        normalized.startsWith("r/") || normalized.startsWith("p/")
          ? `gno.land/${normalized}`
          : normalized;

      const fallback = await buildCommittedOnyxFallback(fullPkg, rpcUrl);
      if (scanSeqRef.current !== seq) return;
      if (fallback) {
        setReport(fallback);
        setDataSource("live");
        setActiveTab("graph");
        setGpaoNotice(
          "Committed on Onyx-1 (Block #1758694 & #1758695) — Pending GPAO EnablePackage"
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to query Onyx Testnet RPC"
        );
      }
    } finally {
      if (scanSeqRef.current === seq) setLoading(false);
    }
  };

  const handleLoadSample = async (key: keyof typeof BUILTIN_SAMPLES) => {
    const sample = BUILTIN_SAMPLES[key];
    const seq = ++scanSeqRef.current;
    setQuery(sample.pkgPath);
    setError(null);
    setGpaoNotice(null);
    setLoading(true);
    try {
      const res = await analyzeRealmFiles(sample.pkgPath, sample.files, {
        rpcUrl,
        renderOutput: sample.renderOutput,
        expandRemoteGraph: false,
      });
      if (scanSeqRef.current !== seq) return;
      setReport(res);
      setDataSource("sample");
      if (key === "vulnerable") setActiveTab("audit");
    } finally {
      if (scanSeqRef.current === seq) setLoading(false);
    }
  };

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

  const gnowebRealmUrl = `${DEFAULT_ONYX_GNOWEB_URL}/${report.pkgPath.replace(/^gno\.land\//, "")}`;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#07090F]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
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
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Onyx-1
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block leading-tight">
                Cross-Realm Dependency Star-Map · Blast Radius Engine · On-Chain
                SVG Badges · MCP
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              data-testid="rpc-status-pill"
              className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900/90 border border-slate-800 text-xs"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  dataSource === "live"
                    ? "bg-emerald-400 animate-pulse"
                    : "bg-sky-400"
                }`}
              />
              <span className="text-slate-300">
                {dataSource === "live"
                  ? "Live Onyx RPC"
                  : dataSource === "sample"
                    ? "Local Sample"
                    : "Onyx Snapshot"}
              </span>
              {status && (
                <span className="font-mono text-emerald-300">
                  #{status.latestBlockHeight}
                </span>
              )}
            </div>

            <button
              onClick={() => setShowAttest(true)}
              data-testid="open-attest-btn"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition shadow-lg shadow-emerald-500/15 cursor-pointer"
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
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Enter any Gno.land Onyx realm path, e.g. gno.land/r/sys/users"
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
              <span>{loading ? "Scanning Onyx..." : "Scan Live Realm"}</span>
            </button>
          </form>

          {/* Presets */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 font-medium mr-0.5">
              Live Onyx-1:
            </span>
            {LIVE_ONYX_PRESETS.map((p) => (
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
            <button
              onClick={() => handleLoadSample("realmscope")}
              data-testid="sample-realmscope"
              className="px-2 py-0.5 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 transition cursor-pointer"
            >
              RealmScope (Real Contract · Grade A)
            </button>
            <button
              onClick={() => handleLoadSample("vulnerable")}
              data-testid="sample-vulnerable"
              className="px-2 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 transition cursor-pointer"
            >
              Vulnerable Vault (Grade F)
            </button>
          </div>

          {gpaoNotice && (
            <div
              data-testid="gpao-pending-banner"
              className="mt-2 px-3 py-1.5 rounded-lg bg-amber-950/45 border border-amber-500/45 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-mono flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                {gpaoNotice}
              </span>
              <a
                href={`${DEFAULT_ONYX_GNOWEB_URL}/u/${ONYX_NAMESPACE}`}
                target="_blank"
                rel="noreferrer"
                className="text-amber-300 hover:text-amber-100 underline font-mono inline-flex items-center gap-1"
              >
                <span>Verify /u/{ONYX_NAMESPACE}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {error && (
            <div className="mt-2 px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-800/70 text-xs text-rose-200 font-mono">
              RPC Error: {error}
            </div>
          )}
        </section>

        {/* Compact KPI + 1:1 On-Chain SVG Badge Strip */}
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
              <a
                href={gnowebRealmUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
              >
                <span>gnoweb</span>
                <ExternalLink className="w-3 h-3" />
              </a>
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
              registryPkgPath={registryPkgPath}
            />
          </div>
        </section>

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
                  label: `Security Audit & Source (${report.findings.length})`,
                  icon: Code2,
                },
                { id: "gnoweb", label: "gnoweb Render Preview", icon: Eye },
                { id: "mcp", label: "MCP / gnomcp Agent", icon: Bot },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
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

          {activeTab === "graph" && (
            <DependencyGraphView
              graph={report.graph}
              onScanNode={(p) => handleScanLive(p)}
            />
          )}

          {activeTab === "audit" && (
            <SourceInspector files={report.files} findings={report.findings} />
          )}

          {activeTab === "gnoweb" && (
            <div className="rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800/80 bg-slate-950/60 flex items-center justify-between text-xs">
                <span className="font-mono text-slate-300">
                  vm/qrender → {report.pkgPath}:
                </span>
                <a
                  href={gnowebRealmUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-400 hover:text-sky-300 flex items-center gap-1"
                >
                  <span>Open on {DEFAULT_ONYX_GNOWEB_URL}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <pre className="p-5 font-mono text-xs text-slate-200 whitespace-pre-wrap leading-relaxed max-h-[500px] overflow-auto">
                {report.renderOutput ||
                  "(This package does not expose a Render() view or returned empty output.)"}
              </pre>
            </div>
          )}

          {activeTab === "mcp" && (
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
        Built for Gno.land Gnome Tavern Hackathon (Onyx Testnet ·{" "}
        <span className="font-mono">onyx-1</span>) · Open Source MIT
      </footer>

      {showAttest && (
        <AttestModal
          report={report}
          registryPkgPath={registryPkgPath}
          onChangeRegistryPkgPath={setRegistryPkgPath}
          onClose={() => setShowAttest(false)}
        />
      )}
    </div>
  );
}
