import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_ONYX_GNOWEB_URL,
  RULE_CATALOG,
  analyzeNodeImpact,
  analyzeNodeImpactStrict,
  analyzeRealmFiles,
  buildAuditTxLink,
  computeGraphBlastSummary,
  extractImportsFromGno,
  normalizePkgPath,
} from "../dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("DEFAULT_ONYX_GNOWEB_URL points to verified live Onyx gnoweb host", () => {
  assert.equal(DEFAULT_ONYX_GNOWEB_URL, "https://onyx.testnets.gno.land");
});

test("normalizePkgPath normalizes short and full paths", () => {
  assert.equal(normalizePkgPath("/r/sys/users/"), "gno.land/r/sys/users");
  assert.equal(normalizePkgPath("r/demo/counter"), "gno.land/r/demo/counter");
  assert.equal(
    normalizePkgPath("https://onyx.testnets.gno.land/r/sys/users"),
    "gno.land/r/sys/users"
  );
});

test("extractImportsFromGno ignores comments and Render() backtick/string examples", () => {
  const src = `package demo

// import "std"
/*
  import "gno.land/r/evil/block_commented"
  import (
    "gno.land/p/evil/comment_block"
  )
*/
import "chain/runtime"
import (
  // "std"
  /* "gno.land/r/evil/inline_comment" */
  "chain"
  ufmt "gno.land/p/nt/ufmt/v0"
  "gno.land/r/sys/users"
)

func Render(path string) string {
  example := \`
import "gno.land/r/foo/bar"
import (
  "gno.land/p/fake/pkg"
)
\`
  return example + "import \"gno.land/r/quoted/fake\"" + ufmt.Sprintf("%s", path)
}
`;
  const imports = extractImportsFromGno(src);
  assert.deepEqual(imports, [
    "chain",
    "chain/runtime",
    "gno.land/p/nt/ufmt/v0",
    "gno.land/r/sys/users",
  ]);
});

test("analyzeRealmFiles flags insecure patterns with RULE_CATALOG-consistent severities", async () => {
  const report = await analyzeRealmFiles("gno.land/r/demo/risky", [
    {
      name: "risky.gno",
      path: "gno.land/r/demo/risky/risky.gno",
      lineCount: 25,
      content: `package risky
import (
  "std"
  "gno.land/p/nt/avl/v0"
)
var admin = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"
var tree = avl.NewTree()
func Withdraw(cur realm, amount int64) {
  if runtime.OriginCaller() == admin {
    banker.SendCoins(from, to, coins)
  }
  tree.Iterate("", "", func(k string, v any) bool {
    _ = v.(string)
    return false
  })
}`,
    },
  ]);

  const catalogById = new Map(RULE_CATALOG.map((r) => [r.id, r]));
  for (const f of report.findings) {
    const def = catalogById.get(f.ruleId);
    assert.ok(def, `Rule ${f.ruleId} must exist in RULE_CATALOG`);
    assert.equal(
      f.severity,
      def.severity,
      `Severity mismatch for ${f.ruleId}: finding=${f.severity} catalog=${def.severity}`
    );
    assert.equal(f.category, def.category);
  }

  const rs005 = report.findings.find((f) => f.ruleId === "RS-005");
  assert.ok(rs005, "should detect unguarded type assertion RS-005");
  assert.equal(rs005.severity, "low", "RS-005 severity must be unified to low");

  const rs010 = report.findings.find((f) => f.ruleId === "RS-010");
  assert.ok(rs010, "should detect missing tests RS-010");
  assert.equal(rs010.severity, "info", "RS-010 severity must be info");

  const ruleIds = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(ruleIds.has("RS-001"), "should detect OriginCaller auth");
  assert.ok(ruleIds.has("RS-003"), "should detect deprecated std import");
  assert.ok(ruleIds.has("RS-004"), "should detect unbounded Iterate");
  assert.ok(ruleIds.has("RS-007"), "should detect hardcoded g1 address");
  assert.ok(ruleIds.has("RS-008"), "should detect missing gnomod.toml");
  assert.ok(ruleIds.has("RS-009"), "should detect missing Render()");
  assert.ok(ruleIds.has("RS-010"), "should detect missing tests");
  assert.ok(report.summary.score < 50, "risky realm should score below 50");
  assert.equal(report.summary.grade, "F");
});

test("analyzeNodeImpact & analyzeNodeImpactStrict compute Blast Radius and reject ghost nodes", () => {
  const graph = {
    rootId: "gno.land/r/demo/dex",
    nodes: [
      { id: "gno.land/r/demo/dex", label: "r/demo/dex", kind: "target", depth: 0, fileCount: 3, importedByCount: 0 },
      { id: "gno.land/r/demo/router", label: "r/demo/router", kind: "realm", depth: 1, fileCount: 2, importedByCount: 1 },
      { id: "gno.land/r/sys/users", label: "r/sys/users", kind: "system", depth: 1, fileCount: 5, importedByCount: 2 },
      { id: "gno.land/p/nt/avl/v0", label: "p/nt/avl/v0", kind: "package", depth: 2, fileCount: 4, importedByCount: 2 },
    ],
    edges: [
      { source: "gno.land/r/demo/dex", target: "gno.land/r/demo/router", kind: "realm-call" },
      { source: "gno.land/r/demo/dex", target: "gno.land/r/sys/users", kind: "realm-call" },
      { source: "gno.land/r/demo/router", target: "gno.land/r/sys/users", kind: "realm-call" },
      { source: "gno.land/r/demo/router", target: "gno.land/p/nt/avl/v0", kind: "package-import" },
      { source: "gno.land/r/sys/users", target: "gno.land/p/nt/avl/v0", kind: "package-import" },
    ],
    stats: { totalNodes: 4, totalEdges: 5, realmDeps: 2, packageDeps: 1, stdlibDeps: 0 },
  };

  // Valid node: shared leaf package avl/v0 impacts router, users, AND transitively dex!
  const strictOk = analyzeNodeImpactStrict(graph, "gno.land/p/nt/avl/v0");
  assert.equal(strictOk.ok, true);
  assert.equal(strictOk.impact.blastRadiusCount, 3);
  assert.equal(strictOk.impact.blastRadiusPercent, 100);
  assert.ok(strictOk.impact.transitiveDownstream.includes("gno.land/r/demo/dex"));
  assert.ok(strictOk.impact.blastScore >= 75);
  assert.equal(strictOk.impact.blastTier, "CRITICAL");

  // Ghost node MUST return ok: false with availableNodes instead of fake score 0!
  const strictGhost = analyzeNodeImpactStrict(graph, "gno.land/r/ghost/missing");
  assert.equal(strictGhost.ok, false);
  assert.match(strictGhost.error, /not found/i);
  assert.equal(strictGhost.focusNode, "gno.land/r/ghost/missing");
  assert.deepEqual(strictGhost.availableNodes, [
    "gno.land/p/nt/avl/v0",
    "gno.land/r/demo/dex",
    "gno.land/r/demo/router",
    "gno.land/r/sys/users",
  ]);

  const rootImpact = analyzeNodeImpact(graph, "gno.land/r/demo/dex");
  assert.equal(rootImpact.transitiveUpstream.length, 3);
  assert.equal(rootImpact.blastRadiusCount, 0);

  const summary = computeGraphBlastSummary(graph);
  assert.equal(summary.hottestSharedDeps[0].nodeId, "gno.land/p/nt/avl/v0");
});

test("dogfood-scan of realms/realmscope achieves 100/100 Grade A with 0 findings and clean imports", async () => {
  const realmDir = path.resolve(__dirname, "../../../realms/realmscope");
  const fileNames = fs.readdirSync(realmDir);
  const files = fileNames.map((name) => {
    const content = fs.readFileSync(path.join(realmDir, name), "utf8");
    return {
      name,
      path: `gno.land/r/realmscope/registry/${name}`,
      content,
      lineCount: content.split(/\r?\n/).length,
    };
  });

  const report = await analyzeRealmFiles("gno.land/r/nym-realmscope001/realmscope/v2/registry", files);
  assert.equal(
    report.findings.length,
    0,
    `Expected 0 findings on RealmScope itself, got: ${JSON.stringify(report.findings, null, 2)}`
  );
  assert.equal(report.summary.score, 100);
  assert.equal(report.summary.grade, "A");
  // Verify badge.gno's RenderBadgeEmbedSnippet string does NOT cause a false self-import edge!
  assert.equal(
    report.graph.edges.some((e) => e.target === "gno.land/r/nym-realmscope001/realmscope/v2/registry"),
    false,
    "RenderBadgeEmbedSnippet string must not pollute dependency graph with self-import"
  );
  assert.ok(report.exportedFunctions.some((f) => f.startsWith("SubmitAudit(")));
  assert.ok(report.exportedFunctions.some((f) => f.startsWith("RenderBadgeSVG(")));
  assert.ok(report.exportedFunctions.some((f) => f.startsWith("RenderBadgeCard(")));
  assert.ok(report.exportedFunctions.some((f) => f.startsWith("Render(")));
});

test("dogfood-scan of realms/demo_consumer achieves 100/100 Grade A with cross-realm dependency on registry", async () => {
  const consumerDir = path.resolve(__dirname, "../../../realms/demo_consumer");
  const fileNames = fs.readdirSync(consumerDir);
  const files = fileNames.map((name) => {
    const content = fs.readFileSync(path.join(consumerDir, name), "utf8");
    return {
      name,
      path: `gno.land/r/nym-realmscope001/realmscope/demo_consumer/${name}`,
      content,
      lineCount: content.split(/\r?\n/).length,
    };
  });

  const report = await analyzeRealmFiles("gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer", files);
  assert.equal(
    report.findings.length,
    0,
    `Expected 0 findings on demo_consumer, got: ${JSON.stringify(report.findings, null, 2)}`
  );
  assert.equal(report.summary.score, 100);
  assert.equal(report.summary.grade, "A");
  assert.ok(
    report.graph.edges.some(
      (e) =>
        e.source === "gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer" &&
        e.target === "gno.land/r/nym-realmscope001/realmscope/v2/registry"
    ),
    "demo_consumer must have a real cross-realm dependency edge to registry"
  );
});

test("buildAuditTxLink generates valid GnoConnect txlink with blastScore", () => {
  const link = buildAuditTxLink({
    registryPkgPath: "gno.land/r/realmscope/registry",
    targetPkgPath: "gno.land/r/sys/users",
    sourceHash: "abcdef0123456789ffff",
    score: 94,
    highCount: 0,
    mediumCount: 1,
    depCount: 6,
    blastScore: 42,
    summary: "Clean Onyx realm",
  });
  assert.ok(link.startsWith("/r/realmscope/registry$help&func=SubmitAudit"));
  assert.ok(link.includes("depCount=6"));
  assert.ok(link.includes("blastScore=42"));
});
