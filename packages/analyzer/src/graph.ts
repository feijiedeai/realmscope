import {
  DEFAULT_ONYX_RPC,
  fetchRealmSource,
  normalizePkgPath,
  type RealmFile,
} from "./onyx-rpc.js";

export type NodeKind = "target" | "realm" | "package" | "stdlib" | "system";
export type BlastTier = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  depth: number;
  fileCount: number;
  importedByCount: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: "realm-call" | "package-import" | "stdlib-import";
}

export interface DependencyGraph {
  rootId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    totalNodes: number;
    totalEdges: number;
    realmDeps: number;
    packageDeps: number;
    stdlibDeps: number;
  };
}

export interface NodeImpactAnalysis {
  nodeId: string;
  nodeKind: NodeKind;
  directUpstream: string[];
  transitiveUpstream: string[];
  directDownstream: string[];
  transitiveDownstream: string[];
  blastRadiusCount: number;
  blastRadiusPercent: number;
  blastScore: number;
  blastTier: BlastTier;
  upstreamEdgeKeys: string[];
  downstreamEdgeKeys: string[];
}

export interface HotDependency {
  nodeId: string;
  label: string;
  kind: NodeKind;
  blastRadiusCount: number;
  blastScore: number;
  blastTier: BlastTier;
}

export interface GraphBlastSummary {
  rootBlastScore: number;
  rootBlastTier: BlastTier;
  totalDependencies: number;
  maxDepth: number;
  hottestSharedDeps: HotDependency[];
}

export function computeBlastTier(blastScore: number): BlastTier {
  if (blastScore >= 75) return "CRITICAL";
  if (blastScore >= 50) return "HIGH";
  if (blastScore >= 25) return "MEDIUM";
  return "LOW";
}

export function classifyImport(imp: string, isTarget = false): NodeKind {
  if (isTarget) return "target";
  if (imp.startsWith("gno.land/r/sys/")) return "system";
  if (imp.startsWith("gno.land/r/")) return "realm";
  if (imp.startsWith("gno.land/p/")) return "package";
  return "stdlib";
}

export function shortLabel(pkgPath: string): string {
  const clean = pkgPath.replace(/^gno\.land\//, "");
  const parts = clean.split("/");
  if (parts.length <= 3) return clean;
  return `${parts[0]}/${parts[1]}/${parts.slice(-2).join("/")}`;
}

export interface StrictNodeImpactSuccess {
  ok: true;
  impact: NodeImpactAnalysis;
}

export interface StrictNodeImpactError {
  ok: false;
  error: string;
  focusNode: string;
  availableNodes: string[];
}

export type StrictNodeImpactResult =
  | StrictNodeImpactSuccess
  | StrictNodeImpactError;

function isIdentChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === "_"
  );
}

/**
 * Strips `//` line comments and `/* ... *\/` block comments while respecting
 * Go string/rune/raw-backtick literals, and truncates at the first top-level
 * non-import declaration (`func`, `type`, `var`, `const`).
 * Per Go/Gno grammar, all valid `import` declarations must appear in this header.
 */
export function extractGnoImportHeader(source: string): string {
  const out: string[] = [];
  let i = 0;
  const n = source.length;
  let parenDepth = 0;
  let braceDepth = 0;

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : "";

    // Line comment //
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i++;
      out.push(" ");
      continue;
    }

    // Block comment /* ... */
    if (ch === "/" && next === "*") {
      i += 2;
      while (i + 1 < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out.push("\n");
        i++;
      }
      i += 2;
      out.push(" ");
      continue;
    }

    // Double-quoted string literal
    if (ch === '"') {
      out.push(ch);
      i++;
      while (i < n) {
        const c = source[i];
        out.push(c);
        i++;
        if (c === "\\" && i < n) {
          out.push(source[i]);
          i++;
          continue;
        }
        if (c === '"') break;
      }
      continue;
    }

    // Raw backtick string literal
    if (ch === "`") {
      out.push(ch);
      i++;
      while (i < n) {
        const c = source[i];
        out.push(c);
        i++;
        if (c === "`") break;
      }
      continue;
    }

    // Rune literal
    if (ch === "'") {
      out.push(ch);
      i++;
      while (i < n) {
        const c = source[i];
        out.push(c);
        i++;
        if (c === "\\" && i < n) {
          out.push(source[i]);
          i++;
          continue;
        }
        if (c === "'") break;
      }
      continue;
    }

    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;

    // Stop at first top-level non-import declaration keyword (func/type/var/const)
    if (parenDepth === 0 && braceDepth === 0 && isIdentChar(ch)) {
      const start = i;
      while (i < n && isIdentChar(source[i])) i++;
      const word = source.slice(start, i);
      if (
        word === "func" ||
        word === "type" ||
        word === "var" ||
        word === "const"
      ) {
        break;
      }
      out.push(word);
      continue;
    }

    out.push(ch);
    i++;
  }

  return out.join("");
}

export function extractImportsFromGno(source: string): string[] {
  const header = extractGnoImportHeader(source);
  const imports = new Set<string>();

  // Single-line imports: import "pkg" or import alias "pkg"
  const singleRegex = /\bimport\s+(?:(?:[A-Za-z_][A-Za-z0-9_]*|\.)\s+)?"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = singleRegex.exec(header)) !== null) {
    imports.add(match[1]);
  }

  // Block imports: import ( ... )
  const blockRegex = /\bimport\s*\(([\s\S]*?)\)/g;
  while ((match = blockRegex.exec(header)) !== null) {
    const block = match[1];
    const lineRegex = /(?:^|[\n;])\s*(?:(?:[A-Za-z_][A-Za-z0-9_]*|\.)\s+)?"([^"]+)"/g;
    let inner: RegExpExecArray | null;
    while ((inner = lineRegex.exec(block)) !== null) {
      imports.add(inner[1]);
    }
  }

  return Array.from(imports).sort();
}

export function extractPackageImports(files: RealmFile[]): string[] {
  const all = new Set<string>();
  for (const f of files) {
    if (!f.name.endsWith(".gno") || f.name.endsWith("_test.gno")) continue;
    for (const imp of extractImportsFromGno(f.content)) {
      all.add(imp);
    }
  }
  return Array.from(all).sort();
}

/**
 * Computes upstream dependencies (what `nodeId` depends on) and downstream
 * blast radius (what breaks if `nodeId` is compromised or panics).
 */
export function analyzeNodeImpact(
  graph: DependencyGraph,
  nodeId: string
): NodeImpactAnalysis {
  const nodeMap = new Map<string, GraphNode>();
  for (const n of graph.nodes) nodeMap.set(n.id, n);

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();

  for (const e of graph.edges) {
    const out = outgoing.get(e.source) ?? [];
    out.push(e.target);
    outgoing.set(e.source, out);

    const inc = incoming.get(e.target) ?? [];
    inc.push(e.source);
    incoming.set(e.target, inc);
  }

  // BFS Upstream (outgoing edges: source -> target)
  const directUpstream = Array.from(new Set(outgoing.get(nodeId) ?? [])).sort();
  const visitedUp = new Set<string>([nodeId]);
  const transitiveUpstreamSet = new Set<string>();
  const upstreamEdgeKeys: string[] = [];
  const upQueue: string[] = [nodeId];

  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const next of outgoing.get(cur) ?? []) {
      upstreamEdgeKeys.push(`${cur}->${next}`);
      if (!visitedUp.has(next)) {
        visitedUp.add(next);
        transitiveUpstreamSet.add(next);
        upQueue.push(next);
      }
    }
  }

  // BFS Downstream Blast Radius (incoming edges: dependent -> cur)
  const directDownstream = Array.from(new Set(incoming.get(nodeId) ?? [])).sort();
  const visitedDown = new Set<string>([nodeId]);
  const transitiveDownstreamSet = new Set<string>();
  const downstreamEdgeKeys: string[] = [];
  const downQueue: string[] = [nodeId];

  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const dependent of incoming.get(cur) ?? []) {
      downstreamEdgeKeys.push(`${dependent}->${cur}`);
      if (!visitedDown.has(dependent)) {
        visitedDown.add(dependent);
        transitiveDownstreamSet.add(dependent);
        downQueue.push(dependent);
      }
    }
  }

  const transitiveUpstream = Array.from(transitiveUpstreamSet).sort();
  const transitiveDownstream = Array.from(transitiveDownstreamSet).sort();
  const otherNodesCount = Math.max(1, graph.nodes.length - 1);
  const blastRadiusCount = transitiveDownstream.length;
  const blastRadiusPercent = Math.min(
    100,
    Math.round((blastRadiusCount / otherNodesCount) * 100)
  );

  // Composite Blast Score (0..100):
  // - For shared dependencies: driven by downstream blast radius & realm dependents
  // - For root target realm (0 downstream in local subgraph): driven by cross-realm & package exposure surface
  const nodeKind = nodeMap.get(nodeId)?.kind ?? "stdlib";
  let rawScore = 0;

  if (blastRadiusCount > 0) {
    let impactedRealms = 0;
    for (const id of transitiveDownstream) {
      const k = nodeMap.get(id)?.kind;
      if (k === "target" || k === "realm" || k === "system") impactedRealms++;
    }
    rawScore = Math.round(
      blastRadiusPercent * 0.55 +
        Math.min(45, impactedRealms * 18 + directDownstream.length * 6)
    );
  } else {
    let upRealms = 0;
    let upPackages = 0;
    for (const id of transitiveUpstream) {
      const k = nodeMap.get(id)?.kind;
      if (k === "realm" || k === "system") upRealms++;
      else if (k === "package") upPackages++;
    }
    rawScore = Math.min(100, upRealms * 22 + upPackages * 9 + Math.min(15, transitiveUpstream.length * 2));
  }

  const blastScore = Math.max(0, Math.min(100, rawScore));

  return {
    nodeId,
    nodeKind,
    directUpstream,
    transitiveUpstream,
    directDownstream,
    transitiveDownstream,
    blastRadiusCount,
    blastRadiusPercent,
    blastScore,
    blastTier: computeBlastTier(blastScore),
    upstreamEdgeKeys: Array.from(new Set(upstreamEdgeKeys)),
    downstreamEdgeKeys: Array.from(new Set(downstreamEdgeKeys)),
  };
}

/**
 * Validates that `nodeId` exists in `graph.nodes` before computing Blast Radius.
 * Prevents silent ghost-node fallback data in MCP / CLI / UI callers.
 */
export function analyzeNodeImpactStrict(
  graph: DependencyGraph,
  nodeId: string
): StrictNodeImpactResult {
  const exists = graph.nodes.some((n) => n.id === nodeId);
  if (!exists) {
    const availableNodes = graph.nodes.map((n) => n.id).sort();
    return {
      ok: false,
      error: `Focus node "${nodeId}" was not found in the dependency subgraph of "${graph.rootId}".`,
      focusNode: nodeId,
      availableNodes,
    };
  }
  return {
    ok: true,
    impact: analyzeNodeImpact(graph, nodeId),
  };
}

export function computeGraphBlastSummary(
  graph: DependencyGraph
): GraphBlastSummary {
  const rootImpact = analyzeNodeImpact(graph, graph.rootId);
  let maxDepth = 0;
  const hotCandidates: HotDependency[] = [];

  for (const n of graph.nodes) {
    if (n.depth > maxDepth) maxDepth = n.depth;
    if (n.id === graph.rootId || n.kind === "stdlib") continue;
    const impact = analyzeNodeImpact(graph, n.id);
    hotCandidates.push({
      nodeId: n.id,
      label: n.label,
      kind: n.kind,
      blastRadiusCount: impact.blastRadiusCount,
      blastScore: impact.blastScore,
      blastTier: impact.blastTier,
    });
  }

  hotCandidates.sort(
    (a, b) =>
      b.blastScore - a.blastScore || b.blastRadiusCount - a.blastRadiusCount
  );

  return {
    rootBlastScore: rootImpact.blastScore,
    rootBlastTier: rootImpact.blastTier,
    totalDependencies: Math.max(0, graph.nodes.length - 1),
    maxDepth,
    hottestSharedDeps: hotCandidates.slice(0, 5),
  };
}

export function buildLocalDependencyGraph(
  pkgPath: string,
  files: RealmFile[]
): DependencyGraph {
  const rootId = normalizePkgPath(pkgPath);
  const imports = extractPackageImports(files);
  const nodesMap = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  nodesMap.set(rootId, {
    id: rootId,
    label: shortLabel(rootId),
    kind: "target",
    depth: 0,
    fileCount: files.length,
    importedByCount: 0,
  });

  for (const imp of imports) {
    const kind = classifyImport(imp, false);
    if (!nodesMap.has(imp)) {
      nodesMap.set(imp, {
        id: imp,
        label: shortLabel(imp),
        kind,
        depth: 1,
        fileCount: 0,
        importedByCount: 1,
      });
    }
    edges.push({
      source: rootId,
      target: imp,
      kind:
        kind === "realm" || kind === "system"
          ? "realm-call"
          : kind === "package"
            ? "package-import"
            : "stdlib-import",
    });
  }

  return finalizeGraph(rootId, nodesMap, edges);
}

export async function buildLiveDependencyGraph(
  pkgPath: string,
  initialFiles: RealmFile[],
  options: { rpcUrl?: string; maxDepth?: number; maxRemoteFetches?: number } = {}
): Promise<DependencyGraph> {
  const rpcUrl = options.rpcUrl ?? DEFAULT_ONYX_RPC;
  const maxDepth = options.maxDepth ?? 2;
  const maxRemoteFetches = options.maxRemoteFetches ?? 10;

  const rootId = normalizePkgPath(pkgPath);
  const nodesMap = new Map<string, GraphNode>();
  const edgeSet = new Set<string>();
  const edges: GraphEdge[] = [];

  nodesMap.set(rootId, {
    id: rootId,
    label: shortLabel(rootId),
    kind: "target",
    depth: 0,
    fileCount: initialFiles.length,
    importedByCount: 0,
  });

  const queue: Array<{ id: string; depth: number; files?: RealmFile[] }> = [
    { id: rootId, depth: 0, files: initialFiles },
  ];
  const visited = new Set<string>([rootId]);
  let remoteFetches = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    let currentFiles = current.files;

    if (!currentFiles) {
      if (
        !current.id.startsWith("gno.land/") ||
        remoteFetches >= maxRemoteFetches
      ) {
        continue;
      }
      try {
        remoteFetches++;
        const fetched = await fetchRealmSource(current.id, rpcUrl);
        currentFiles = fetched.files;
        const node = nodesMap.get(current.id);
        if (node) node.fileCount = currentFiles.length;
      } catch {
        continue;
      }
    }

    const imports = extractPackageImports(currentFiles);
    for (const imp of imports) {
      const kind = classifyImport(imp, imp === rootId);
      const existing = nodesMap.get(imp);
      if (existing) {
        existing.importedByCount += 1;
      } else {
        nodesMap.set(imp, {
          id: imp,
          label: shortLabel(imp),
          kind,
          depth: current.depth + 1,
          fileCount: 0,
          importedByCount: 1,
        });
      }

      const edgeKey = `${current.id}->${imp}`;
      if (!edgeSet.has(edgeKey)) {
        edgeSet.add(edgeKey);
        edges.push({
          source: current.id,
          target: imp,
          kind:
            kind === "realm" || kind === "system"
              ? "realm-call"
              : kind === "package"
                ? "package-import"
                : "stdlib-import",
        });
      }

      if (
        current.depth + 1 < maxDepth &&
        imp.startsWith("gno.land/") &&
        !visited.has(imp)
      ) {
        visited.add(imp);
        queue.push({ id: imp, depth: current.depth + 1 });
      }
    }
  }

  return finalizeGraph(rootId, nodesMap, edges);
}

function finalizeGraph(
  rootId: string,
  nodesMap: Map<string, GraphNode>,
  edges: GraphEdge[]
): DependencyGraph {
  const nodes = Array.from(nodesMap.values());
  let realmDeps = 0;
  let packageDeps = 0;
  let stdlibDeps = 0;

  for (const n of nodes) {
    if (n.id === rootId) continue;
    if (n.kind === "realm" || n.kind === "system") realmDeps++;
    else if (n.kind === "package") packageDeps++;
    else stdlibDeps++;
  }

  return {
    rootId,
    nodes,
    edges,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      realmDeps,
      packageDeps,
      stdlibDeps,
    },
  };
}
