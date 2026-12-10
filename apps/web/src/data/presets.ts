import type { AuditReport, RealmFile } from "@realmscope/analyzer";
import onyxUsersSnapshot from "./onyx-users-snapshot.json";

// Direct single-source-of-truth raw imports from realms/realmscope/ (zero fake stubs!)
import realmGnomod from "../../../../realms/realmscope/gnomod.toml?raw";
import realmTypes from "../../../../realms/realmscope/types.gno?raw";
import realmRegistry from "../../../../realms/realmscope/registry.gno?raw";
import realmBadge from "../../../../realms/realmscope/badge.gno?raw";
import realmRender from "../../../../realms/realmscope/render.gno?raw";
import realmTests from "../../../../realms/realmscope/realmscope_test.gno?raw";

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

export const LIVE_ONYX_PRESETS: LivePreset[] = [
  {
    label: "System Users",
    pkgPath: "gno.land/r/sys/users",
    tag: "System Realm",
  },
  {
    label: "Demo Consumer",
    pkgPath: "gno.land/r/nym-realmscope001/realmscope/demo_consumer",
    tag: "Live Cross-Realm",
  },
  {
    label: "RealmScope Registry",
    pkgPath: "gno.land/r/nym-realmscope001/realmscope/registry",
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

const REALMSCOPE_PKG = "gno.land/r/nym-realmscope001/realmscope/registry";

export const BUILTIN_SAMPLES: Record<
  "realmscope" | "vulnerable",
  { pkgPath: string; label: string; files: RealmFile[]; renderOutput: string }
> = {
  realmscope: {
    pkgPath: REALMSCOPE_PKG,
    label: "RealmScope Registry (Real Contract · Grade A)",
    renderOutput: `# RealmScope — On-Chain Security & Blast-Radius Registry

Verifiable static analysis attestations, dependency blast-radius scores, embeddable on-chain SVG badges, and peer consensus for Gno.land Onyx Realms.

**Total Audits:** \`3\` | **Unique Realms:** \`3\` | **Avg Score:** \`95/100\` | **Avg Blast:** \`42%\` | **Peer Endorsements:** \`7\` | **Disputes:** \`0\`

[+ Submit New Audit via Adena](/r/realmscope/registry$help&func=SubmitAudit)

---

## Recent Verifiable Audits

| ID | Target Realm | Grade | Score | Blast Radius | Deps | Hash | Reviews |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| #3 | \`gno.land/r/realmscope/registry\` | **A** | \`100/100\` | \`MEDIUM (30%)\` | \`6\` | \`e7c41a9b02f18d44\` | 👍 4 · 🚩 0 |
| #2 | \`gno.land/r/sys/users\` | **A** | \`94/100\` | \`CRITICAL (91%)\` | \`15\` | \`7295cf4e4e594a8d\` | 👍 2 · 🚩 0 |
| #1 | \`gno.land/r/demo/wugnot\` | **B** | \`84/100\` | \`MEDIUM (38%)\` | \`5\` | \`44fa09c2b1087e5d\` | 👍 1 · 🚩 0 |`,
    files: [
      makeFile(REALMSCOPE_PKG, "gnomod.toml", realmGnomod),
      makeFile(REALMSCOPE_PKG, "types.gno", realmTypes),
      makeFile(REALMSCOPE_PKG, "registry.gno", realmRegistry),
      makeFile(REALMSCOPE_PKG, "badge.gno", realmBadge),
      makeFile(REALMSCOPE_PKG, "render.gno", realmRender),
      makeFile(REALMSCOPE_PKG, "realmscope_test.gno", realmTests),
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
 * Authentic live-captured Onyx-1 snapshot of gno.land/r/sys/users (100% real files,
 * real SHA-256 sourceHash, real findings, real summary) so frame-0 matches live RPC
 * with zero jump and 100% consistent finding counts.
 */
export function buildInitialOnyxSnapshot(): AuditReport {
  return onyxUsersSnapshot as AuditReport;
}
