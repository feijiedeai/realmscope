export interface OnyxStatus {
  network: string;
  moniker: string;
  latestBlockHeight: string;
  latestBlockTime: string;
}

export interface RealmFile {
  name: string;
  path: string;
  content: string;
  lineCount: number;
}

export interface FetchedRealm {
  pkgPath: string;
  rpcUrl: string;
  chainId: string;
  files: RealmFile[];
  renderOutput?: string;
}

export type GnoNetworkId = "onyx-1" | "gnoland-1";

export interface GnoNetworkConfig {
  id: GnoNetworkId;
  name: string;
  shortLabel: string;
  rpcUrl: string;
  gnowebUrl: string;
  gpasUrl: string;
  defaultRegistryPkgPath: string;
}

export const DEFAULT_ONYX_RPC = "https://rpc.onyx.testnets.gno.land";
export const DEFAULT_ONYX_GNOWEB_URL = "https://onyx.testnets.gno.land";
export const DEFAULT_MAINNET_RPC = "https://rpc.gno.land";
export const DEFAULT_MAINNET_GNOWEB_URL = "https://gno.land";

export const GNO_NETWORKS: Record<GnoNetworkId, GnoNetworkConfig> = {
  "onyx-1": {
    id: "onyx-1",
    name: "Onyx Testnet",
    shortLabel: "Onyx-1",
    rpcUrl: DEFAULT_ONYX_RPC,
    gnowebUrl: DEFAULT_ONYX_GNOWEB_URL,
    gpasUrl: "https://gpas.onyx.testnets.gno.land",
    defaultRegistryPkgPath:
      "gno.land/r/nym-realmscope001/realmscope/v2/registry",
  },
  "gnoland-1": {
    id: "gnoland-1",
    name: "Gno Mainnet",
    shortLabel: "Mainnet (gnoland-1)",
    rpcUrl: DEFAULT_MAINNET_RPC,
    gnowebUrl: DEFAULT_MAINNET_GNOWEB_URL,
    gpasUrl: "https://gpas.gno.land",
    defaultRegistryPkgPath:
      "gno.land/r/g1ajqkeys2r6xk2xjhycdla2a5chhkjymjlr37ss/realmscope/v2/registry",
  },
};

export function inferChainIdFromRpc(rpcUrl: string): string {
  const lower = rpcUrl.toLowerCase();
  if (lower.includes("rpc.gno.land") && !lower.includes("testnets")) {
    return "gnoland-1";
  }
  return "onyx-1";
}

export function resolveNetworkConfig(
  network?: GnoNetworkId,
  rpcUrl?: string
): GnoNetworkConfig {
  if (network && GNO_NETWORKS[network]) {
    const base = GNO_NETWORKS[network];
    return rpcUrl ? { ...base, rpcUrl } : base;
  }
  if (rpcUrl) {
    const inferred = inferChainIdFromRpc(rpcUrl) as GnoNetworkId;
    return { ...GNO_NETWORKS[inferred], rpcUrl };
  }
  return GNO_NETWORKS["onyx-1"];
}

function utf8ToBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  if (!b64) return "";
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function normalizePkgPath(input: string): string {
  let clean = input.trim().replace(/^https?:\/\/[^/]+\//, "");
  clean = clean.replace(/^\/+/, "").replace(/\/+$/, "");
  if (clean.startsWith("r/") || clean.startsWith("p/")) {
    clean = `gno.land/${clean}`;
  }
  return clean;
}

async function fetchWithRetry(
  url: string,
  init?: RequestInit,
  attempts = 3
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      lastErr = err;
      if (i + 1 < attempts) {
        await new Promise((r) => setTimeout(r, 600 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

export async function abciQuery(
  path: string,
  data: string,
  rpcUrl: string = DEFAULT_ONYX_RPC
): Promise<string> {
  const response = await fetchWithRetry(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "abci_query",
      params: {
        path,
        data: utf8ToBase64(data),
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`RPC HTTP ${response.status} from ${rpcUrl}`);
  }

  const json = (await response.json()) as {
    error?: { message?: string; data?: string };
    result?: {
      response?: {
        ResponseBase?: {
          Error?: { "@type"?: string } | null;
          Data?: string | null;
          Log?: string;
        };
      };
    };
  };

  if (json.error) {
    throw new Error(
      `RPC error: ${json.error.message ?? "unknown"} (${json.error.data ?? ""})`
    );
  }

  const base = json.result?.response?.ResponseBase;
  if (!base) {
    throw new Error("Malformed ABCI query response");
  }
  if (base.Error) {
    throw new Error(base.Log || `ABCI query error on ${path} (${data})`);
  }
  return base64ToUtf8(base.Data ?? "");
}

export async function fetchOnyxStatus(
  rpcUrl: string = DEFAULT_ONYX_RPC,
  expectedNetwork?: GnoNetworkId
): Promise<OnyxStatus> {
  const url = rpcUrl.replace(/\/+$/, "") + "/status";
  const res = await fetchWithRetry(url);
  if (!res.ok) {
    throw new Error(`Status HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    result?: {
      node_info?: { network?: string; moniker?: string };
      sync_info?: { latest_block_height?: string; latest_block_time?: string };
    };
  };
  const reportedNetwork = json.result?.node_info?.network;
  if (expectedNetwork && reportedNetwork !== expectedNetwork) {
    throw new Error("RPC did not confirm the expected network: " + expectedNetwork);
  }
  return {
    network: reportedNetwork ?? inferChainIdFromRpc(rpcUrl),
    moniker: json.result?.node_info?.moniker ?? "unknown",
    latestBlockHeight: json.result?.sync_info?.latest_block_height ?? "0",
    latestBlockTime: json.result?.sync_info?.latest_block_time ?? "",
  };
}

export async function listRealmFiles(
  pkgPath: string,
  rpcUrl: string = DEFAULT_ONYX_RPC
): Promise<string[]> {
  const normalized = normalizePkgPath(pkgPath);
  const raw = await abciQuery("vm/qfile", normalized, rpcUrl);
  return raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function fetchRealmFile(
  pkgPath: string,
  fileName: string,
  rpcUrl: string = DEFAULT_ONYX_RPC
): Promise<RealmFile> {
  const normalized = normalizePkgPath(pkgPath);
  const fullPath = `${normalized}/${fileName}`;
  const content = await abciQuery("vm/qfile", fullPath, rpcUrl);
  return {
    name: fileName,
    path: fullPath,
    content,
    lineCount: content ? content.split(/\r?\n/).length : 0,
  };
}

export async function fetchRealmRender(
  pkgPath: string,
  renderPath: string = "",
  rpcUrl: string = DEFAULT_ONYX_RPC
): Promise<string | undefined> {
  const normalized = normalizePkgPath(pkgPath);
  try {
    return await abciQuery("vm/qrender", `${normalized}:${renderPath}`, rpcUrl);
  } catch {
    return undefined;
  }
}

export async function fetchRealmSource(
  pkgPath: string,
  rpcUrl: string = DEFAULT_ONYX_RPC
): Promise<FetchedRealm> {
  const normalized = normalizePkgPath(pkgPath);
  const fileNames = await listRealmFiles(normalized, rpcUrl);
  const targetFiles = fileNames.filter(
    (name) =>
      name.endsWith(".gno") ||
      name === "gnomod.toml" ||
      name === "gno.mod" ||
      name === "README.md"
  );

  const files = await Promise.all(
    targetFiles.map((name) => fetchRealmFile(normalized, name, rpcUrl))
  );

  let renderOutput: string | undefined;
  if (normalized.includes("/r/")) {
    renderOutput = await fetchRealmRender(normalized, "", rpcUrl);
  }

  return {
    pkgPath: normalized,
    rpcUrl,
    chainId: inferChainIdFromRpc(rpcUrl),
    files,
    renderOutput,
  };
}
