import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import readline from "node:readline";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(__dirname, "../dist/index.js");

/**
 * Deterministic in-process mock Onyx JSON-RPC server (supports vm/qfile & vm/qrender)
 * so MCP stdio tests never flake on external network/DNS in CI or local runs.
 */
async function startMockOnyxRpc() {
  const filesByPath = {
    "gno.land/r/demo/hub": "gnomod.toml\nhub.gno\nhub_test.gno\n",
    "gno.land/r/demo/hub/gnomod.toml": 'module = "gno.land/r/demo/hub"\ngno = "0.9"\n',
    "gno.land/r/demo/hub/hub.gno": `package hub
import (
  "chain/runtime"
  "gno.land/p/nt/ufmt/v0"
  "gno.land/r/sys/users"
)
func Ping(cur realm) string {
  _ = cur.Previous().Address()
  _ = runtime.ChainHeight()
  return ufmt.Sprintf("ok:%v", users.IsNameTaken("a"))
}
func Render(_ string) string { return "# Hub" }
`,
    "gno.land/r/demo/hub/hub_test.gno": `package hub
import "testing"
func TestPing(t *testing.T) {}
`,
    "gno.land/r/sys/users": "users.gno\n",
    "gno.land/r/sys/users/users.gno": `package users
import "gno.land/p/nt/ufmt/v0"
func IsNameTaken(n string) bool { _ = ufmt.Sprintf("%s", n); return false }
`,
    "gno.land/p/nt/ufmt/v0": "ufmt.gno\n",
    "gno.land/p/nt/ufmt/v0/ufmt.gno": `package ufmt
func Sprintf(f string, args ...any) string { return f }
`,
  };

  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const rpc = JSON.parse(body);
        const queryPath = rpc.params?.path;
        const decodedData = Buffer.from(rpc.params?.data ?? "", "base64").toString("utf8");

        if (queryPath === "vm/qfile" && Object.prototype.hasOwnProperty.call(filesByPath, decodedData)) {
          const payload = Buffer.from(filesByPath[decodedData], "utf8").toString("base64");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { response: { ResponseBase: { Data: payload } } } }));
          return;
        }
        if (queryPath === "vm/qrender") {
          const payload = Buffer.from("# Hub Render", "utf8").toString("base64");
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { response: { ResponseBase: { Data: payload } } } }));
          return;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: { response: { ResponseBase: { Error: { "@type": "/tm.Error" }, Log: `not found: ${decodedData}` } } },
          })
        );
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  return {
    rpcUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function startMcpStdioClient() {
  const proc = spawn(process.execPath, [SERVER_ENTRY], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const pending = new Map();
  let stderrBuf = "";

  const rl = readline.createInterface({ input: proc.stdout });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve } = pending.get(msg.id);
        pending.delete(msg.id);
        resolve(msg);
      }
    } catch {
      // Ignore non-JSON log lines
    }
  });

  proc.stderr.on("data", (chunk) => {
    stderrBuf += chunk.toString();
  });

  function send(payload) {
    proc.stdin.write(JSON.stringify(payload) + "\n");
  }

  function request(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for MCP response to ${method}. stderr=${stderrBuf}`));
      }, 15000);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      send({ jsonrpc: "2.0", id, method, params });
    });
  }

  async function close() {
    rl.close();
    proc.stdin.end();
    proc.kill();
  }

  return { send, request, close };
}

test("MCP stdio server lists all 5 tools, computes valid Blast Radius, and rejects ghost nodes", async () => {
  const mockRpc = await startMockOnyxRpc();
  const client = startMcpStdioClient();

  try {
    // 1. MCP Handshake
    const initRes = await client.request(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "realmscope-smoke-test", version: "1.0.0" },
    });
    assert.ok(initRes.result, `initialize failed: ${JSON.stringify(initRes)}`);
    assert.equal(initRes.result.serverInfo.name, "realmscope-mcp");

    client.send({ jsonrpc: "2.0", method: "notifications/initialized" });

    // 2. Verify tools/list exposes all 5 expected tools
    const listRes = await client.request(2, "tools/list", {});
    assert.ok(listRes.result?.tools, `tools/list failed: ${JSON.stringify(listRes)}`);
    const toolNames = listRes.result.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, [
      "build_dependency_graph",
      "compute_blast_radius",
      "inspect_onyx_file",
      "prepare_audit_txlink",
      "scan_onyx_realm",
    ]);

    // 3. Valid focusNodePath returns accurate downstream Blast Radius (ufmt impacts users + hub)
    const validRes = await client.request(3, "tools/call", {
      name: "compute_blast_radius",
      arguments: {
        rootPkgPath: "gno.land/r/demo/hub",
        focusNodePath: "gno.land/p/nt/ufmt/v0",
        rpcUrl: mockRpc.rpcUrl,
        maxDepth: 2,
      },
    });
    assert.notEqual(validRes.result.isError, true, `Unexpected error: ${JSON.stringify(validRes)}`);
    const validPayload = JSON.parse(validRes.result.content[0].text);
    assert.equal(validPayload.focusNode, "gno.land/p/nt/ufmt/v0");
    assert.equal(validPayload.impact.blastRadiusCount, 2);
    assert.deepEqual(validPayload.impact.transitiveDownstream, [
      "gno.land/r/demo/hub",
      "gno.land/r/sys/users",
    ]);

    // 4. Ghost focusNodePath MUST return isError: true with availableNodes
    const ghostRes = await client.request(4, "tools/call", {
      name: "compute_blast_radius",
      arguments: {
        rootPkgPath: "gno.land/r/demo/hub",
        focusNodePath: "gno.land/r/ghost/nonexistent",
        rpcUrl: mockRpc.rpcUrl,
        maxDepth: 2,
      },
    });
    assert.equal(ghostRes.result.isError, true, "Ghost focusNodePath must return isError: true");
    const ghostPayload = JSON.parse(ghostRes.result.content[0].text);
    assert.match(ghostPayload.error, /not found/i);
    assert.equal(ghostPayload.focusNode, "gno.land/r/ghost/nonexistent");
    assert.deepEqual(ghostPayload.availableNodes, [
      "chain/runtime",
      "gno.land/p/nt/ufmt/v0",
      "gno.land/r/demo/hub",
      "gno.land/r/sys/users",
    ]);
  } finally {
    await client.close();
    await mockRpc.close();
  }
});
