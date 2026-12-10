import type { Finding, Severity } from "./rules.js";
import type { RealmFile } from "./onyx-rpc.js";

export type AuditGrade = "A" | "B" | "C" | "D" | "F";

export interface ScoreSummary {
  score: number;
  grade: AuditGrade;
  counts: Record<Severity, number>;
  sourceHash: string;
}

const SEVERITY_PENALTY: Record<Severity, number> = {
  critical: 25,
  high: 15,
  medium: 8,
  low: 3,
  info: 0,
};

export function computeScore(findings: Finding[]): {
  score: number;
  grade: AuditGrade;
  counts: Record<Severity, number>;
} {
  const counts: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };

  let penalty = 0;
  const rulePenalty = new Map<string, number>();

  for (const f of findings) {
    counts[f.severity]++;
    const base = SEVERITY_PENALTY[f.severity];
    const used = rulePenalty.get(f.ruleId) ?? 0;
    // Cap repeated hits of the same rule at 2x base penalty so noisy patterns
    // don't unfairly collapse an otherwise solid realm to Grade F.
    const cap = base * 2;
    const add = Math.min(base, Math.max(0, cap - used));
    rulePenalty.set(f.ruleId, used + add);
    penalty += add;
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  let grade: AuditGrade = "F";
  if (score >= 90 && counts.critical === 0 && counts.high === 0) grade = "A";
  else if (score >= 80 && counts.critical === 0 && counts.high <= 1) grade = "B";
  else if (score >= 65) grade = "C";
  else if (score >= 50) grade = "D";

  return { score, grade, counts };
}

export async function computeSourceHash(files: RealmFile[]): Promise<string> {
  const canonical = [...files]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((f) => `--- ${f.name} ---\n${f.content}`)
    .join("\n");

  const data = new TextEncoder().encode(canonical);

  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
    const bytes = new Uint8Array(digest);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < data.length; i++) {
    h1 = Math.imul(h1 ^ data[i], 0x01000193);
    h2 = Math.imul(h2 ^ data[i], 0x01000193);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

export function buildAuditTxLink(params: {
  registryPkgPath: string;
  targetPkgPath: string;
  sourceHash: string;
  score: number;
  highCount: number;
  mediumCount: number;
  depCount: number;
  blastScore: number;
  summary: string;
}): string {
  const basePath = params.registryPkgPath.replace(/^gno\.land/, "");
  const query = new URLSearchParams({
    func: "SubmitAudit",
    targetPkg: params.targetPkgPath,
    sourceHash: params.sourceHash.slice(0, 16),
    score: String(params.score),
    highCount: String(params.highCount),
    mediumCount: String(params.mediumCount),
    depCount: String(params.depCount),
    blastScore: String(params.blastScore),
    summary: params.summary.slice(0, 180),
  });
  return `${basePath}$help&${query.toString()}`;
}
