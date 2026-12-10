import type { RealmFile } from "./onyx-rpc.js";

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type RuleCategory =
  | "access-control"
  | "realm-crossing"
  | "gas-safety"
  | "money-flow"
  | "gno-idioms"
  | "gnoweb-ux";

export interface Finding {
  ruleId: string;
  title: string;
  severity: Severity;
  category: RuleCategory;
  file: string;
  line: number;
  snippet: string;
  description: string;
  recommendation: string;
}

export interface RuleDefinition {
  id: string;
  title: string;
  severity: Severity;
  category: RuleCategory;
  summary: string;
}

export const RULE_CATALOG: RuleDefinition[] = [
  {
    id: "RS-001",
    title: "OriginCaller used for access control instead of cur.Previous()",
    severity: "high",
    category: "access-control",
    summary:
      "Using runtime.OriginCaller() for authorization exposes realms to confused-deputy / phishing calls via intermediate realms.",
  },
  {
    id: "RS-002",
    title: "Crossing function missing cur.IsCurrent() or caller guard",
    severity: "medium",
    category: "realm-crossing",
    summary:
      "Exported state-mutating crossing functions should validate cur.IsCurrent() and/or explicitly check cur.Previous() or runtime.AssertOriginCall().",
  },
  {
    id: "RS-003",
    title: "Deprecated legacy `std` package import",
    severity: "high",
    category: "gno-idioms",
    summary:
      "Onyx (Gno 0.9+) replaced `std` with `chain`, `chain/runtime`, and `chain/banker`. Legacy `std` imports will fail compilation on Onyx.",
  },
  {
    id: "RS-004",
    title: "Unbounded tree/slice iteration (Gas DoS risk)",
    severity: "medium",
    category: "gas-safety",
    summary:
      "Iterating an entire AVL/B+Tree without pagination or a hard cap can exceed block gas limits as state grows.",
  },
  {
    id: "RS-005",
    title: "Unguarded type assertion may panic on nil/wrong type",
    severity: "low",
    category: "gas-safety",
    summary:
      "Single-value type assertions like `val.(MyType)` panic if the interface is nil or a different concrete type.",
  },
  {
    id: "RS-006",
    title: "Banker coin transfer without explicit checks-effects guard",
    severity: "high",
    category: "money-flow",
    summary:
      "Direct `SendCoins` calls should be guarded by strict balance/authorization checks and state updates before transferring funds.",
  },
  {
    id: "RS-007",
    title: "Hardcoded g1 address detected in contract logic",
    severity: "low",
    category: "access-control",
    summary:
      "Hardcoded `g1...` addresses reduce portability and may lock admin privileges if not configurable via governance.",
  },
  {
    id: "RS-008",
    title: "Missing `gnomod.toml` manifest (or legacy `gno.mod`)",
    severity: "medium",
    category: "gno-idioms",
    summary:
      "Modern Gno 0.9 realms on Onyx require `gnomod.toml` specifying module path and Gno version.",
  },
  {
    id: "RS-009",
    title: "Realm missing `Render(path string) string` entrypoint",
    severity: "info",
    category: "gnoweb-ux",
    summary:
      "Exposing a `Render()` function enables native human-readable views and `txlink` interactions directly in gnoweb.",
  },
  {
    id: "RS-010",
    title: "No `*_test.gno` unit test files found",
    severity: "info",
    category: "gno-idioms",
    summary:
      "Production Gno realms should ship deterministic `*_test.gno` suites verifiable with `gno test` (on-chain vm/qfile deployments often omit test files).",
  },
];

// Single source of truth: every emitted finding inherits severity & category from RULE_CATALOG.
const RULE_MAP = new Map<string, RuleDefinition>(
  RULE_CATALOG.map((r) => [r.id, r])
);

function createFinding(
  ruleId: string,
  details: Omit<Finding, "ruleId" | "severity" | "category">
): Finding {
  const def = RULE_MAP.get(ruleId);
  if (!def) {
    throw new Error(`Unknown ruleId: ${ruleId}`);
  }
  return {
    ruleId: def.id,
    severity: def.severity,
    category: def.category,
    ...details,
  };
}

function stripLineComment(line: string): string {
  const idx = line.indexOf("//");
  return idx >= 0 ? line.slice(0, idx) : line;
}

function isTestFile(name: string): boolean {
  return name.endsWith("_test.gno") || name.endsWith("_filetest.gno");
}

export function runSecurityRules(
  pkgPath: string,
  files: RealmFile[]
): Finding[] {
  const findings: Finding[] = [];
  const gnoFiles = files.filter((f) => f.name.endsWith(".gno"));
  const prodGnoFiles = gnoFiles.filter((f) => !isTestFile(f.name));
  const testGnoFiles = gnoFiles.filter((f) => isTestFile(f.name));

  // RS-008: Check gnomod.toml
  const hasGnoModToml = files.some((f) => f.name === "gnomod.toml");
  const hasLegacyGnoMod = files.some((f) => f.name === "gno.mod");
  if (!hasGnoModToml) {
    findings.push(
      createFinding("RS-008", {
        title: hasLegacyGnoMod
          ? "Legacy `gno.mod` found instead of `gnomod.toml`"
          : "Missing `gnomod.toml` manifest",
        file: hasLegacyGnoMod ? "gno.mod" : "gnomod.toml",
        line: 1,
        snippet: hasLegacyGnoMod ? "module ..." : "(file missing)",
        description:
          "Onyx (Gno 0.9+) uses `gnomod.toml` for module metadata and toolchain version pinning.",
        recommendation:
          'Add a `gnomod.toml` with `module = "<pkgPath>"` and `gno = "0.9"`.',
      })
    );
  }

  // RS-010: Check tests
  if (testGnoFiles.length === 0 && prodGnoFiles.length > 0) {
    findings.push(
      createFinding("RS-010", {
        title: "No `*_test.gno` unit test files detected",
        file: prodGnoFiles[0].name,
        line: 1,
        snippet: "(no *_test.gno files in package)",
        description:
          "Without on-chain test files, reviewers and users cannot independently verify edge cases via `gno test`.",
        recommendation:
          "Add `*_test.gno` covering normal flows, permission denials, and boundary inputs.",
      })
    );
  }

  let hasRenderFunc = false;

  for (const file of prodGnoFiles) {
    const lines = file.content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const code = stripLineComment(rawLine);
      const lineNum = i + 1;

      if (/\bfunc\s+Render\s*\(/.test(code)) {
        hasRenderFunc = true;
      }

      // RS-003: Legacy "std" import
      if (/^\s*(?:import\s+)?"std"\s*$/.test(code)) {
        findings.push(
          createFinding("RS-003", {
            title: "Deprecated legacy `std` package import",
            file: file.name,
            line: lineNum,
            snippet: rawLine.trim(),
            description:
              'The monolithic `"std"` package was split into `"chain"`, `"chain/runtime"`, and `"chain/banker"` in Gno 0.9+.',
            recommendation:
              'Migrate `"std"` imports to `"chain/runtime"`, `"chain/banker"`, and `"chain"`.',
          })
        );
      }

      // RS-001: OriginCaller in comparison / auth check
      if (
        /\bOriginCaller\s*\(\s*\)/.test(code) &&
        /(==|!=|\.Has\(|\badmin\b|\bowner\b|\bauth\b)/i.test(code)
      ) {
        findings.push(
          createFinding("RS-001", {
            title: "OriginCaller used in authorization check",
            file: file.name,
            line: lineNum,
            snippet: rawLine.trim(),
            description:
              "Authorizing via `runtime.OriginCaller()` instead of `cur.Previous().Address()` allows malicious intermediate realms to impersonate the origin user.",
            recommendation:
              "Use `cur.Previous().Address()` (with `cur.IsCurrent()`) or enforce `runtime.AssertOriginCall()` for EOA-only actions.",
          })
        );
      }

      // RS-002: Exported crossing function without caller/realm check in next 18 lines
      const crossMatch = code.match(
        /^\s*func\s+(?:\([^)]*\)\s*)?([A-Z][A-Za-z0-9_]*)\s*\(\s*(\w+)\s+realm\b/
      );
      if (crossMatch) {
        const fnName = crossMatch[1];
        const realmVar = crossMatch[2];
        const lookahead = lines
          .slice(i, Math.min(lines.length, i + 18))
          .map(stripLineComment)
          .join("\n");
        const hasGuard =
          lookahead.includes(`${realmVar}.Previous()`) ||
          lookahead.includes(`${realmVar}.IsCurrent()`) ||
          lookahead.includes("AssertOriginCall") ||
          lookahead.includes("OriginCaller()") ||
          lookahead.includes("PreviousRealm()");
        if (!hasGuard && fnName !== "Init") {
          findings.push(
            createFinding("RS-002", {
              title: `Crossing function \`${fnName}\` lacks explicit caller/realm guard`,
              file: file.name,
              line: lineNum,
              snippet: rawLine.trim(),
              description: `Exported crossing function \`${fnName}(${realmVar} realm, ...)\` mutates realm state without inspecting \`${realmVar}.Previous()\`, \`${realmVar}.IsCurrent()\`, or calling \`runtime.AssertOriginCall()\`.`,
              recommendation:
                "Explicitly validate caller identity via `cur.Previous().Address()` or `runtime.AssertOriginCall()` at the top of the crossing entrypoint.",
            })
          );
        }
      }

      // RS-004: Unbounded Iterate("", "", ...)
      if (
        /\.Iterate\s*\(\s*""\s*,\s*""\s*,/.test(code) ||
        /\.ReverseIterate\s*\(\s*""\s*,\s*""\s*,/.test(code)
      ) {
        const windowCode = lines
          .slice(i, Math.min(lines.length, i + 12))
          .map(stripLineComment)
          .join("\n");
        const hasLimit =
          /\b(limit|max|count|pageSize|offset|taken)\b/i.test(windowCode) &&
          (/\breturn\s+true\b/.test(windowCode) ||
            /\breturn\s+[^\n]*(>=|>|==)\s*\w+/.test(windowCode));
        if (!hasLimit) {
          findings.push(
            createFinding("RS-004", {
              title: "Unbounded AVL/B+Tree full-range iteration",
              file: file.name,
              line: lineNum,
              snippet: rawLine.trim(),
              description:
                'Full-range `Iterate("", "", ...)` without an early-exit limit (`return true`) can run out of gas as on-chain state grows.',
              recommendation:
                "Add pagination (`offset`, `limit`) and return `true` from the iterator callback once the page limit is reached.",
            })
          );
        }
      }

      // RS-005: Unguarded type assertion `x.(Type)` without `, ok`
      const assertMatch = code.match(/\.\(\s*\*?[A-Za-z_][A-Za-z0-9_.]*\s*\)/);
      if (
        assertMatch &&
        !/,\s*\w+\s*:?=/.test(code) &&
        !/switch\s+.*\.\(\s*type\s*\)/.test(code)
      ) {
        findings.push(
          createFinding("RS-005", {
            title: "Unguarded type assertion without comma-ok check",
            file: file.name,
            line: lineNum,
            snippet: rawLine.trim(),
            description:
              "Single-value type assertions panic if the underlying value is nil or an unexpected concrete type.",
            recommendation:
              "Use the comma-ok idiom (`v, ok := raw.(*MyType)`) and handle `!ok` gracefully.",
          })
        );
      }

      // RS-006: SendCoins check
      if (/\.SendCoins\s*\(/.test(code)) {
        const prevWindow = lines
          .slice(Math.max(0, i - 10), i + 1)
          .map(stripLineComment)
          .join("\n");
        const hasCheck =
          /\b(if|assert|require|panic|IsCurrent|Previous|OriginCoins|Balance)\b/i.test(
            prevWindow
          );
        if (!hasCheck) {
          findings.push(
            createFinding("RS-006", {
              title: "Banker `SendCoins` call without visible precondition guard",
              file: file.name,
              line: lineNum,
              snippet: rawLine.trim(),
              description:
                "Token transfers via `banker.SendCoins` should follow Checks-Effects-Interactions and verify balances/permissions before transferring.",
              recommendation:
                "Verify caller authorization and sufficient balance, update internal accounting state first, then invoke `SendCoins`.",
            })
          );
        }
      }

      // RS-007: Hardcoded g1 address
      if (/"g1[a-z0-9]{38}"/.test(code)) {
        findings.push(
          createFinding("RS-007", {
            title: "Hardcoded `g1...` Bech32 address in realm logic",
            file: file.name,
            line: lineNum,
            snippet: rawLine.trim(),
            description:
              "Hardcoded Bech32 addresses can break across networks or create single-key centralization risks.",
            recommendation:
              "Initialize privileged addresses dynamically (e.g., via deployer `runtime.OriginCaller()` in `init()` or DAO governance).",
          })
        );
      }
    }
  }

  // RS-009: Render() missing on /r/ realms
  if (pkgPath.includes("/r/") && prodGnoFiles.length > 0 && !hasRenderFunc) {
    findings.push(
      createFinding("RS-009", {
        title: "Realm does not expose a `Render(path string) string` function",
        file: prodGnoFiles[0].name,
        line: 1,
        snippet: "(no Render function found)",
        description:
          "Implementing `Render(path string) string` allows `gnoweb` to serve an interactive Markdown/SVG UI directly from the blockchain.",
        recommendation:
          "Add `func Render(path string) string` with `txlink` action buttons for zero-backend UX.",
      })
    );
  }

  return findings;
}
