# RealmScope

**Cross-realm dependency star-map, bidirectional Blast Radius engine, 10-rule Gno 0.9 static auditor, `gnomcp`-compatible MCP server, and on-chain embeddable SVG badge registry for Gno.land (`onyx-1`).**

| Surface | Endpoint / Path |
| :--- | :--- |
| **Target Networks** | **Onyx Testnet (`onyx-1`)** `https://rpc.onyx.testnets.gno.land` · **Gno Mainnet (`gnoland-1`)** `https://rpc.gno.land` (1-click switcher) |
| **Onyx gnoweb Host** | `https://onyx.testnets.gno.land` · Mainnet: `https://gno.land` |
| **Live Onyx v2 Registry (GPAS `passed`)** | [`gno.land/r/nym-realmscope001/realmscope/v2/registry`](https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/registry) (Block `#1855428` · HTTP 200 · 5 live audits) |
| **Live Cross-Realm Consumer (GPAS `passed`)** | [`gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer`](https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer) (Block `#1855452` · Circuit Breaker executed at `#1855506`) |
| **Live Web Workbench** | [`https://feijiedeai.github.io/realmscope/`](https://feijiedeai.github.io/realmscope/) (Dual-Network Onyx + Mainnet · GitHub Pages & `vercel.json`) |
| **Demo Video (148s HD)** | [`https://feijiedeai.github.io/realmscope/realmscope-demo.mp4`](https://feijiedeai.github.io/realmscope/realmscope-demo.mp4) |
| **Source Repository** | [`https://github.com/feijiedeai/realmscope`](https://github.com/feijiedeai/realmscope) |
| **CI Verification** | [`.github/workflows/gno-test.yml`](https://github.com/feijiedeai/realmscope/actions) (`gno test` on `v2/registry` + `v2/demo_consumer`, `tsc`, analyzer tests & MCP stdio smoke test) |

---

## Why RealmScope Exists

On Gno.land, readable Go source code lives directly on-chain and realms compose by importing `/r/` realms and `/p/` packages. Single-file linters miss the biggest systemic risk in Gno's composable architecture: **shared dependency Blast Radius**. A bug or panic in a single imported `/p/` package or `/r/sys/` realm can silently compromise every downstream realm that depends on it.

RealmScope turns raw Onyx ABCI queries (`vm/qfile`, `vm/qrender`) into:
1. **Interactive Multi-Hop Dependency Star-Map & Blast Radius Tracer** — click any node or Top SPOF pill to illuminate **Downstream Blast Radius** (crimson) vs. **Upstream Dependencies** (cyan) with zero-overlap AABB layout.
2. **Line-by-Line Gno 0.9 Static Security Auditor** — 10 Gno-native rules (`RS-001`–`RS-010`) with lexical import parsing (immune to comments and `Render()` backtick examples) and inline remediation banners.
3. **Composable On-Chain Registry & Embeddable SVG Shield Badges (`realms/realmscope`)** — any third-party Gno realm can `import` RealmScope and call `RenderBadgeSVG(pkgPath)` directly inside its own `Render()` output.
4. **Native MCP Server (`@realmscope/mcp-server`)** — 5 stdio tools (including `compute_blast_radius` with strict ghost-node validation) designed to work alongside `gnomcp` in Claude Desktop, Cursor, and Gemini CLI.

---

## Screenshots (Captured from Live Onyx-1 Production Build)

### 1. Cross-Realm Dependency Star-Map & SPOF Blast Radius (`Live Onyx-1 + Mainnet gnoland-1 Dual-Network`)
![RealmScope Hero Star-Map and Blast Radius Inspector](./docs/screenshots/hero-blast-radius.png)

### 2. Line-by-Line Gno 0.9 Static Security Audit & Inline Fix Guidance
![RealmScope Source Line Audit and RS-001 Highlight](./docs/screenshots/source-line-audit.png)

### 3. On-Chain Audit & Blast-Radius Attestation (Adena Wallet / GnoConnect TxLink / `gnokey`)
![RealmScope On-Chain Attestation Modal](./docs/screenshots/onchain-attest-modal.png)

---

## Architecture

```mermaid
flowchart LR
  subgraph Onyx["Gno.land Onyx Testnet (onyx-1)"]
    RPC["TM2 JSON-RPC (abci_query: vm/qfile, vm/qrender)"]
    REG["On-Chain Registry Realm (realms/realmscope: SubmitAudit, EndorseAudit, RenderBadgeSVG)"]
  end

  subgraph Core["@realmscope/analyzer (TypeScript)"]
    LEX["Lexical Go/Gno Import Scanner"]
    BFS["Bidirectional BFS Blast Radius & SPOF Ranker"]
    RULES["10 Gno 0.9 Security Rules (RS-001..RS-010) & SHA-256"]
  end

  subgraph Clients["Human & AI Agent Surfaces"]
    WEB["apps/web (Zero-Overlap Star-Map, Source Inspector, 1:1 SVG Badge, Adena)"]
    MCP["@realmscope/mcp-server (5 stdio tools incl. compute_blast_radius)"]
  end

  RPC --> LEX
  RPC --> RULES
  LEX --> BFS
  BFS --> WEB
  RULES --> WEB
  BFS --> MCP
  RULES --> MCP
  WEB -- "Adena DoContract / GnoConnect txlink" --> REG
  MCP -- "prepare_audit_txlink / gnokey cmd" --> REG
```

---

## Gno 0.9 Security Rule Catalog (`RS-001` – `RS-010`)

Every finding's severity and category is derived from a single source of truth (`RULE_CATALOG` in `packages/analyzer/src/rules.ts`). Per-rule duplicate penalties are capped at `2×` base weight so noisy patterns cannot unfairly collapse otherwise clean system realms while diverse vulnerabilities still score Grade F.

| Rule ID | Severity | Category | What It Catches |
| :--- | :---: | :--- | :--- |
| `RS-001` | `high` | `access-control` | `runtime.OriginCaller()` used in auth checks instead of `cur.Previous().Address()` (confused-deputy risk) |
| `RS-002` | `medium` | `realm-crossing` | Exported `func Foo(cur realm, ...)` mutating state without `cur.IsCurrent()`, `cur.Previous()`, or `AssertOriginCall()` |
| `RS-003` | `high` | `gno-idioms` | Deprecated monolithic `"std"` import instead of `"chain"`, `"chain/runtime"`, `"chain/banker"` |
| `RS-004` | `medium` | `gas-safety` | Unbounded AVL/B+Tree `Iterate("", "", ...)` without pagination / early-exit return (Gas DoS) |
| `RS-005` | `low` | `gas-safety` | Single-value type assertion `v.(T)` without comma-ok guard (runtime panic risk) |
| `RS-006` | `high` | `money-flow` | Direct `banker.SendCoins(...)` without visible checks-effects precondition guard |
| `RS-007` | `low` | `access-control` | Hardcoded `g1...` Bech32 address embedded in contract logic |
| `RS-008` | `medium` | `gno-idioms` | Missing `gnomod.toml` manifest or legacy `gno.mod` |
| `RS-009` | `info` | `gnoweb-ux` | Realm missing `Render(path string) string` gnoweb entrypoint |
| `RS-010` | `info` | `gno-idioms` | No `*_test.gno` test files present in queried package (informational for on-chain `vm/qfile`) |

### Blast Radius Scoring Model
For any node `v` in the multi-hop dependency graph (`A -> B` means `A` imports `B`):
- **Upstream Dependencies**: BFS over outgoing edges (`v -> ...`) — packages whose compromise propagates into `v`.
- **Downstream Blast Radius**: BFS over incoming edges (`... -> v`) — realms/packages broken if `v` panics or is exploited.
- **Composite `blastScore` (0–100)** weights `%` of subgraph impacted (`×0.55`) plus impacted stateful realm fan-in (`LOW < 25`, `MEDIUM 25–49`, `HIGH 50–74`, `CRITICAL >= 75`).
- `analyzeNodeImpactStrict()` validates node membership and returns `{ ok: false, availableNodes }` (and MCP `isError: true`) on unknown ghost nodes.

---

## On-Chain Composable SVG Badge (`realms/realmscope/badge.gno`)

Any Gno realm on Onyx can display a live, tamper-proof security & blast-radius shield directly inside its own `gnoweb` page:

```go
package demo_consumer

import "gno.land/r/nym-realmscope001/realmscope/v2/registry"

func Render(path string) string {
	return registry.RenderBadgeCard("gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer") + "\n\n# My Realm"
}
```

See our live GPAS-passed cross-realm consumer contract in [`realms/demo_consumer/consumer.gno`](./realms/demo_consumer/consumer.gno), deployed at [`gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer`](https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer), which imports `gno.land/r/nym-realmscope001/realmscope/v2/registry` on-chain to enforce `VerifyDependencyGuard` / `ExecuteGuardedAction` security circuit breakers and render real-time shields (`RenderBadgeCard` for native `gnoweb` with 0 `raw HTML omitted` + `RenderBadgeSVG` for programmatic SVG consumers).

Native `gnoweb` routes served by `realms/realmscope`:
- `/` — Global audit leaderboard, average security & blast-radius stats, Adena `SubmitAudit` txlink
- `:audit/<id>` — Full audit card, embedded SVG shield, copyable Go embed snippet, `EndorseAudit` & `DisputeAudit` txlinks
- `:pkg/<pkgPath>` — Historical audit trail for a specific realm/package
- `:badge/<pkgPath>` — Standalone on-chain SVG shield page

---

## Quick Start (3-Minute Local Reproduction)

### Prerequisites
- **Node.js** `>= 20 LTS` & **pnpm** `>= 9`
- **Gno CLI** (`gno` & `gnokey`) for running local `gno test` and deploying to Onyx

### 1. Install, Build & Run All Tests
```bash
pnpm install
pnpm run build
pnpm test
```

Expected output:
- `@realmscope/analyzer`: **8/8 tests passing** (including lexical import comment/backtick isolation, Blast Radius BFS + ghost-node rejection, `RULE_CATALOG` consistency, and **100/100 Grade A dogfood scans of both `realms/realmscope/` and `realms/demo_consumer/`**).
- `@realmscope/mcp-server`: **1/1 stdio smoke test passing** (spawns `node dist/index.js`, completes MCP handshake, verifies all 5 tools via `tools/list`, validates `compute_blast_radius` on both valid and ghost nodes).

### 2. Run On-Chain Realm Unit Tests (`gno test`)
```bash
gno test -v ./realms/realmscope
```
Covers: `TestComputeGradeAndBlastTier`, `TestSubmitAndQueryAudit`, `TestValidationGuards` (7 panic boundaries), `TestEndorseAndDisputeConsensus` (anti-self-endorse & anti-double-vote), and `TestEmbeddableSVGBadgeAndRender`.

### 3. Run the Interactive Web Workbench
```bash
pnpm dev
# Open http://localhost:5173
```

### 4. Connect `realmscope-mcp` to Claude Desktop / Cursor / Gemini CLI
Add to your MCP config (`claude_desktop_config.json` or `.cursor/mcp.json`):
```json
{
  "mcpServers": {
    "realmscope": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp-server/dist/index.js"]
    }
  }
}
```

Exposed MCP tools:
1. `scan_onyx_realm` — Live Onyx-1 source fetch + 10 Gno rules + SHA-256 fingerprint + Blast Radius summary
2. `compute_blast_radius` — Exact upstream/downstream BFS impact for any node (returns `isError: true` + `availableNodes` on invalid node IDs)
3. `build_dependency_graph` — Multi-hop JSON + Mermaid dependency graph
4. `inspect_onyx_file` — Read any on-chain `.gno` or `gnomod.toml` file via `vm/qfile`
5. `prepare_audit_txlink` — Generates ready-to-sign `https://onyx.testnets.gno.land` GnoConnect `txlink` and `gnokey maketx call` command

### 5. Deploy to Onyx Testnet (`onyx-1`) or Gno Mainnet (`gnoland-1`)
See [docs/FAUCET_AND_DEPLOY.md](./docs/FAUCET_AND_DEPLOY.md) for zero-cost faucet instructions, then deploy either **zero-registration** (using your wallet's own `g1...` address automatically) or under a registered `r/sys/namereg/v0` username:
```bash
# Onyx Testnet (Linux / macOS / WSL)
./scripts/deploy-onyx.sh <YOUR_KEY_NAME> [YOUR_GNO_NAMESPACE]
```
```powershell
# Onyx Testnet (Windows PowerShell)
.\scripts\deploy-onyx.ps1 -KeyName "<YOUR_KEY_NAME>"

# Gno Mainnet gnoland-1 (sequential GPAS-gated v2/registry -> v2/demo_consumer deploy + seeding)
.\scripts\deploy-mainnet.ps1 -KeyName "<YOUR_KEY_NAME>"
```
The scripts rewrite module paths to `gno.land/r/<namespace>/realmscope/v2/{registry,demo_consumer}` in a temporary stage directory (without mutating git-tracked files), wait for GPAS `passed` on `v2/registry` before deploying `v2/demo_consumer`, and broadcast live `SubmitAudit` + `ExecuteGuardedAction` transactions.

---

## Repository Structure

```text
├── realms/realmscope/         # Gno 0.9 Onyx Registry Realm (types, registry, badge, render, tests)
├── realms/demo_consumer/      # Live Cross-Realm Consumer Realm (imports registry for circuit breaker & shields)
├── packages/analyzer/         # Onyx ABCI RPC client, lexical import parser, Blast Radius BFS, 10 rules
├── packages/mcp-server/       # gnomcp-compatible stdio MCP server (5 tools + stdio smoke test)
├── apps/web/                  # React + Vite + Tailwind interactive Star-Map & Audit Workbench
├── scripts/                   # Zero-secret deploy-onyx.sh / deploy-onyx.ps1 with seed audits
├── docs/                      # Screenshots, faucet/deploy guide, DoraHacks story & 150s demo script
├── vercel.json                # One-click frontend hosting config
└── .github/workflows/         # Automated gno test + workspace build/test CI
```

## License

MIT
