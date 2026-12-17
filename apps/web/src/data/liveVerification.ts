import {
  abciQuery,
  fetchOnyxStatus,
  normalizePkgPath,
  scanOnyxRealm,
  type GnoNetworkConfig,
} from "@realmscope/analyzer";

const PACKAGE_PATH = /^gno\.land\/[rp]\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)+$/;
const SUBMIT_TYPES = ["string", "string", "int", "int", "int", "int", "int", "string"];

export function packagePathForNetwork(input: string, network: GnoNetworkConfig) {
  if (/^https?:\/\//i.test(input.trim())) {
    try {
      const url = new URL(input.trim());
      if (url.origin !== network.gnowebUrl || url.search || url.hash) return null;
    } catch {
      return null;
    }
  }

  const path = normalizePkgPath(input);
  return PACKAGE_PATH.test(path) ? path : null;
}

export async function scanLiveReport(path: string, network: GnoNetworkConfig) {
  const status = await fetchOnyxStatus(network.rpcUrl, network.id);
  const report = await scanOnyxRealm(path, {
    network: network.id,
    rpcUrl: network.rpcUrl,
    expandRemoteGraph: true,
    maxDepth: 2,
  });
  const sourceFiles = report.files.filter(
    (file) => file.name.endsWith(".gno") && !file.name.endsWith("_test.gno")
  );
  const hasSource = sourceFiles.length > 0 &&
    sourceFiles.every((file) => /^\s*package\s+\w+/m.test(file.content));
  if (
    report.pkgPath !== path ||
    report.chainId !== network.id ||
    report.rpcUrl !== network.rpcUrl ||
    !hasSource
  ) {
    throw new Error("No usable Gno source was returned for this package.");
  }
  return { report, status };
}

interface RpcFunction {
  FuncName?: unknown;
  Params?: Array<{ Type?: unknown } | null> | null;
}

export async function checkPublishRegistry(path: string, network: GnoNetworkConfig) {
  if (!path.startsWith("gno.land/r/")) throw new Error("Registry must be a realm.");
  await fetchOnyxStatus(network.rpcUrl, network.id);
  const functions: unknown = JSON.parse(await abciQuery("vm/qfuncs", path, network.rpcUrl));
  const compatible = Array.isArray(functions) && functions.some((fn: RpcFunction | null) => {
    if (fn?.FuncName !== "SubmitAudit" || !Array.isArray(fn.Params)) return false;
    const [context, ...args] = fn.Params;
    const realmType = context?.Type;
    return (
      typeof realmType === "string" &&
      (realmType === "realm" || realmType.startsWith("interface {")) &&
      args.length === SUBMIT_TYPES.length &&
      args.every((param, index) => param?.Type === SUBMIT_TYPES[index])
    );
  });
  if (!compatible) {
    throw new Error("This realm does not expose the RealmScope SubmitAudit function.");
  }
  // A successful read-only render confirms the registry is usable, not just a path in config.
  const rendered = await abciQuery("vm/qrender", path + ":", network.rpcUrl);
  if (!rendered.trim()) throw new Error("The registry returned no live render output.");
}
