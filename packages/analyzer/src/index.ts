import {
  DEFAULT_ONYX_RPC,
  fetchOnyxStatus,
  fetchRealmSource,
  normalizePkgPath,
  type FetchedRealm,
  type OnyxStatus,
  type RealmFile,
} from "./onyx-rpc.js";
import {
  analyzeNodeImpact,
  buildLiveDependencyGraph,
  buildLocalDependencyGraph,
  computeGraphBlastSummary,
  type DependencyGraph,
  type GraphBlastSummary,
} from "./graph.js";
import { RULE_CATALOG, runSecurityRules, type Finding } from "./rules.js";
import {
  buildAuditTxLink,
  computeScore,
  computeSourceHash,
  type ScoreSummary,
} from "./score.js";

export * from "./onyx-rpc.js";
export * from "./rules.js";
export * from "./graph.js";
export * from "./score.js";

export interface AuditReport {
  pkgPath: string;
  chainId: string;
  rpcUrl: string;
  scannedAt: string;
  files: RealmFile[];
  renderOutput?: string;
  findings: Finding[];
  summary: ScoreSummary;
  graph: DependencyGraph;
  blastSummary: GraphBlastSummary;
  exportedFunctions: string[];
}

export function extractExportedFunctions(files: RealmFile[]): string[] {
  const funcs = new Set<string>();
  for (const f of files) {
    if (!f.name.endsWith(".gno") || f.name.endsWith("_test.gno")) continue;
    const regex = /^\s*func\s+([A-Z][A-Za-z0-9_]*)\s*\(([^)]*)\)/gm;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(f.content)) !== null) {
      funcs.add(`${m[1]}(${m[2].trim()})`);
    }
  }
  return Array.from(funcs).sort();
}

export async function analyzeRealmFiles(
  pkgPath: string,
  files: RealmFile[],
  options: {
    rpcUrl?: string;
    chainId?: string;
    renderOutput?: string;
    expandRemoteGraph?: boolean;
    maxDepth?: number;
  } = {}
): Promise<AuditReport> {
  const normalized = normalizePkgPath(pkgPath);
  const findings = runSecurityRules(normalized, files);
  const { score, grade, counts } = computeScore(findings);
  const sourceHash = await computeSourceHash(files);
  const graph = options.expandRemoteGraph
    ? await buildLiveDependencyGraph(normalized, files, {
        rpcUrl: options.rpcUrl ?? DEFAULT_ONYX_RPC,
        maxDepth: options.maxDepth ?? 2,
      })
    : buildLocalDependencyGraph(normalized, files);

  const blastSummary = computeGraphBlastSummary(graph);

  return {
    pkgPath: normalized,
    chainId: options.chainId ?? "onyx-1",
    rpcUrl: options.rpcUrl ?? DEFAULT_ONYX_RPC,
    scannedAt: new Date().toISOString(),
    files,
    renderOutput: options.renderOutput,
    findings,
    summary: { score, grade, counts, sourceHash },
    graph,
    blastSummary,
    exportedFunctions: extractExportedFunctions(files),
  };
}

export async function scanOnyxRealm(
  pkgPath: string,
  options: {
    rpcUrl?: string;
    expandRemoteGraph?: boolean;
    maxDepth?: number;
  } = {}
): Promise<AuditReport> {
  const rpcUrl = options.rpcUrl ?? DEFAULT_ONYX_RPC;
  const fetched: FetchedRealm = await fetchRealmSource(pkgPath, rpcUrl);
  return analyzeRealmFiles(fetched.pkgPath, fetched.files, {
    rpcUrl,
    chainId: fetched.chainId,
    renderOutput: fetched.renderOutput,
    expandRemoteGraph: options.expandRemoteGraph ?? true,
    maxDepth: options.maxDepth ?? 2,
  });
}

export {
  RULE_CATALOG,
  analyzeNodeImpact,
  computeGraphBlastSummary,
  fetchOnyxStatus,
  buildAuditTxLink,
  type OnyxStatus,
};
