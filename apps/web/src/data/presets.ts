import {
  DEFAULT_ONYX_RPC,
  type GnoNetworkId,
  analyzeRealmFiles,
  classifyImport,
  computeGraphBlastSummary,
  shortLabel,
  type AuditReport,
  type DependencyGraph,
  type GraphEdge,
  type GraphNode,
  type RealmFile,
} from "@realmscope/analyzer";
import onyxUsersSnapshot from "./onyx-users-snapshot.json";

// Direct single-source-of-truth raw imports from realms/realmscope/ & realms/demo_consumer/
import realmGnomod from "../../../../realms/realmscope/gnomod.toml?raw";
import realmTypes from "../../../../realms/realmscope/types.gno?raw";
import realmRegistry from "../../../../realms/realmscope/registry.gno?raw";
import realmBadge from "../../../../realms/realmscope/badge.gno?raw";
import realmRender from "../../../../realms/realmscope/render.gno?raw";
import realmTests from "../../../../realms/realmscope/realmscope_test.gno?raw";

import consumerGnomod from "../../../../realms/demo_consumer/gnomod.toml?raw";
import consumerCode from "../../../../realms/demo_consumer/consumer.gno?raw";
import consumerTests from "../../../../realms/demo_consumer/consumer_test.gno?raw";

function makeFile(pkgPath: string, name: string, content: string): RealmFile {
  return {
    name,
    path: `${pkgPath}/${name}`,
    content,
    lineCount: content.split(/\r?\n/).length,
  };
}

export interface LivePreset {
  label: string;
  pkgPath: string;
  tag: string;
}

export const EARLY_REALM_PKG = "gno.land/r/sys/users";
const ONYX_NAMESPACE = "nym-realmscope001";
export const ONYX_REGISTRY_PKG = `gno.land/r/${ONYX_NAMESPACE}/realmscope/v2/registry`;
export const ONYX_CONSUMER_PKG = `gno.land/r/${ONYX_NAMESPACE}/realmscope/v2/demo_consumer`;

export const LIVE_ONYX_PRESETS: LivePreset[] = [
  {
    label: "System Users",
    pkgPath: "gno.land/r/sys/users",
    tag: "System Realm",
  },
  {
    label: "Demo Consumer v2",
    pkgPath: ONYX_CONSUMER_PKG,
    tag: "Live Cross-Realm",
  },
  {
    label: "RealmScope Registry v2",
    pkgPath: ONYX_REGISTRY_PKG,
    tag: "Live Registry",
  },
  {
    label: "GovDAO",
    pkgPath: "gno.land/r/gov/dao",
    tag: "Governance",
  },
  {
    label: "System Names",
    pkgPath: "gno.land/r/sys/names",
    tag: "Registry",
  },
];

export const LIVE_MAINNET_PRESETS: LivePreset[] = [
  {
    label: "System Users",
    pkgPath: "gno.land/r/sys/users",
    tag: "Mainnet System",
  },
  {
    label: "GovDAO",
    pkgPath: "gno.land/r/gov/dao",
    tag: "Mainnet DAO",
  },
  {
    label: "System Names",
    pkgPath: "gno.land/r/sys/names",
    tag: "Mainnet Names",
  },
  {
    label: "Boards2 v0",
    pkgPath: "gno.land/r/gnoland/boards2/v0",
    tag: "Mainnet Social",
  },
];

export const BUILTIN_SAMPLES: Record<
  "realmscope" | "demo_consumer" | "vulnerable",
  { pkgPath: string; label: string; files: RealmFile[]; renderOutput: string }
> = {
  realmscope: {
    pkgPath: ONYX_REGISTRY_PKG,
    label: "RealmScope Registry (Real Contract · Grade A)",
    renderOutput: `# 🛡️ RealmScope — On-Chain Security & Blast-Radius Registry

Verifiable static analysis attestations, dependency blast-radius scores, composable security shields (\`RenderBadgeCard\` + \`RenderBadgeSVG\`), and peer consensus for Gno.land Onyx Realms.

**Total Audits:** \`5\` | **Unique Realms:** \`5\` | **Avg Score:** \`91/100\` | **Avg Blast:** \`48%\` | **Endorsements:** \`7\` | **Disputes:** \`0\`

[+ Submit New Audit via Adena](/r/nym-realmscope001/realmscope/v2/registry$help&func=SubmitAudit)

---

## Recent Verifiable Audits

| ID | Target Realm | Grade | Score | Blast Radius | Deps | Hash | Reviews |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| #5 | \`gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer\` | 🟢 **A** | \`100/100\` | \`HIGH (55%)\` | \`10\` | \`49091db4172029c7\` | 👍 0 · 🚩 0 |
| #4 | \`gno.land/r/nym-realmscope001/realmscope/v2/registry\` | 🟢 **A** | \`100/100\` | \`MEDIUM (33%)\` | \`9\` | \`69bbb48331c65435\` | 👍 0 · 🚩 0 |
| #1 | \`gno.land/r/sys/users\` | 🟡 **C** | \`78/100\` | \`CRITICAL (91%)\` | \`15\` | \`7295cf4e4e594a8d\` | 👍 0 · 🚩 0 |`,
    files: [
      makeFile(ONYX_REGISTRY_PKG, "gnomod.toml", realmGnomod),
      makeFile(ONYX_REGISTRY_PKG, "types.gno", realmTypes),
      makeFile(ONYX_REGISTRY_PKG, "registry.gno", realmRegistry),
      makeFile(ONYX_REGISTRY_PKG, "badge.gno", realmBadge),
      makeFile(ONYX_REGISTRY_PKG, "render.gno", realmRender),
      makeFile(ONYX_REGISTRY_PKG, "realmscope_test.gno", realmTests),
    ],
  },
  demo_consumer: {
    pkgPath: ONYX_CONSUMER_PKG,
    label: "Demo Consumer (Cross-Realm Circuit Breaker · Grade A)",
    renderOutput: `# 🔗 RealmScope Live Cross-Realm Consumer Demo

This realm imports \`gno.land/r/nym-realmscope001/realmscope/v2/registry\` directly on Onyx-1 to enforce **programmable on-chain security circuit breakers** and embed live security shields.

## Live Embedded Security Shields (Cross-Realm)

> 🟢 **RealmScope Verified** · **GRADE A (\`100/100\`)** · Blast: **\`MEDIUM\` (\`46%\`)** · Deps: \`7\`
> 🟢 **RealmScope Verified** · **GRADE A (\`100/100\`)** · Blast: **\`MEDIUM\` (\`30%\`)** · Deps: \`6\`
> 🟡 **RealmScope Verified** · **GRADE C (\`78/100\`)** · Blast: **\`CRITICAL\` (\`91%\`)** · Deps: \`15\`

## On-Chain Security Circuit Breaker
- **Guard Check (\`r/sys/users\`, minScore=70):** \`APPROVED: gno.land/r/sys/users verified at 78/100 (Grade C · Blast CRITICAL 91%)\`
- **Guard Check (\`r/sys/users\`, minScore=90):** \`BLOCKED: gno.land/r/sys/users scored 78/100 (Grade C), below required threshold 90/100\``,
    files: [
      makeFile(ONYX_CONSUMER_PKG, "gnomod.toml", consumerGnomod),
      makeFile(ONYX_CONSUMER_PKG, "consumer.gno", consumerCode),
      makeFile(ONYX_CONSUMER_PKG, "consumer_test.gno", consumerTests),
    ],
  },
  vulnerable: {
    pkgPath: "gno.land/r/demo/vulnerable_vault",
    label: "Vulnerable Vault (Demo · Grade F)",
    renderOutput: "",
    files: [
      makeFile(
        "gno.land/r/demo/vulnerable_vault",
        "vault.gno",
        `package vault

import (
\t"std"
\t"chain/banker"
\t"chain/runtime"
\t"gno.land/p/nt/avl/v0"
\t"gno.land/r/sys/users"
)

var (
\tadmin    = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
\tbalances = avl.NewTree()
)

func EmergencyDrain(cur realm, to address) {
\tif runtime.OriginCaller().String() == admin {
\t\tb := banker.NewBanker(banker.BankerTypeRealmSend)
\t\tb.SendCoins(cur.Address(), to, b.GetCoins(cur.Address()))
\t}
}

func DirectPayout(cur realm, to address) {
\t// Unchecked banker SendCoins without precondition or caller guard
\tb := banker.NewBanker(banker.BankerTypeRealmSend)
\tb.SendCoins(cur.Address(), to, b.GetCoins(cur.Address()))
}

func SweepAll(cur realm) int64 {
\tvar total int64
\tbalances.Iterate("", "", func(k string, v any) bool {
\t\ttotal += v.(int64)
\t\treturn false
\t})
\t_ = users.ResolveName("admin")
\treturn total
}`
      ),
    ],
  },
};

/**
 * Builds a local Onyx preview only for a package with committed source or snapshot.
 * A fallback isn't evidence about the current on-chain package or approval status.
 */
export async function buildCommittedOnyxFallback(
  pkgPath: string,
  networkId: GnoNetworkId
): Promise<AuditReport | null> {
  if (networkId !== "onyx-1") return null;
  if (pkgPath === EARLY_REALM_PKG) return buildInitialOnyxSnapshot();
  const rpcUrl = DEFAULT_ONYX_RPC;

  if (pkgPath === ONYX_REGISTRY_PKG) {
    const sample = BUILTIN_SAMPLES.realmscope;
    return analyzeRealmFiles(pkgPath, sample.files, {
      rpcUrl,
      renderOutput: sample.renderOutput,
      expandRemoteGraph: false,
    });
  }

  if (pkgPath === ONYX_CONSUMER_PKG) {
    const consumerSample = BUILTIN_SAMPLES.demo_consumer;
    const registrySample = BUILTIN_SAMPLES.realmscope;
    const [consumerReport, registryReport] = await Promise.all([
      analyzeRealmFiles(consumerSample.pkgPath, consumerSample.files, {
        rpcUrl,
        renderOutput: consumerSample.renderOutput,
        expandRemoteGraph: false,
      }),
      analyzeRealmFiles(registrySample.pkgPath, registrySample.files, {
        rpcUrl,
        renderOutput: registrySample.renderOutput,
        expandRemoteGraph: false,
      }),
    ]);

    // Stitch 2nd-hop edges from registry into demo_consumer's dependency star-map
    const nodesMap = new Map<string, GraphNode>();
    for (const n of consumerReport.graph.nodes) {
      nodesMap.set(n.id, { ...n });
    }
    const edgeSet = new Set<string>(
      consumerReport.graph.edges.map((e) => `${e.source}->${e.target}`)
    );
    const edges: GraphEdge[] = [...consumerReport.graph.edges];

    const regNode = nodesMap.get(ONYX_REGISTRY_PKG);
    if (regNode) regNode.fileCount = registrySample.files.length;

    for (const e of registryReport.graph.edges) {
      if (e.source !== ONYX_REGISTRY_PKG) continue;
      const targetId = e.target;
      const existing = nodesMap.get(targetId);
      if (existing) {
        existing.importedByCount += 1;
      } else {
        const kind = classifyImport(targetId, false);
        nodesMap.set(targetId, {
          id: targetId,
          label: shortLabel(targetId),
          kind,
          depth: 2,
          fileCount: 0,
          importedByCount: 1,
        });
      }
      const key = `${ONYX_REGISTRY_PKG}->${targetId}`;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push({ source: ONYX_REGISTRY_PKG, target: targetId, kind: e.kind });
      }
    }

    const nodes = Array.from(nodesMap.values());
    let realmDeps = 0;
    let packageDeps = 0;
    let stdlibDeps = 0;
    for (const n of nodes) {
      if (n.id === ONYX_CONSUMER_PKG) continue;
      if (n.kind === "realm" || n.kind === "system") realmDeps++;
      else if (n.kind === "package") packageDeps++;
      else stdlibDeps++;
    }

    const stitchedGraph: DependencyGraph = {
      rootId: ONYX_CONSUMER_PKG,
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

    return {
      ...consumerReport,
      graph: stitchedGraph,
      blastSummary: computeGraphBlastSummary(stitchedGraph),
    };
  }

  return null;
}

export function buildInitialOnyxSnapshot(): AuditReport {
  return onyxUsersSnapshot as AuditReport;
}
