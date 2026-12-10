#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  DEFAULT_ONYX_GNOWEB_URL,
  DEFAULT_ONYX_RPC,
  analyzeNodeImpactStrict,
  buildAuditTxLink,
  fetchOnyxStatus,
  fetchRealmFile,
  fetchRealmSource,
  normalizePkgPath,
  scanOnyxRealm,
  type DependencyGraph,
} from "@realmscope/analyzer";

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
  "Fetch live Gno source code from the Onyx Testnet (onyx-1), run all 10 Gno-native security rules, compute a deterministic audit score, SHA-256 fingerprint, dependency graph, and Blast Radius summary.",
  {
    pkgPath: z
      .string()
      .describe(
        "Gno realm or package path, e.g. gno.land/r/sys/users or r/sys/users"
      ),
    rpcUrl: z
      .string()
      .optional()
      .describe(`Onyx RPC URL (default: ${DEFAULT_ONYX_RPC})`),
    maxDepth: z
      .number()
      .int()
      .min(1)
      .max(3)
      .optional()
      .describe("Dependency graph expansion depth (1-3, default 2)"),
  },
  async ({ pkgPath, rpcUrl, maxDepth }) => {
    const report = await scanOnyxRealm(pkgPath, {
      rpcUrl: rpcUrl || DEFAULT_ONYX_RPC,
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
  "Traverse the multi-hop Onyx dependency graph of a root realm and compute the exact Upstream Dependencies and Downstream Blast Radius (impacted realms/packages, blast score, tier, and single-point-of-failure ranking) for any selected node.",
  {
    rootPkgPath: z
      .string()
      .describe("Root Gno realm path to expand from on Onyx Testnet"),
    focusNodePath: z
      .string()
      .optional()
      .describe(
        "Optional dependency node inside the graph to inspect Blast Radius for (defaults to rootPkgPath)"
      ),
    rpcUrl: z.string().optional(),
    maxDepth: z.number().int().min(1).max(3).optional(),
  },
  async ({ rootPkgPath, focusNodePath, rpcUrl, maxDepth }) => {
    const report = await scanOnyxRealm(rootPkgPath, {
      rpcUrl: rpcUrl || DEFAULT_ONYX_RPC,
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
  "Build a multi-hop on-chain import dependency graph for any Gno.land Onyx Realm or Package and return both JSON and Mermaid diagram syntax.",
  {
    pkgPath: z.string().describe("Target Gno realm or package path"),
    rpcUrl: z.string().optional(),
    maxDepth: z.number().int().min(1).max(3).optional(),
  },
  async ({ pkgPath, rpcUrl, maxDepth }) => {
    const report = await scanOnyxRealm(pkgPath, {
      rpcUrl: rpcUrl || DEFAULT_ONYX_RPC,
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
  "Read a specific .gno or gnomod.toml file directly from the Gno.land Onyx Testnet via vm/qfile.",
  {
    pkgPath: z.string().describe("Package path, e.g. gno.land/r/sys/users"),
    fileName: z
      .string()
      .optional()
      .describe(
        "Optional file name (e.g. render.gno). If omitted, lists all files in the package."
      ),
    rpcUrl: z.string().optional(),
  },
  async ({ pkgPath, fileName, rpcUrl }) => {
    const rpc = rpcUrl || DEFAULT_ONYX_RPC;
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
  "Scan a realm on Onyx and generate a ready-to-sign GnoConnect txlink & gnokey command to submit the audit + Blast Radius attestation to the on-chain RealmScope Registry.",
  {
    targetPkgPath: z.string().describe("Realm being audited"),
    registryPkgPath: z
      .string()
      .default("gno.land/r/realmscope/registry")
      .describe("Deployed RealmScope registry path on Onyx"),
    rpcUrl: z.string().optional(),
  },
  async ({ targetPkgPath, registryPkgPath, rpcUrl }) => {
    const rpc = rpcUrl || DEFAULT_ONYX_RPC;
    const [status, report] = await Promise.all([
      fetchOnyxStatus(rpc).catch(() => null),
      scanOnyxRealm(targetPkgPath, { rpcUrl: rpc, expandRemoteGraph: true, maxDepth: 2 }),
    ]);

    const highCount = report.summary.counts.high + report.summary.counts.critical;
    const medCount = report.summary.counts.medium;
    const depCount = report.blastSummary.totalDependencies;
    const blastScore = report.blastSummary.rootBlastScore;
    const summaryText = `Grade ${report.summary.grade} (${report.summary.score}/100) · Blast ${report.blastSummary.rootBlastTier} (${blastScore}%)`;

    const txlink = buildAuditTxLink({
      registryPkgPath,
      targetPkgPath: report.pkgPath,
      sourceHash: report.summary.sourceHash,
      score: report.summary.score,
      highCount,
      mediumCount: medCount,
      depCount,
      blastScore,
      summary: summaryText,
    });

    const gnokeyCmd = [
      `gnokey maketx call <YOUR_KEY_NAME>`,
      `--pkgpath "${registryPkgPath}"`,
      `--func "SubmitAudit"`,
      `--args "${report.pkgPath}"`,
      `--args "${report.summary.sourceHash.slice(0, 16)}"`,
      `--args "${report.summary.score}"`,
      `--args "${highCount}"`,
      `--args "${medCount}"`,
      `--args "${depCount}"`,
      `--args "${blastScore}"`,
      `--args "${summaryText}"`,
      `--gas-fee 1000000ugnot --gas-wanted 2000000`,
      `--chainid onyx-1 --remote "${rpc}" --broadcast`,
    ].join(" \\\n  ");

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              network: status?.network ?? "onyx-1",
              latestBlockHeight: status?.latestBlockHeight ?? "unknown",
              targetPkgPath: report.pkgPath,
              grade: report.summary.grade,
              score: report.summary.score,
              blastTier: report.blastSummary.rootBlastTier,
              blastScore,
              depCount,
              sourceHash: report.summary.sourceHash.slice(0, 16),
              txlink,
              gnowebTxUrl: `${DEFAULT_ONYX_GNOWEB_URL}${txlink}`,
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
