# DoraHacks Submission Copy & 150-Second Demo Video Playbook

> **Compliance Check:** Project name `RealmScope` does **not** use the `"Gno"` prefix, ships real Gno 0.9 smart contract code (`realms/realmscope`) with unit tests, deploys to Onyx Testnet (`onyx-1`), and never hardcodes keys or mnemonics.

---

## Part 1: DoraHacks Project Story (Ready to Paste)

### Tagline (One-Liner)
Cross-realm dependency star-map, Blast Radius engine, 10-rule Gno 0.9 static auditor, MCP server, and composable on-chain SVG security badges for Gno.land Onyx.

### Quick Links
- **GitHub Repository:** `https://github.com/feijiedeai/realmscope`
- **Live Web Workbench (Dual-Network Onyx + Mainnet):** `https://feijiedeai.github.io/realmscope/`
- **HD Demo Video (148s):** `https://feijiedeai.github.io/realmscope/realmscope-demo.mp4`
- **GitHub Actions CI (`gno test` + Workspace):** `https://github.com/feijiedeai/realmscope/actions`
- **Onyx-1 v2 Registry Realm (GPAS `passed` · Block `#1855428`):** `https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/registry`
- **Onyx-1 v2 Cross-Realm Consumer (GPAS `passed` · Block `#1855452` · Circuit Breaker `#1855506`):** `https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer`
- **Gno Mainnet (`gnoland-1`) Readiness:** Dual-network switcher live in Workbench & MCP (`https://rpc.gno.land`), plus 1-command `scripts/deploy-mainnet.ps1` reusing deployer `g1ajqkeys2r6xk2xjhycdla2a5chhkjymjlr37ss` once funded.

### Problem
Gno.land's greatest superpower is that human-readable Go source code lives directly on-chain and realms compose natively across `/r/` and `/p/` imports. Yet developers and auditors today inspect realms one file at a time in `gnoweb`. That creates two blind spots:
1. **No visibility into cross-realm Blast Radius:** You cannot immediately see which shared `/p/` packages or `/r/sys/` realms act as Single Points of Failure (SPOFs) across a call graph.
2. **No composable on-chain security signal:** Even after running a local linter, there is no verifiable on-chain attestation or embeddable badge that other realms and users can trust inside `gnoweb`.

### Why Single-Contract Linters Are Not Enough on Gno
Plain-text linters catch local syntax issues, but Gno applications are webs of imported realms and pure packages. If `gno.land/p/nt/bptree/v0` or a shared DAO module has a panic path or privilege bug, every downstream realm importing it inherits that risk. Security tooling for Gno must combine **multi-hop dependency topology**, **Gno 0.9-specific crossing & gas rules**, **AI agent (MCP) accessibility**, and **on-chain verifiability**.

### Key Innovations
1. **Interactive Cross-Realm Dependency Star-Map & Blast Radius Engine (`@realmscope/analyzer` + `apps/web`):**
   - Queries live Onyx Testnet (`onyx-1`) source directly via TM2 ABCI (`vm/qfile`, `vm/qrender`) with zero centralized indexer.
   - Uses a lexical Go/Gno header scanner (`extractGnoImportHeader`) that strips `//` and `/* ... */` comments and halts at the first top-level `func`/`type`/`var`/`const` so `Render()` raw backtick examples never pollute dependency edges.
   - Runs bidirectional BFS (`analyzeNodeImpactStrict`) to surface Top SPOF shared dependencies, illuminating **Downstream Blast Radius** (crimson) and **Upstream Dependencies** (cyan) on a zero-overlap AABB star-map.
2. **10 Gno 0.9-Native Static Security Rules (`RS-001`–`RS-010`):**
   - Purpose-built for Onyx's modern runtime (`cur realm`, `cur.IsCurrent()`, `cur.Previous().Address()`, `chain/runtime`, `chain/banker`, bounded AVL/B+Tree iteration, comma-ok type assertions, `gnomod.toml`), paired with line-by-line source jump & inline remediation banners.
3. **Composable On-Chain Audit Registry & Embeddable SVG Shield Badges (`realms/realmscope`):**
   - Stores immutable SHA-256 source fingerprints, scores, grades, dependency counts, Blast Radius tiers, and peer consensus (`EndorseAudit` / `DisputeAudit` with anti-self-endorse and anti-double-vote guards).
   - Exposes `RenderBadgeSVG(targetPkg string) string` so **any third-party Gno realm** can `import` RealmScope and embed a live, tamper-proof SVG security & blast-radius badge inside its own `Render()` output—plus native `gnoweb` views with Adena/GnoConnect `txlink` actions.
4. **`gnomcp`-Compatible MCP Server (`@realmscope/mcp-server`):**
   - Exposes 5 stdio tools (`scan_onyx_realm`, `compute_blast_radius`, `build_dependency_graph`, `inspect_onyx_file`, `prepare_audit_txlink`) with strict ghost-node validation (`isError: true` + valid `availableNodes`) so AI coding agents can audit Onyx realms directly inside Claude Desktop, Cursor, or Gemini CLI.

### On-Chain Component
- **Realm Source:** `realms/realmscope/` (`v2/registry`) & `realms/demo_consumer/` (`v2/demo_consumer`, live cross-realm circuit-breaker consumer importing `v2/registry`)
- **Dogfood Score:** `100/100` Grade `A` on BOTH `v2/registry` and `v2/demo_consumer` (0 findings across all 10 rules)
- **Live Onyx-1 GPAS-Passed Deployment (`nym-realmscope001` · Deployer `g1ajqkeys2r6xk2xjhycdla2a5chhkjymjlr37ss`):**
  - Registry Realm: `https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/registry` (Block `#1855428`, Tx `738D97DC0673125E16E0988D36538F26D779D2CCB12CCC7ADD93B301EC294097`, GPAS `passed` · 5 live seeded audits at Blocks `#1855478`–`#1855505` · HTTP 200 · 0 `raw HTML omitted`)
  - Cross-Realm Consumer: `https://onyx.testnets.gno.land/r/nym-realmscope001/realmscope/v2/demo_consumer` (Block `#1855452`, Tx `813B70B3C943BA4B299423E48070F40A6E7C6E47735431BE9A0371529989B0DB`, GPAS `passed` · `ExecuteGuardedAction("gno.land/r/sys/users", 70)` at Block `#1855506` · HTTP 200 · 0 `raw HTML omitted`)

### Verification Steps (For Judges)
1. **Run Gno unit tests:** `gno test -v ./realms/realmscope` & `./realms/demo_consumer` (automated in `https://github.com/feijiedeai/realmscope/actions`).
2. **Build & test TypeScript packages + MCP stdio smoke test:** `pnpm install && pnpm run build && pnpm test` (9/9 tests pass in < 1s: 8 analyzer + 1 MCP stdio smoke test).
3. **Inspect Live Onyx Web Workbench:** Open `https://feijiedeai.github.io/realmscope/` (or `pnpm dev`), observe live Onyx-1 block sync on `gno.land/r/sys/users`, click SPOF `p/nt/bptree/v0` to inspect Blast Radius, switch to `Vulnerable Vault` to test `RS-001` line jump, inspect `demo_consumer` cross-realm star-map (`100/100 Grade A`), and open `Publish Audit On-Chain` to verify Adena/GnoConnect `txlink` targeting `https://onyx.testnets.gno.land`.

### Post-Hackathon Roadmap (Builder Retention Alignment)
- Expand Gno AST analyzer from 10 to 25+ rules (GRC20/GRC721 invariant checks, cross-realm reentrancy graphs, gas estimation profiles).
- Add automated GitHub PR Action that comments Blast Radius diffs and blocks merges on Grade D/F regressions.
- Index global Onyx & Mainnet reverse-dependency graphs so `compute_blast_radius` reports ecosystem-wide dependents across every deployed realm.

---

## Part 2: 2.5-Minute (150-Second) English Demo Script & OBS Shot Table

> **Recording Specs for OBS + Free English TTS (e.g., Edge TTS `en-US-AndrewNeural` or `en-US-GuyNeural`, 1.05x speed):**
> - Canvas / Output: `1920x1080` or `1440x900` @ 30fps (browser zoom `100%`, hide bookmarks bar).
> - Total Script Length: **~355 words (~145 seconds at 148 WPM)** — crisp, confident, zero filler, 5s breathing room under the 2.5-minute mark.

### OBS Shot-by-Shot Storyboard Table

| Timestamp | Duration | Visual / OBS Screen Action | Audio / Voiceover Cue |
| :--- | :---: | :--- | :--- |
| **0:00 – 0:20** | 20s | **Browser (`1440x900`)**: Open RealmScope home already loaded on live Onyx `gno.land/r/sys/users` (`Live Onyx RPC #...` green pill visible). Hover cursor briefly over the star-map & SPOF pills. | Hook: Gno's on-chain composability blind spot & why single-file linters aren't enough. |
| **0:20 – 1:05** | 45s | **Browser (Star-Map)**: 1) Click SPOF pill `p/nt/bptree/v0` → crimson downstream edges light up (`r/sys/users`, `r/gov/dao`, `p/nt/rotree/v0`), Blast Radius Inspector updates to `56/100 HIGH RISK`. 2) Toggle `Show Gno stdlib (8)` ON → show all 16 nodes expand cleanly with zero overlap. 3) Click `Focus Root` to return to `r/sys/users`. | Explain live Onyx ABCI `vm/qfile` fetch, lexical import scanner, and bidirectional BFS Blast Radius. |
| **1:05 – 1:40** | 35s | **Browser (Audit & Dogfood)**: 1) Click `Vulnerable Vault (Grade F)` → score drops to `32/100 Grade F`. 2) Click `RS-001` finding → `vault.gno` auto-scrolls & highlights line 17 (`OriginCaller` auth bug) with inline fix banner. 3) Click `RealmScope (Real Contract · Grade A)` → `100/100 Grade A`, 0 findings. 4) Click `Copy RenderBadgeSVG()` on the 1:1 On-Chain SVG Badge card. | Show 10 Gno 0.9-native rules, line-level remediation, dogfooding our own contract, and composable SVG badges. |
| **1:40 – 2:15** | 35s | **Browser (Live Cross-Realm + gnoweb + MCP)**: 1) Click `Publish Audit On-Chain` → show Onyx Registry path (`gno.land/r/nym-realmscope001/realmscope/registry`), Adena button, `Open Onyx gnoweb TxLink`. 2) Open live Onyx `gnoweb` pages (`.../realmscope/registry` + `.../realmscope/demo_consumer`) showing seeded audits, embedded shield cards, and cross-realm circuit breaker. 3) Show `MCP / gnomcp Agent` tab highlighting `compute_blast_radius`. | Walk through on-chain attestation, live `gnoweb` cross-realm consumer & shields, and `gnomcp`-compatible MCP server. |
| **2:15 – 2:30** | 15s | **Terminal (VS Code / PowerShell)**: Run `pnpm test` (shows 7/7 analyzer + 1/1 MCP stdio smoke test passing in <1s) and show green GitHub Actions `gno test` badge / output. End on RealmScope hero screen. | Close with deterministic test coverage, open-source MIT readiness, and Onyx ecosystem value. |

---

### Full English Voiceover Script (Exact 150s Read)

**[0:00 – 0:20 | The Problem & Hook]**
> On Gno.land, readable Go source code lives directly on-chain, and realms compose by importing one another. That makes single-file linters blind to Gno's biggest systemic risk: cross-realm Blast Radius. Meet **RealmScope**—an interactive dependency star-map, Gno 0.9 security auditor, MCP server, and on-chain SVG badge registry built live for the Onyx testnet.

**[0:20 – 1:05 | Live Onyx Star-Map & Blast Radius Tracing]**
> The moment RealmScope opens, it queries the live Onyx testnet directly over Tendermint ABCI—no centralized backend required. Here we're inspecting `gno.land/r/sys/users` at live block height. Our lexical Go import parser strips comments and `Render()` code examples before expanding a two-hop dependency graph.
>
> Across the top, RealmScope automatically ranks Single Points of Failure. Watch what happens when I click `p/nt/bptree/v0`: the star-map dims unrelated packages and lights up its **Downstream Blast Radius** in crimson—showing `56/100` High Risk across three dependent modules, including `r/sys/users` and `r/gov/dao`. Toggling `Show Gno stdlib` expands all sixteen nodes with zero overlap using our collision-free layout.

**[1:05 – 1:40 | 10 Gno 0.9 Rules, Source Highlight & Composable SVG Badges]**
> Next, let's switch to our `Vulnerable Vault` sample. RealmScope scores it `32/100`, Grade F, across ten Gno 0.9-native security rules—catching legacy `std` imports, unchecked `SendCoins`, unbounded tree loops, and crossing auth bugs. Clicking `RS-001` jumps straight to line 17 in `vault.gno`, highlighting an `OriginCaller` confused-deputy flaw with an actionable `cur.Previous()` fix.
>
> Now let's dogfood-scan RealmScope's own registry contract: six real `.gno` files, `100/100` Grade A, zero findings. And right at the top is a one-to-one preview of our **on-chain SVG shield badge**—any Gno realm can import RealmScope and embed `RenderBadgeSVG()` directly in its own `Render()` output.

**[1:40 – 2:15 | On-Chain Attestation, Live `gnoweb` & MCP Agent]**
> Clicking **Publish Audit On-Chain** prepares an immutable SHA-256 attestation—ready for Adena Wallet, an Onyx `gnoweb` TxLink, or `gnokey`. Opening our deployed realm on `onyx.testnets.gno.land` shows live seeded audits, peer endorse and dispute actions, and the rendered on-chain SVG shield.
>
> For AI workflows, `realmscope-mcp` plugs straight into Claude or Cursor alongside `gnomcp`, exposing five stdio tools—including `compute_blast_radius` with strict node validation.

**[2:15 – 2:30 | Verification & Close]**
> Every component is verified end-to-end: deterministic `gno test` suites for the realm, seven analyzer tests, and a live stdio MCP smoke test—all green. **RealmScope**: see the Blast Radius before you ship on Gno.land. Thanks for watching!
