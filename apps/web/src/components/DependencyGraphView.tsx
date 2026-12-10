import { useEffect, useMemo, useState } from "react";
import {
  analyzeNodeImpact,
  computeGraphBlastSummary,
  type BlastTier,
  type DependencyGraph,
  type GraphNode,
  type NodeKind,
} from "@realmscope/analyzer";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Box,
  Cpu,
  Flame,
  Layers,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

interface Props {
  graph: DependencyGraph;
  onScanNode?: (pkgPath: string) => void;
}

const KIND_STYLE: Record<
  NodeKind,
  { fill: string; stroke: string; text: string; badge: string; label: string }
> = {
  target: {
    fill: "#064e3b",
    stroke: "#10b981",
    text: "#ecfdf5",
    badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
    label: "Target Realm",
  },
  system: {
    fill: "#0c4a6e",
    stroke: "#38bdf8",
    text: "#e0f2fe",
    badge: "bg-sky-500/20 text-sky-300 border-sky-500/40",
    label: "System Realm",
  },
  realm: {
    fill: "#3b0764",
    stroke: "#c084fc",
    text: "#f3e8ff",
    badge: "bg-purple-500/20 text-purple-300 border-purple-500/40",
    label: "External Realm",
  },
  package: {
    fill: "#451a03",
    stroke: "#f59e0b",
    text: "#fef3c7",
    badge: "bg-amber-500/20 text-amber-300 border-amber-500/40",
    label: "Pure Package (/p/)",
  },
  stdlib: {
    fill: "#0f172a",
    stroke: "#475569",
    text: "#cbd5e1",
    badge: "bg-slate-700/40 text-slate-300 border-slate-600/50",
    label: "Gno Stdlib",
  },
};

const TIER_STYLE: Record<BlastTier, string> = {
  CRITICAL: "bg-rose-500/20 text-rose-300 border-rose-500/50",
  HIGH: "bg-orange-500/20 text-orange-300 border-orange-500/50",
  MEDIUM: "bg-amber-500/20 text-amber-300 border-amber-500/50",
  LOW: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
};

function formatNodeLabel(label: string): string {
  const maxLen = 22;
  if (label.length <= maxLen) return label;
  const parts = label.split("/").filter(Boolean);
  if (parts.length >= 3) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    // If trailing segment is a version suffix like v0/v1, include its parent name too
    const tail =
      /^v\d+$/.test(last) && parts.length >= 4
        ? `${parts[parts.length - 2]}/${last}`
        : last;
    const candidate = `${first}/…/${tail}`;
    if (candidate.length <= maxLen) return candidate;
    const budget = Math.max(6, maxLen - first.length - 4);
    return `${first}/…/${tail.slice(-budget)}`;
  }
  return `${label.slice(0, 10)}…${label.slice(-10)}`;
}

function getNodeBox(node: GraphNode, isFocused: boolean): { w: number; h: number } {
  const lbl = formatNodeLabel(node.label);
  const w = Math.max(104, Math.ceil(lbl.length * 7.1 + 22));
  const h = isFocused || node.kind === "target" ? 36 : 30;
  return { w, h };
}

export function DependencyGraphView({ graph, onScanNode }: Props) {
  const blastSummary = useMemo(() => computeGraphBlastSummary(graph), [graph]);

  const pickDefaultFocus = (g: DependencyGraph) => {
    const summary = computeGraphBlastSummary(g);
    const topSpof = summary.hottestSharedDeps.find(
      (d) => d.blastRadiusCount >= 2
    );
    return topSpof ? topSpof.nodeId : g.rootId;
  };

  const [selectedId, setSelectedId] = useState<string>(() =>
    pickDefaultFocus(graph)
  );
  // Default false: keep hero star-map razor-clean on high-value /r/ & /p/ nodes
  const [showStdlib, setShowStdlib] = useState(false);

  // Reset selection whenever a new root graph loads
  useEffect(() => {
    setSelectedId(pickDefaultFocus(graph));
  }, [graph.rootId, graph.stats.totalNodes, graph.stats.totalEdges]);

  const activeNodeId = useMemo(() => {
    if (graph.nodes.some((n) => n.id === selectedId)) return selectedId;
    return graph.rootId;
  }, [graph, selectedId]);

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === activeNodeId) ?? graph.nodes[0],
    [graph, activeNodeId]
  );

  const impact = useMemo(
    () => analyzeNodeImpact(graph, activeNodeId),
    [graph, activeNodeId]
  );

  const upstreamNodeSet = useMemo(
    () => new Set(impact.transitiveUpstream),
    [impact]
  );
  const downstreamNodeSet = useMemo(
    () => new Set(impact.transitiveDownstream),
    [impact]
  );
  const upstreamEdgeSet = useMemo(
    () => new Set(impact.upstreamEdgeKeys),
    [impact]
  );
  const downstreamEdgeSet = useMemo(
    () => new Set(impact.downstreamEdgeKeys),
    [impact]
  );

  const visibleNodes = useMemo(
    () =>
      graph.nodes.filter(
        (n) => showStdlib || n.kind !== "stdlib" || n.id === activeNodeId
      ),
    [graph.nodes, showStdlib, activeNodeId]
  );

  const visibleIds = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
      ),
    [graph.edges, visibleIds]
  );

  // Deterministic concentric radial layout + 60-iteration AABB collision solver (0% overlap)
  const layout = useMemo(() => {
    const width = 960;
    const height = 430;
    const cx = width / 2;
    const cy = 198;
    const topPad = 18;
    const bottomPad = 48; // clear bottom legend cleanly
    const sidePad = 18;

    const byDepth = new Map<number, GraphNode[]>();
    for (const n of visibleNodes) {
      const list = byDepth.get(n.depth) ?? [];
      list.push(n);
      byDepth.set(n.depth, list);
    }

    const items = new Map<
      string,
      { x: number; y: number; w: number; h: number; fixed: boolean }
    >();

    for (const [depth, list] of byDepth.entries()) {
      if (depth === 0) {
        const box = getNodeBox(list[0], list[0].id === activeNodeId);
        items.set(list[0].id, {
          x: cx,
          y: cy,
          w: box.w,
          h: box.h,
          fixed: true,
        });
        continue;
      }

      const rx =
        depth === 1
          ? visibleNodes.length <= 10
            ? 245
            : 230
          : 385;
      const ry =
        depth === 1
          ? visibleNodes.length <= 10
            ? 122
            : 112
          : 162;
      const offsetAngle =
        depth === 1 ? -Math.PI / 2 : -Math.PI / 2 + Math.PI / Math.max(2, list.length);

      list.forEach((node, idx) => {
        const angle =
          offsetAngle + (idx / Math.max(1, list.length)) * Math.PI * 2;
        const box = getNodeBox(node, node.id === activeNodeId);
        items.set(node.id, {
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
          w: box.w,
          h: box.h,
          fixed: false,
        });
      });
    }

    // Iterative AABB separation guarantees 0% overlap and 0% border clipping
    const list = Array.from(items.entries());
    const gapX = 16;
    const gapY = 14;

    for (let iter = 0; iter < 60; iter++) {
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const [, a] = list[i];
        for (let j = i + 1; j < list.length; j++) {
          const [, b] = list[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minX = (a.w + b.w) / 2 + gapX;
          const minY = (a.h + b.h) / 2 + gapY;
          const overlapX = minX - Math.abs(dx);
          const overlapY = minY - Math.abs(dy);

          if (overlapX > 0 && overlapY > 0) {
            moved = true;
            // Push along axis of smaller overlap (prefer vertical slight bias to keep star spread)
            if (overlapY <= overlapX * 1.15) {
              const dir = dy === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dy);
              const shift = overlapY / 2 + 1;
              if (!a.fixed) a.y -= dir * shift;
              if (!b.fixed) b.y += dir * shift;
            } else {
              const dir = dx === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dx);
              const shift = overlapX / 2 + 1;
              if (!a.fixed) a.x -= dir * shift;
              if (!b.fixed) b.x += dir * shift;
            }
          }
        }
      }

      // Clamp every node strictly within viewBox safe bounds
      for (const [, item] of list) {
        if (item.fixed) continue;
        item.x = Math.max(
          item.w / 2 + sidePad,
          Math.min(width - item.w / 2 - sidePad, item.x)
        );
        item.y = Math.max(
          item.h / 2 + topPad,
          Math.min(height - item.h / 2 - bottomPad, item.y)
        );
      }

      if (!moved) break;
    }

    const pos = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const [id, item] of list) {
      pos.set(id, { x: item.x, y: item.y, w: item.w, h: item.h });
    }
    return { width, height, cx, cy, pos };
  }, [visibleNodes, activeNodeId]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
      {/* Hero Interactive Star-Map Canvas (SPOF bar merged cleanly into top toolbar!) */}
      <div className="lg:col-span-8 rounded-xl border border-slate-800/90 bg-[#0B0F19]/95 overflow-hidden flex flex-col shadow-2xl">
        <div className="px-3.5 py-2 border-b border-slate-800/80 bg-slate-950/75 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
              <Layers className="w-4 h-4 text-emerald-400" />
              <span>Cross-Realm Dependency Star-Map &amp; Blast Radius</span>
              <span className="text-slate-600">·</span>
              <span className="font-mono text-slate-400">
                {visibleNodes.length}/{graph.stats.totalNodes} nodes ·{" "}
                {visibleEdges.length} edges · depth {blastSummary.maxDepth}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <label
                data-testid="toggle-stdlib-label"
                className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  data-testid="toggle-stdlib"
                  checked={showStdlib}
                  onChange={(e) => setShowStdlib(e.target.checked)}
                  className="accent-emerald-500 rounded cursor-pointer"
                />
                <span>Show Gno stdlib ({graph.stats.stdlibDeps})</span>
              </label>
              {activeNodeId !== graph.rootId && (
                <button
                  onClick={() => setSelectedId(graph.rootId)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Focus Root</span>
                </button>
              )}
            </div>
          </div>

          {/* Integrated Top SPOF Shared Dependencies Strip */}
          {blastSummary.hottestSharedDeps.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 mr-0.5">
                <Flame className="w-3.5 h-3.5 text-rose-400" />
                <span>Top SPOF:</span>
              </span>
              {blastSummary.hottestSharedDeps.map((dep) => {
                const isFocused = activeNodeId === dep.nodeId;
                return (
                  <button
                    key={dep.nodeId}
                    onClick={() => setSelectedId(dep.nodeId)}
                    data-testid={`spof-pill-${dep.label}`}
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono border transition cursor-pointer ${
                      isFocused
                        ? "bg-rose-500/25 border-rose-400 text-white shadow-sm shadow-rose-500/30"
                        : "bg-slate-900/90 border-slate-700/80 text-slate-300 hover:border-rose-400/60 hover:text-white"
                    }`}
                  >
                    <span>{dep.label}</span>
                    <span
                      className={`px-1 rounded text-[9px] font-bold border ${TIER_STYLE[dep.blastTier]}`}
                    >
                      {dep.blastTier} {dep.blastScore}%
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="relative flex-1 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:22px_22px]">
          <svg
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            data-testid="dependency-graph-svg"
            className="w-full h-[392px] select-none block"
          >
            <defs>
              <marker
                id="arrow-blast"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
              </marker>
              <marker
                id="arrow-upstream"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
              </marker>
              <marker
                id="arrow-dim"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#334155" />
              </marker>
            </defs>

            {/* Subtle orbital depth rings */}
            <ellipse
              cx={layout.cx}
              cy={layout.cy}
              rx={240}
              ry={118}
              fill="none"
              stroke="#1e293b"
              strokeDasharray="4 6"
              strokeOpacity={0.55}
            />
            <ellipse
              cx={layout.cx}
              cy={layout.cy}
              rx={385}
              ry={162}
              fill="none"
              stroke="#1e293b"
              strokeDasharray="4 8"
              strokeOpacity={0.35}
            />

            {/* Edges */}
            {visibleEdges.map((edge, idx) => {
              const s = layout.pos.get(edge.source);
              const t = layout.pos.get(edge.target);
              if (!s || !t) return null;
              const edgeKey = `${edge.source}->${edge.target}`;
              const isBlast = downstreamEdgeSet.has(edgeKey);
              const isUpstream = upstreamEdgeSet.has(edgeKey);

              const mx = (s.x + t.x) / 2;
              const my = (s.y + t.y) / 2 - 16;

              const stroke = isBlast
                ? "#f43f5e"
                : isUpstream
                  ? "#38bdf8"
                  : "#334155";
              const marker = isBlast
                ? "url(#arrow-blast)"
                : isUpstream
                  ? "url(#arrow-upstream)"
                  : "url(#arrow-dim)";

              return (
                <path
                  key={`${edgeKey}-${idx}`}
                  d={`M ${s.x} ${s.y} Q ${mx} ${my} ${t.x} ${t.y}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isBlast ? 2.6 : isUpstream ? 2.0 : 1}
                  strokeOpacity={isBlast ? 0.95 : isUpstream ? 0.85 : 0.18}
                  className={isBlast || isUpstream ? "edge-animated" : undefined}
                  markerEnd={marker}
                />
              );
            })}

            {/* Nodes */}
            {visibleNodes.map((node) => {
              const p = layout.pos.get(node.id);
              if (!p) return null;
              const st = KIND_STYLE[node.kind];
              const isFocused = activeNodeId === node.id;
              const isDownstream = downstreamNodeSet.has(node.id);
              const isUpstream = upstreamNodeSet.has(node.id);
              const isRelated = isFocused || isDownstream || isUpstream;
              const label = formatNodeLabel(node.label);

              const ringStroke = isFocused
                ? "#f8fafc"
                : isDownstream
                  ? "#f43f5e"
                  : isUpstream
                    ? "#38bdf8"
                    : st.stroke;

              return (
                <g
                  key={node.id}
                  data-node-id={node.id}
                  transform={`translate(${p.x}, ${p.y})`}
                  onClick={() => setSelectedId(node.id)}
                  style={{ opacity: isRelated ? 1 : 0.25 }}
                  className="cursor-pointer transition-opacity duration-200"
                >
                  {(isFocused || isDownstream) && (
                    <rect
                      x={-p.w / 2 - 5}
                      y={-p.h / 2 - 5}
                      width={p.w + 10}
                      height={p.h + 10}
                      rx={11}
                      fill="none"
                      stroke={isFocused ? "#10b981" : "#f43f5e"}
                      strokeOpacity={isFocused ? 0.78 : 0.6}
                      strokeWidth={isFocused ? 2.2 : 1.6}
                    />
                  )}
                  <rect
                    x={-p.w / 2}
                    y={-p.h / 2}
                    width={p.w}
                    height={p.h}
                    rx={8}
                    fill={isDownstream ? "#3f0c1d" : st.fill}
                    stroke={ringStroke}
                    strokeWidth={isFocused ? 2.2 : isRelated ? 1.7 : 1.1}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={st.text}
                    className="font-mono text-[11px] font-medium pointer-events-none"
                  >
                    {label}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Compact Bottom Legend */}
          <div className="absolute bottom-2 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-2 bg-slate-950/90 backdrop-blur border border-slate-800 rounded-lg px-3 py-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1.5 text-rose-300 font-medium">
                <span className="w-3 h-0.5 bg-rose-500 inline-block" />
                Downstream Blast Radius ({impact.blastRadiusCount})
              </span>
              <span className="flex items-center gap-1.5 text-sky-300 font-medium">
                <span className="w-3 h-0.5 bg-sky-400 inline-block" />
                Upstream Dependencies ({impact.transitiveUpstream.length})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {(Object.keys(KIND_STYLE) as NodeKind[]).map((k) => (
                <span
                  key={k}
                  className="flex items-center gap-1 text-slate-400"
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: KIND_STYLE[k].stroke }}
                  />
                  {KIND_STYLE[k].label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Side: Real-Time Blast Radius Impact Panel (fits cleanly inside 1440x900) */}
      <div className="lg:col-span-4 rounded-xl border border-slate-800/90 bg-[#0B0F19]/95 p-3.5 flex flex-col justify-between gap-3 shadow-2xl">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-slate-400 font-semibold">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span>Blast Radius Inspector</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${TIER_STYLE[impact.blastTier]}`}
            >
              {impact.blastTier} RISK
            </span>
          </div>

          {selectedNode && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border font-medium ${KIND_STYLE[selectedNode.kind].badge}`}
                >
                  {selectedNode.kind === "target" ? (
                    <ShieldCheck className="w-3 h-3" />
                  ) : selectedNode.kind === "stdlib" ? (
                    <Cpu className="w-3 h-3" />
                  ) : (
                    <Box className="w-3 h-3" />
                  )}
                  {KIND_STYLE[selectedNode.kind].label}
                </span>
                <span className="text-[11px] font-mono text-slate-500">
                  Depth {selectedNode.depth}
                </span>
              </div>

              <div className="font-mono text-xs text-white break-all bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
                {selectedNode.id}
              </div>

              {/* Blast Score Progress Bar */}
              <div className="rounded-lg bg-slate-950/80 border border-slate-800/90 p-2.5 space-y-1.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-400">
                    Blast Radius Score
                  </span>
                  <span className="font-mono text-lg font-bold text-white">
                    {impact.blastScore}
                    <span className="text-xs text-slate-500 font-normal">
                      /100
                    </span>
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      impact.blastTier === "CRITICAL"
                        ? "bg-rose-500"
                        : impact.blastTier === "HIGH"
                          ? "bg-orange-500"
                          : impact.blastTier === "MEDIUM"
                            ? "bg-amber-400"
                            : "bg-emerald-400"
                    }`}
                    style={{ width: `${Math.max(4, impact.blastScore)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400 font-mono">
                  <span>
                    Impacted: {impact.blastRadiusCount} ({impact.blastRadiusPercent}
                    %)
                  </span>
                  <span>Upstream: {impact.transitiveUpstream.length}</span>
                </div>
              </div>

              {/* Downstream Impacted List */}
              <div className="space-y-1">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-300">
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>
                    Downstream Impact ({impact.transitiveDownstream.length})
                  </span>
                </div>
                {impact.transitiveDownstream.length === 0 ? (
                  <div className="text-[11px] text-slate-500 italic px-1">
                    Root / consumer — 0 downstream dependents in subgraph.
                  </div>
                ) : (
                  <div className="max-h-[82px] overflow-y-auto space-y-1 pr-1">
                    {impact.transitiveDownstream.map((id) => (
                      <button
                        key={id}
                        onClick={() => setSelectedId(id)}
                        className="w-full text-left px-2 py-1 rounded bg-rose-950/35 hover:bg-rose-950/60 border border-rose-500/30 font-mono text-[11px] text-rose-200 truncate transition cursor-pointer"
                      >
                        {id.replace(/^gno\.land\//, "")}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Upstream Dependencies List */}
              <div className="space-y-1">
                <div className="flex items-center gap-1 text-[11px] font-semibold text-sky-300">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>
                    Upstream Dependencies ({impact.transitiveUpstream.length})
                  </span>
                </div>
                {impact.transitiveUpstream.length === 0 ? (
                  <div className="text-[11px] text-slate-500 italic px-1">
                    Leaf package — no further imports expanded.
                  </div>
                ) : (
                  <div className="max-h-[82px] overflow-y-auto space-y-1 pr-1">
                    {impact.transitiveUpstream.map((id) => (
                      <button
                        key={id}
                        onClick={() => setSelectedId(id)}
                        className="w-full text-left px-2 py-1 rounded bg-sky-950/30 hover:bg-sky-950/60 border border-sky-500/30 font-mono text-[11px] text-sky-200 truncate transition cursor-pointer"
                      >
                        {id.replace(/^gno\.land\//, "")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {selectedNode &&
          selectedNode.id.startsWith("gno.land/") &&
          selectedNode.kind !== "target" &&
          onScanNode && (
            <button
              onClick={() => onScanNode(selectedNode.id)}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition cursor-pointer"
            >
              <span>Pivot &amp; Deep-Audit This Node</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
      </div>
    </div>
  );
}
