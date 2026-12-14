#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  DEFAULT_MAINNET_RPC,
  DEFAULT_ONYX_RPC,
  analyzeNodeImpactStrict,
  buildAuditTxLink,
  fetchOnyxStatus,
  fetchRealmFile,
  fetchRealmSource,
  normalizePkgPath,
  resolveNetworkConfig,
  scanOnyxRealm,
  type DependencyGraph,
} from "@realmscope/analyzer";

const networkSchema = z
  .enum(["onyx-1", "gnoland-1"])
  .optional()
  .describe(
    `Target Gno network: "onyx-1" (${DEFAULT_ONYX_RPC}) or "gnoland-1" (${DEFAULT_MAINNET_RPC})`
  );

function toMermaid(graph: DependencyGraph): string {
  const lines = ["graph LR"];
  const idMap = new Map<string, string>();
  graph.nodes.forEach((n, idx) => {
    const key = `N${idx}`;
    idMap.set(n.id, key);
    const shape =
      n.kind === "target"
        ? `(["${n.label}"])`
        : n.kind === "realm" || n.kind === "system"
          ? `["${n.label}"]`
          : `("${n.label}")`;
    lines.push(`  ${key}${shape}`);
  });
  for (const e of graph.edges) {
    const src = idMap.get(e.source);
    const dst = idMap.get(e.target);
    if (src && dst) {
      lines.push(`  ${src} --> ${dst}`);
    }
  }
  return lines.join("\n");
}

const server = new McpServer({
  name: "realmscope-mcp",
  version: "1.0.0",
});

server.tool(
  "scan_onyx_realm",
  "Fetch live Gno source code from Onyx Testnet (onyx-1) or Gno Mainnet (gnoland-1), run all 10 Gno-native security rules, compute a deterministic audit score, SHA-256 fingerprint, dependency graph, and Blast Radius summary.",
  {
    pkgPath: z
      .string()
      .describe(
        "Gno realm or package path, e.g. gno.land/r/sys/users or r/sys/users"
      ),
    network: networkSchema,
    rpcUrl: z
      .string()
      .optional()
      .describe(`Custom RPC URL (defaults to network RPC, e.g. ${DEFAULT_ONYX_RPC})`),
    maxDepth: z
      .number()
      .int()
      .min(1)
      .max(3)
      .optional()
      .describe("Dependency graph expansion depth (1-3, default 2)"),
  },
  async ({ pkgPath, network, rpcUrl, maxDepth }) => {
    const net = resolveNetworkConfig(network, rpcUrl);
    const report = await scanOnyxRealm(pkgPath, {
      network: net.id,
      rpcUrl: net.rpcUrl,
      expandRemoteGraph: true,
      maxDepth: maxDepth ?? 2,
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              pkgPath: report.pkgPath,
              chainId: report.chainId,
              score: report.summary.score,
              grade: report.summary.grade,
              sourceHash: report.summary.sourceHash,
              severityCounts: report.summary.counts,
              blastSummary: report.blastSummary,
              exportedFunctions: report.exportedFunctions,
              graphStats: report.graph.stats,
              findings: report.findings,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "compute_blast_radius",
  "Traverse the multi-hop Gno dependency graph (Onyx or Mainnet) of a root realm and compute the exact Upstream Dependencies and Downstream Blast Radius (impacted realms/packages, blast score, tier, and single-point-of-failure ranking) for any selected node.",
  {
    rootPkgPath: z
      .string()
      .describe("Root Gno realm path to expand from on Onyx Testnet or Gno Mainnet"),
    focusNodePath: z
      .string()
      .optional()
      .describe(
        "Optional dependency node inside the graph to inspect Blast Radius for (defaults to rootPkgPath)"
      ),
    network: networkSchema,
    rpcUrl: z.string().optional(),
    maxDepth: z.number().int().min(1).max(3).optional(),
  },
  async ({ rootPkgPath, focusNodePath, network, rpcUrl, maxDepth }) => {
    const net = resolveNetworkConfig(network, rpcUrl);
    const report = await scanOnyxRealm(rootPkgPath, {
      network: net.id,
      rpcUrl: net.rpcUrl,
      expandRemoteGraph: true,
      maxDepth: maxDepth ?? 2,
    });
    const targetNode = focusNodePath
      ? normalizePkgPath(focusNodePath)
      : report.pkgPath;
    const strictResult = analyzeNodeImpactStrict(report.graph, targetNode);

    if (!strictResult.ok) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                error: strictResult.error,
                rootPkgPath: report.pkgPath,
                focusNode: strictResult.focusNode,
                availableNodes: strictResult.availableNodes,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              rootPkgPath: report.pkgPath,
              focusNode: targetNode,
              impact: strictResult.impact,
              graphBlastSummary: report.blastSummary,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "build_dependency_graph",
  "Build a multi-hop on-chain import dependency graph for any Gno.land Realm or Package (Onyx or Mainnet) and return both JSON and Mermaid diagram syntax.",
  {
    pkgPath: z.string().describe("Target Gno realm or package path"),
    network: networkSchema,
    rpcUrl: z.string().optional(),
    maxDepth: z.number().int().min(1).max(3).optional(),
  },
  async ({ pkgPath, network, rpcUrl, maxDepth }) => {
    const net = resolveNetworkConfig(network, rpcUrl);
    const report = await scanOnyxRealm(pkgPath, {
      network: net.id,
      rpcUrl: net.rpcUrl,
      expandRemoteGraph: true,
      maxDepth: maxDepth ?? 2,
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              pkgPath: report.pkgPath,
              stats: report.graph.stats,
              blastSummary: report.blastSummary,
              mermaid: toMermaid(report.graph),
              nodes: report.graph.nodes,
              edges: report.graph.edges,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "inspect_onyx_file",
  "Read a specific .gno or gnomod.toml file directly from Onyx Testnet (onyx-1) or Gno Mainnet (gnoland-1) via vm/qfile.",
  {
    pkgPath: z.string().describe("Package path, e.g. gno.land/r/sys/users"),
    fileName: z
      .string()
      .optional()
      .describe(
        "Optional file name (e.g. render.gno). If omitted, lists all files in the package."
      ),
    network: networkSchema,
    rpcUrl: z.string().optional(),
  },
  async ({ pkgPath, fileName, network, rpcUrl }) => {
    const rpc = resolveNetworkConfig(network, rpcUrl).rpcUrl;
    if (!fileName) {
      const fetched = await fetchRealmSource(pkgPath, rpc);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                pkgPath: fetched.pkgPath,
                files: fetched.files.map((f) => ({
                  name: f.name,
                  lineCount: f.lineCount,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }

    const file = await fetchRealmFile(pkgPath, fileName, rpc);
    return {
      content: [
        {
          type: "text",
          text: file.content,
        },
      ],
    };
  }
);

server.tool(
  "prepare_audit_txlink",
  "Scan a realm on Onyx or Gno Mainnet and generate a ready-to-sign GnoConnect txlink & gnokey command to submit the audit + Blast Radius attestation to the on-chain RealmScope Registry.",
  {
    targetPkgPath: z.string().describe("Realm being audited"),
    registryPkgPath: z
      .string()
      .optional()
      .describe("Deployed RealmScope registry path (defaults to active network v2/registry)"),
    network: networkSchema,
    rpcUrl: z.string().optional(),
  },
  async ({ targetPkgPath, registryPkgPath, network, rpcUrl }) => {
    const net = resolveNetworkConfig(network, rpcUrl);
    const effectiveRegistry = registryPkgPath || net.defaultRegistryPkgPath;
    const [status, report] = await Promise.all([
      fetchOnyxStatus(net.rpcUrl).catch(() => null),
      scanOnyxRealm(targetPkgPath, {
        network: net.id,
        rpcUrl: net.rpcUrl,
        expandRemoteGraph: true,
        maxDepth: 2,
      }),
    ]);

    const highCount = report.summary.counts.high + report.summary.counts.critical;
    const medCount = report.summary.counts.medium;
    const depCount = report.blastSummary.totalDependencies;
    const blastScore = report.blastSummary.rootBlastScore;
    const summaryText = `Grade ${report.summary.grade} (${report.summary.score}/100) · Blast ${report.blastSummary.rootBlastTier} (${blastScore}%)`;

    const txlink = buildAuditTxLink({
      registryPkgPath: effectiveRegistry,
      targetPkgPath: report.pkgPath,
      sourceHash: report.summary.sourceHash,
      score: report.summary.score,
      highCount,
      mediumCount: medCount,
      depCount,
      blastScore,
      summary: summaryText,
    });

    const chainId = status?.network ?? net.id;
    const gnokeyCmd = [
      `gnokey maketx call <YOUR_KEY_NAME>`,
      `--pkgpath "${effectiveRegistry}"`,
      `--func "SubmitAudit"`,
      `--args "${report.pkgPath}"`,
      `--args "${report.summary.sourceHash.slice(0, 16)}"`,
      `--args "${report.summary.score}"`,
      `--args "${highCount}"`,
      `--args "${medCount}"`,
      `--args "${depCount}"`,
      `--args "${blastScore}"`,
      `--args "${summaryText}"`,
      `--gas-fee 200000ugnot --gas-wanted 200000000`,
      `--chainid ${chainId} --remote "${net.rpcUrl}" --broadcast`,
    ].join(" \\\n  ");

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              network: chainId,
              latestBlockHeight: status?.latestBlockHeight ?? "unknown",
              targetPkgPath: report.pkgPath,
              registryPkgPath: effectiveRegistry,
              grade: report.summary.grade,
              score: report.summary.score,
              blastTier: report.blastSummary.rootBlastTier,
              blastScore,
              depCount,
              sourceHash: report.summary.sourceHash.slice(0, 16),
              txlink,
              gnowebTxUrl: `${net.gnowebUrl}${txlink}`,
              gnokeyCommand: gnokeyCmd,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("RealmScope MCP server fatal error:", err);
  process.exit(1);
});
