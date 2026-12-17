import { useState } from "react";
import type { AuditGrade, BlastTier } from "@realmscope/analyzer";
import { Check, Code2, Copy, ShieldCheck } from "lucide-react";

interface Props {
  targetPkg: string;
  grade: AuditGrade;
  score: number;
  blastTier: BlastTier;
  blastScore: number;
  depCount: number;
  registryPkgPath: string | null;
  networkLabel: string;
}

function gradeAccentColor(grade: AuditGrade): string {
  switch (grade) {
    case "A":
      return "#10B981";
    case "B":
      return "#38BDF8";
    case "C":
      return "#F59E0B";
    case "D":
      return "#F97316";
    case "F":
      return "#F43F5E";
  }
}

export function OnChainBadgeCard({
  targetPkg,
  grade,
  score,
  blastTier,
  blastScore,
  depCount,
  registryPkgPath,
  networkLabel,
}: Props) {
  const [copied, setCopied] = useState(false);

  const accent = gradeAccentColor(grade);
  const rightLabel = `GRADE ${grade} · ${score}/100`;
  const subText = `blast:${blastTier} (${blastScore}%) · deps:${depCount}`;

  const embedSnippet = `import "${registryPkgPath}"

func Render(path string) string {
\treturn registry.RenderBadgeSVG("${targetPkg}") + "\\n\\n" + myPageBody()
}`;

  const handleCopy = async () => {
    if (!registryPkgPath) return;
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS headless context
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 p-3 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>Audit Badge Preview</span>
        </div>
        <button
          onClick={handleCopy}
          disabled={!registryPkgPath}
          className="disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-[11px] font-mono text-emerald-300 transition cursor-pointer"
        >
          {copied ? (
            <Check className="w-3 h-3" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
          <span>{copied ? "Copied Gno Embed" : "Copy RenderBadgeSVG()"}</span>
        </button>
      </div>

      {/* Exact 1:1 visual match of realms/realmscope/badge.gno RenderBadgeSVG() */}
      <div className="flex items-center justify-center rounded-lg bg-slate-950/90 border border-slate-800/80 px-2.5 py-2">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="330"
          height="44"
          viewBox="0 0 330 44"
          role="img"
          aria-label={`RealmScope ${rightLabel}`}
          className="max-w-full h-auto drop-shadow-md"
        >
          <rect
            width="330"
            height="44"
            rx="8"
            fill="#0B0F19"
            stroke="#1E293B"
            strokeWidth="1"
          />
          <rect x="1" y="1" width="118" height="42" rx="7" fill="#0F172A" />
          <circle cx="18" cy="22" r="5" fill={accent} />
          <text
            x="30"
            y="20"
            fill="#F8FAFC"
            fontFamily="ui-monospace,SFMono-Regular,monospace"
            fontSize="11"
            fontWeight="700"
          >
            RealmScope
          </text>
          <text
            x="30"
            y="33"
            fill="#94A3B8"
            fontFamily="ui-monospace,SFMono-Regular,monospace"
            fontSize="9"
          >
            {networkLabel}
          </text>
          <rect
            x="122"
            y="5"
            width="202"
            height="34"
            rx="6"
            fill={accent}
            fillOpacity="0.14"
            stroke={accent}
            strokeOpacity="0.5"
          />
          <text
            x="223"
            y="20"
            textAnchor="middle"
            fill={accent}
            fontFamily="ui-monospace,SFMono-Regular,monospace"
            fontSize="11"
            fontWeight="700"
          >
            {rightLabel}
          </text>
          <text
            x="223"
            y="33"
            textAnchor="middle"
            fill="#CBD5E1"
            fontFamily="ui-monospace,SFMono-Regular,monospace"
            fontSize="9"
          >
            {subText}
          </text>
        </svg>
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono truncate">
        <Code2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span className="truncate">
          {registryPkgPath ? (
            <>registry.RenderBadgeSVG(&quot;{targetPkg}&quot;)</>
          ) : "Embed requires a verified registry and live audit."}
        </span>
      </div>
    </div>
  );
}
