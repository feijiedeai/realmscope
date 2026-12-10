import { useEffect, useMemo, useRef, useState } from "react";
import type { Finding, RealmFile, Severity } from "@realmscope/analyzer";
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  Info,
  ShieldAlert,
} from "lucide-react";

interface Props {
  files: RealmFile[];
  findings: Finding[];
}

const SEV_BADGE: Record<Severity, string> = {
  critical: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  high: "bg-red-500/20 text-red-300 border-red-500/40",
  medium: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  low: "bg-sky-500/20 text-sky-300 border-sky-500/40",
  info: "bg-slate-600/30 text-slate-300 border-slate-600/50",
};

export function SourceInspector({ files, findings }: Props) {
  const defaultFile =
    files.find((f) => f.name.endsWith(".gno") && !f.name.endsWith("_test.gno"))
      ?.name ??
    files[0]?.name ??
    "";

  const [activeFile, setActiveFile] = useState<string>(defaultFile);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const lineRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Reset active file & highlight when scanned files change
  useEffect(() => {
    setActiveFile(defaultFile);
    setHighlightedLine(null);
  }, [files, defaultFile]);

  // Smoothly scroll highlighted line into view whenever user clicks a finding
  useEffect(() => {
    if (highlightedLine === null) return;
    const el = lineRefs.current.get(highlightedLine);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeFile, highlightedLine]);

  const currentFile = useMemo(
    () => files.find((f) => f.name === activeFile) ?? files[0],
    [files, activeFile]
  );

  const findingsByLine = useMemo(() => {
    const map = new Map<number, Finding[]>();
    if (!currentFile) return map;
    for (const f of findings) {
      if (f.file === currentFile.name) {
        const list = map.get(f.line) ?? [];
        list.push(f);
        map.set(f.line, list);
      }
    }
    return map;
  }, [findings, currentFile]);

  const jumpToFinding = (f: Finding) => {
    if (files.some((file) => file.name === f.file)) {
      setActiveFile(f.file);
      setHighlightedLine(f.line);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Findings List */}
      <div className="lg:col-span-5 rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 flex flex-col max-h-[560px]">
        <div className="px-4 py-3 border-b border-slate-800/80 bg-slate-950/60 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Static Security Findings ({findings.length})</span>
          </div>
          <span className="text-[11px] text-slate-500">
            Click to jump to line
          </span>
        </div>

        <div className="overflow-y-auto p-3 space-y-2.5 flex-1">
          {findings.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
              <div className="text-sm font-semibold text-emerald-200">
                Zero Security Findings Detected
              </div>
              <p className="text-xs text-emerald-300/80">
                All 10 Gno 0.9 Onyx static security &amp; idiom rules passed
                cleanly.
              </p>
            </div>
          ) : (
            findings.map((f, idx) => {
              const isSelected =
                activeFile === f.file && highlightedLine === f.line;
              return (
                <button
                  key={`${f.ruleId}-${f.file}-${f.line}-${idx}`}
                  onClick={() => jumpToFinding(f)}
                  data-testid={`finding-${f.ruleId}`}
                  className={`w-full text-left rounded-lg border p-3 transition cursor-pointer space-y-1.5 ${
                    isSelected
                      ? "border-amber-400/80 bg-amber-950/25"
                      : "border-slate-800/90 hover:border-slate-600 bg-slate-950/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase border ${SEV_BADGE[f.severity]}`}
                      >
                        {f.severity}
                      </span>
                      <span className="font-mono text-[11px] text-slate-300 font-semibold">
                        {f.ruleId}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      {f.file}:{f.line}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-100">
                    {f.title}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {f.description}
                  </p>
                  <div className="text-[11px] text-emerald-300/90 bg-emerald-950/30 border border-emerald-900/50 rounded px-2 py-1">
                    <span className="font-semibold">Fix:</span>{" "}
                    {f.recommendation}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Source Code Viewer */}
      <div className="lg:col-span-7 rounded-xl border border-slate-800/90 bg-[#0B0F19]/90 flex flex-col max-h-[560px] overflow-hidden">
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-800/80 bg-slate-950/60 overflow-x-auto">
          <FileCode2 className="w-4 h-4 text-sky-400 shrink-0 mr-1" />
          {files.map((f) => {
            const count = findings.filter((x) => x.file === f.name).length;
            const active = currentFile?.name === f.name;
            return (
              <button
                key={f.name}
                onClick={() => {
                  setActiveFile(f.name);
                  setHighlightedLine(null);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-mono whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
                  active
                    ? "bg-slate-800 text-white border border-slate-700"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                <span>{f.name}</span>
                {count > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-500/20 text-amber-300">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="overflow-auto flex-1 font-mono text-xs leading-relaxed p-2">
          {currentFile ? (
            currentFile.content.split(/\r?\n/).map((lineText, idx) => {
              const lineNum = idx + 1;
              const lineFindings = findingsByLine.get(lineNum);
              const isHighlighted = highlightedLine === lineNum;
              return (
                <div
                  key={lineNum}
                  ref={(el) => {
                    if (el) lineRefs.current.set(lineNum, el);
                    else lineRefs.current.delete(lineNum);
                  }}
                >
                  <div
                    data-line={lineNum}
                    data-highlighted={isHighlighted ? "true" : "false"}
                    className={`flex px-2 py-0.5 rounded transition-colors ${
                      isHighlighted
                        ? "bg-amber-500/25 ring-1 ring-amber-400/70"
                        : lineFindings
                          ? "bg-rose-500/10"
                          : "hover:bg-slate-900/60"
                    }`}
                  >
                    <span className="w-10 shrink-0 text-right pr-3 text-slate-600 select-none">
                      {lineNum}
                    </span>
                    <pre className="text-slate-200 whitespace-pre overflow-x-visible">
                      {lineText || " "}
                    </pre>
                  </div>
                  {lineFindings &&
                    lineFindings.map((lf, j) => (
                      <div
                        key={j}
                        className="ml-10 my-1.5 px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-950/35 text-[11px] font-sans text-amber-100 space-y-1"
                      >
                        <div className="flex items-center gap-2">
                          {lf.severity === "info" ? (
                            <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          )}
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase border ${SEV_BADGE[lf.severity]}`}
                          >
                            {lf.severity}
                          </span>
                          <span className="font-mono font-semibold text-amber-300">
                            {lf.ruleId}
                          </span>
                          <span className="font-medium">{lf.title}</span>
                        </div>
                        <div className="text-emerald-300/90 pl-5">
                          <span className="font-semibold">Fix:</span>{" "}
                          {lf.recommendation}
                        </div>
                      </div>
                    ))}
                </div>
              );
            })
          ) : (
            <div className="p-6 text-slate-500 text-center">
              No source files loaded.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
