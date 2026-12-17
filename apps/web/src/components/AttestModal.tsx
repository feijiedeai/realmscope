import { useState } from "react";
import {
  buildAuditTxLink,
  type AuditGrade,
  type AuditReport,
  type BlastTier,
  type GnoNetworkConfig,
} from "@realmscope/analyzer";

const GRADE_TEXT: Record<AuditGrade, string> = {
  A: "text-emerald-300",
  B: "text-sky-300",
  C: "text-amber-300",
  D: "text-orange-300",
  F: "text-rose-400",
};

const BLAST_TEXT: Record<BlastTier, string> = {
  LOW: "text-emerald-300",
  MEDIUM: "text-amber-300",
  HIGH: "text-orange-300",
  CRITICAL: "text-rose-400",
};
import {
  Check,
  Copy,
  ExternalLink,
  ShieldCheck,
  Terminal,
  Wallet,
  X,
} from "lucide-react";

declare global {
  interface Window {
    adena?: {
      AddEstablish: (name: string) => Promise<unknown>;
      GetAccount?: () => Promise<{ status?: string; data?: { chainId?: string; address?: string } }>;
      DoContract: (req: unknown) => Promise<{
        status?: string;
        message?: string;
        data?: { hash?: string };
      }>;
    };
  }
}

interface Props {
  report: AuditReport;
  network: GnoNetworkConfig;
  registryPkgPath: string;
  signal: AbortSignal;
  onClose: () => void;
}

export function AttestModal({
  report,
  network,
  registryPkgPath,
  signal,
  onClose,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [adenaStatus, setAdenaStatus] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);

  const highCount = report.summary.counts.high + report.summary.counts.critical;
  const medCount = report.summary.counts.medium;
  const depCount = report.blastSummary.totalDependencies;
  const blastScore = report.blastSummary.rootBlastScore;
  const shortHash = report.summary.sourceHash.slice(0, 16);
  const summaryText = `Grade ${report.summary.grade} (${report.summary.score}/100) · Blast ${report.blastSummary.rootBlastTier} (${blastScore}%)`;

  const txlink = buildAuditTxLink({
    registryPkgPath: registryPkgPath,
    targetPkgPath: report.pkgPath,
    sourceHash: shortHash,
    score: report.summary.score,
    highCount,
    mediumCount: medCount,
    depCount,
    blastScore,
    summary: summaryText,
  });

  const gnowebTxUrl = `${network.gnowebUrl}${txlink}`;

  const gnokeyCmd = `gnokey maketx call <YOUR_KEY_NAME> \\
  --pkgpath "${registryPkgPath}" \\
  --func "SubmitAudit" \\
  --args "${report.pkgPath}" \\
  --args "${shortHash}" \\
  --args "${report.summary.score}" \\
  --args "${highCount}" \\
  --args "${medCount}" \\
  --args "${depCount}" \\
  --args "${blastScore}" \\
  --args "${summaryText}" \\
  --gas-fee 200000ugnot --gas-wanted 200000000 \\
  --chainid ${network.id} --remote "${network.rpcUrl}" --broadcast`;

  const handleCopy = async () => {
    if (signal.aborted) return;
    try {
      await navigator.clipboard.writeText(gnokeyCmd);
    } catch {
      // ignore in headless
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAdenaSign = async () => {
    if (signal.aborted || signing) return;
    const adena = window.adena;
    if (!adena) {
      setAdenaStatus(
        "Adena Wallet extension not detected. Install Adena or use the GnoConnect TxLink / gnokey CLI command below."
      );
      return;
    }
    try {
      setSigning(true);
      setAdenaStatus("Requesting Adena Wallet connection...");
      await adena.AddEstablish("RealmScope");
      if (signal.aborted) return;
      const account = await adena.GetAccount?.();
      if (signal.aborted) return;
      if (account?.status !== "success" || account.data?.chainId !== network.id || !account.data.address) {
        setAdenaStatus("Switch Adena to " + network.id + " and retry, or use the network-specific link or CLI.");
        return;
      }
      const res = await adena.DoContract({
        networkInfo: { chainId: network.id, rpcUrl: network.rpcUrl },
        messages: [
          {
            type: "/vm.m_call",
            value: {
              caller: account.data.address,
              send: "",
              pkg_path: registryPkgPath,
              func: "SubmitAudit",
              args: [
                report.pkgPath,
                shortHash,
                String(report.summary.score),
                String(highCount),
                String(medCount),
                String(depCount),
                String(blastScore),
                summaryText,
              ],
            },
          },
        ],
        gasFee: 1000000,
        gasWanted: 2000000,
        memo: "RealmScope On-Chain Audit Attestation",
      });
      if (res?.data?.hash) {
        setAdenaStatus(`Broadcasted! Tx Hash: ${res.data.hash}`);
      } else {
        setAdenaStatus(res?.message || "Transaction submitted to Adena.");
      }
    } catch (err) {
      setAdenaStatus(
        err instanceof Error ? err.message : "Adena signing cancelled."
      );
    } finally {
      setSigning(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-[#0B0F19] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">
              Publish Verifiable Audit &amp; Blast-Radius Attestation to{" "}
              {network.name} ({network.id})
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-400">
              Verified Registry Realm Path ({network.id})
            </div>
            <div className="break-all rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-200">
              {registryPkgPath}
            </div>
          </div>

          <p className="break-all text-xs text-slate-300">Audit target: {report.pkgPath}</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="text-slate-500">Grade / Score</div>
              <div
                data-testid="modal-grade-score"
                className={`font-mono font-bold mt-0.5 ${GRADE_TEXT[report.summary.grade]}`}
              >
                {report.summary.grade} ({report.summary.score}/100)
              </div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="text-slate-500">Blast Radius</div>
              <div
                data-testid="modal-blast-tier"
                className={`font-mono font-bold mt-0.5 ${BLAST_TEXT[report.blastSummary.rootBlastTier]}`}
              >
                {report.blastSummary.rootBlastTier} ({blastScore}%)
              </div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="text-slate-500">Source Hash</div>
              <div className="font-mono text-slate-200 mt-0.5">{shortHash}</div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="text-slate-500">Deps / Findings</div>
              <div className="font-mono text-amber-300 mt-0.5">
                {depCount} deps · {highCount}H/{medCount}M
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={handleAdenaSign}
              disabled={signing}
              className="flex-1 min-w-[200px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition cursor-pointer disabled:opacity-50"
            >
              <Wallet className="w-4 h-4" />
              <span>
                {signing ? "Signing in Adena..." : "Sign & Submit via Adena Wallet"}
              </span>
            </button>
            <a
              href={gnowebTxUrl}
              onClick={(event) => {
                if (signal.aborted) event.preventDefault();
              }}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs transition"
            >
              <span>Open {network.name} gnoweb TxLink</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {adenaStatus && (
            <div className="text-xs px-3 py-2 rounded-lg bg-sky-950/50 border border-sky-800/60 text-sky-200 font-mono">
              {adenaStatus}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
                <Terminal className="w-3.5 h-3.5" />
                Or broadcast with gnokey CLI
              </span>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copied ? "Copied!" : "Copy command"}
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto leading-relaxed">
              {gnokeyCmd}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
