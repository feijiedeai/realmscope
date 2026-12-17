"""Offline browser smoke/regression against the actual Pages-style dist/ build.

From the repo root: pnpm --filter @realmscope/analyzer build
Set VITE_REGISTRY_PKG_PATH=gno.land/r/nym-realmscope001/realmscope/v2/registry
Run: pnpm --filter @realmscope/web exec vite build --base=./
Then: python -B apps/web/tests/provenance_playwright.py
Requires Python Playwright and an installed Edge; no wallet, web server, RPC access
or Playwright-managed browser download is used. All page requests are intercepted.
"""
from base64 import b64decode, b64encode
from pathlib import Path
from urllib.parse import urlsplit
import json

from playwright.sync_api import expect, sync_playwright


ONYX = "onyx-1"
MAINNET = "gnoland-1"
RPC_HOSTS = {"rpc.onyx.testnets.gno.land": ONYX, "rpc.gno.land": MAINNET}
REG_ONYX = "gno.land/r/nym-realmscope001/realmscope/v2/registry"
REG_MAINNET = "gno.land/r/g1ajqkeys2r6xk2xjhycdla2a5chhkjymjlr37ss/realmscope/v2/registry"
REG_CUSTOM = "gno.land/r/demo/review_registry"
WRONG_NAMESPACE = "gno.land/r/other/realmscope/v2/registry"
USERS = "gno.land/r/sys/users"
GOV = "gno.land/r/gov/dao"
GNO_SOURCE = 'package demo\nfunc Render(path string) string { return "fixture" }\n'
SUBMIT_TYPES = ["interface {...}", "string", "string", "int", "int", "int", "int", "int", "string"]
ABI = [{"FuncName": "SubmitAudit", "Params": [{"Type": arg} for arg in SUBMIT_TYPES]}]
SITE = "https://judge.test/realmscope/"
CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
}
DIST = (Path(__file__).resolve().parents[1] / "dist").resolve()


class LocalNetwork:
    def __init__(self):
        self.state = {ONYX: ONYX, MAINNET: MAINNET}
        self.sources = {(ONYX, USERS): GNO_SOURCE}
        self.registries = {(ONYX, REG_ONYX): ABI}
        self.missing_registry_render = set()
        self.status_errors = set()
        self.pending = {}
        self.hold = set()
        self.calls = []

    @staticmethod
    def abci(route, value="", error=None):
        response = {"Data": b64encode(value.encode()).decode()}
        if error:
            response.update(Error={"@type": "/vm.Error"}, Log=error)
        route.fulfill(
            json={"result": {"response": {"ResponseBase": response}}},
            headers=CORS,
        )

    def reply_rpc(self, route, chain, kind, value):
        pkg, _, _ = value.partition(":")
        if kind == "vm/qfuncs" and (chain, value) in self.registries:
            self.abci(route, json.dumps(self.registries[(chain, value)]))
        elif kind == "vm/qrender" and (
            (chain, pkg) in self.sources or (chain, pkg) in self.registries
        ):
            reply = "" if (chain, pkg) in self.missing_registry_render else "fixture: " + pkg
            self.abci(route, reply)
        elif kind == "vm/qfile" and (chain, value) in self.sources:
            self.abci(route, "main.gno" if self.sources[(chain, value)] else "")
        elif kind == "vm/qfile" and value.endswith("/main.gno") and (
            chain, value.removesuffix("/main.gno")
        ) in self.sources:
            self.abci(route, self.sources[(chain, value.removesuffix("/main.gno"))])
        else:
            self.abci(route, error="package not found")

    def release(self, key):
        route = self.pending.pop(key)
        self.hold.remove(key)
        self.reply_rpc(route, *key)

    def respond(self, route):
        request = route.request
        url = urlsplit(request.url)
        if url.hostname == "judge.test" and url.path.startswith("/realmscope/"):
            local = (DIST / (url.path.removeprefix("/realmscope/") or "index.html")).resolve()
            if local.is_relative_to(DIST) and local.is_file():
                route.fulfill(path=local)
            else:
                route.fulfill(status=404)
            return

        chain = RPC_HOSTS.get(url.hostname)
        if not chain:
            route.abort("internetdisconnected")
        elif request.method == "OPTIONS":
            route.fulfill(status=204, headers=CORS)
        elif url.path == "/status":
            if chain in self.status_errors:
                route.fulfill(status=503, headers=CORS)
            else:
                route.fulfill(json={"result": {
                    "node_info": {"network": self.state[chain]},
                    "sync_info": {"latest_block_height": "512"},
                }}, headers=CORS)
        elif url.path == "/" and request.method == "POST":
            data = json.loads(request.post_data)
            assert data["method"] == "abci_query"
            args = data["params"]
            key = (chain, args["path"], b64decode(args["data"]).decode())
            self.calls.append(key)
            if key in self.hold:
                self.pending[key] = route
            else:
                self.reply_rpc(route, *key)
        else:
            route.abort("internetdisconnected")


def scan(page, path):
    box = page.get_by_role("textbox", name="Package path to audit")
    box.fill(path)
    box.press("Enter")


def await_held(page, mock, key):
    # Pump Playwright events until this specific mock RPC has been intercepted.
    for _ in range(60):
        if key in mock.pending:
            return
        page.wait_for_timeout(25)
    raise AssertionError(f"Expected deferred RPC was never requested: {key}")


def rpc_matches(request, kind, data):
    if request.method != "POST" or not request.post_data:
        return False
    params = json.loads(request.post_data)["params"]
    return params["path"] == kind and b64decode(params["data"]).decode() == data


def after_paint(page):
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")


def run():
    assert (DIST / "index.html").is_file(), "Build the Pages-style dist first."
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True, args=[
            "--disable-background-networking", "--disable-component-update", "--disable-extensions"
        ])
        ctx = browser.new_context(viewport={"width": 1280, "height": 850}, service_workers="block")
        mock = LocalNetwork()
        ctx.route("**/*", mock.respond)
        ctx.add_init_script("""
            window.testWallet = { chainId: "gnoland-1", sends: [], waitForAccount: false };
            window.adena = {
                AddEstablish: async () => ({ status: "success" }),
                GetAccount: async () => {
                    if (window.testWallet.waitForAccount) {
                        await new Promise((resolve) => { window.testWallet.resume = resolve; });
                    }
                    return {
                        status: "success",
                        data: { chainId: window.testWallet.chainId, address: "synthetic-fixture" },
                    };
                },
                DoContract: async (request) => {
                    window.testWallet.sends.push(request);
                    return { status: "success", data: { hash: "MOCK_ONLY" } };
                },
            };
        """)
        page = ctx.new_page()
        failures = []
        page.on("pageerror", lambda err: failures.append(str(err)))
        page.goto(SITE, wait_until="domcontentloaded")
        source = page.get_by_test_id("report-provenance")
        registry = page.get_by_test_id("registry-status")
        publish = page.get_by_test_id("open-attest-btn")
        dialog = page.get_by_role("dialog")
        expect(source).to_have_text("Live RPC verified · onyx-1")
        expect(registry).to_have_text("Registry verified on onyx-1")
        expect(publish).to_be_enabled()
        assert page.locator('meta[name="gnoconnect:rpc"]').get_attribute("content") == \
            "https://rpc.onyx.testnets.gno.land"
        publish.click()
        expect(dialog.get_by_text(REG_ONYX, exact=True)).to_be_visible()
        assert dialog.get_by_role("link", name="Open Onyx Testnet gnoweb TxLink").get_attribute(
            "href"
        ).startswith("https://onyx.testnets.gno.land/r/nym-realmscope001/")
        expect(dialog.locator("pre")).to_contain_text("--chainid onyx-1")
        sign = dialog.get_by_role("button", name="Sign & Submit via Adena Wallet")
        sign.click()
        expect(dialog.get_by_text("Switch Adena to onyx-1", exact=False)).to_be_visible()
        assert page.evaluate("window.testWallet.sends.length") == 0
        page.evaluate("window.testWallet.chainId = 'onyx-1'")
        sign.click()
        expect(dialog.get_by_text("Broadcasted! Tx Hash: MOCK_ONLY")).to_be_visible()
        request = page.evaluate("window.testWallet.sends[0]")
        assert request["networkInfo"] == {"chainId": ONYX, "rpcUrl": "https://rpc.onyx.testnets.gno.land"}
        assert request["messages"][0]["value"]["pkg_path"] == REG_ONYX
        assert request["messages"][0]["value"]["args"][0] == USERS
        dialog.get_by_role("button", name="Close modal").click()
        print("PASS live Onyx report + registry, correct link/CLI, wrong wallet blocked, mock-only trigger")

        publish.click()
        page.evaluate("window.testWallet.waitForAccount = true")
        dialog.get_by_role("button", name="Sign & Submit via Adena Wallet").click()
        page.wait_for_function("typeof window.testWallet.resume === 'function'")
        dialog.get_by_role("button", name="Close modal").click()
        page.evaluate("window.testWallet.resume(); window.testWallet.waitForAccount = false")
        expect(dialog).to_have_count(0)
        assert page.evaluate("window.testWallet.sends.length") == 1
        print("PASS closed dialog cannot sign after pending wallet response")

        page.get_by_test_id("sample-realmscope").click()
        expect(source).to_have_text("Sample preview · onyx-1")
        expect(publish).to_be_disabled()
        expect(page.get_by_role("button", name="Copy RenderBadgeSVG()")).to_be_disabled()
        page.get_by_test_id("tab-gnoweb").click()
        expect(page.get_by_text("Sample render (not live)", exact=False)).to_be_visible()
        assert page.get_by_role("link", name="gnoweb", exact=True).count() == 0
        scan(page, REG_ONYX)
        expect(source).to_have_text("Sample preview · onyx-1")
        expect(page.get_by_text("Unverified live source: package not found")).to_be_visible()
        expect(publish).to_be_disabled()
        expect(page.get_by_test_id("gpao-pending-banner")).to_have_count(0)
        scan(page, WRONG_NAMESPACE)
        expect(source).to_have_text("Unverified")
        expect(page.get_by_text("No report available", exact=False)).to_be_visible()
        print("PASS explicit Onyx sample and exact-path fallback are previews, no suffix impostor")

        # A successful old Onyx request must not reappear after switching to Mainnet.
        late = (ONYX, "vm/qfile", GOV)
        mock.sources[(ONYX, GOV)] = GNO_SOURCE
        mock.hold.add(late)
        scan(page, GOV)
        await_held(page, mock, late)
        page.get_by_test_id("net-switch-mainnet").click()
        expect(page.get_by_test_id("active-network-badge")).to_have_text(MAINNET)
        expect(publish).to_be_disabled()
        expect(page.get_by_text("No report available", exact=False)).to_be_visible()
        with page.expect_request_finished(lambda req: rpc_matches(req, "vm/qrender", GOV + ":")):
            mock.release(late)
        after_paint(page)
        expect(source).to_have_text("Unverified")
        assert page.locator('meta[name="gnoconnect:chainid"]').get_attribute("content") == MAINNET
        assert page.locator('meta[name="gnoconnect:txdomains"]').get_attribute("content") == "auto,gno.land"
        expect(page.get_by_test_id("sample-realmscope")).to_have_count(0)
        scan(page, REG_MAINNET)
        expect(source).to_have_text("Unverified")
        expect(page.get_by_text("No report available", exact=False)).to_be_visible()
        expect(publish).to_be_disabled()
        scan(page, REG_ONYX)
        expect(source).to_have_text("Unverified")
        expect(page.get_by_role("img", name="RealmScope", exact=False)).to_have_count(0)
        print("PASS network switch clears report/attestation/metadata; no Mainnet Onyx fallback")

        mock.sources[(MAINNET, USERS)] = GNO_SOURCE
        scan(page, USERS)
        expect(source).to_have_text("Live RPC verified · gnoland-1")
        expect(registry).to_contain_text("Registry unverified on gnoland-1")
        expect(publish).to_be_disabled()
        registry.click()
        registry_input = page.get_by_role("textbox", name="Target Registry Realm Path (gnoland-1)")
        mock.registries[(MAINNET, REG_CUSTOM)] = [{"FuncName": "SubmitAudit", "Params": []}]
        registry_input.fill(REG_CUSTOM)
        expect(registry).to_contain_text("does not expose")
        expect(publish).to_be_disabled()
        mock.registries[(MAINNET, REG_CUSTOM)] = ABI
        mock.missing_registry_render.add((MAINNET, REG_CUSTOM))
        page.get_by_role("button", name="Recheck registry").click()
        expect(registry).to_contain_text("no live render")
        expect(publish).to_be_disabled()
        mock.missing_registry_render.clear()
        page.get_by_role("button", name="Recheck registry").click()
        expect(registry).to_have_text("Registry verified on gnoland-1")
        expect(publish).to_be_enabled()
        publish.click()
        expect(dialog.locator("pre")).to_contain_text("--chainid gnoland-1")
        assert dialog.get_by_role("link", name="Open Gno Mainnet gnoweb TxLink").get_attribute(
            "href"
        ).startswith("https://gno.land/r/demo/review_registry")
        dialog.get_by_role("button", name="Close modal").click()
        path_box = page.get_by_role("textbox", name="Package path to audit")
        path_box.fill(GOV)
        expect(publish).to_be_disabled()
        path_box.fill(USERS)
        expect(publish).to_be_enabled()
        late_registry = REG_CUSTOM + "_slow"
        late_check = (MAINNET, "vm/qfuncs", late_registry)
        mock.registries[(MAINNET, late_registry)] = ABI
        mock.hold.add(late_check)
        registry_input.fill(late_registry)
        await_held(page, mock, late_check)
        registry_input.fill(WRONG_NAMESPACE)
        expect(registry).to_contain_text("Registry unverified")
        with page.expect_request_finished(lambda req: rpc_matches(req, "vm/qrender", late_registry + ":")):
            mock.release(late_check)
        after_paint(page)
        expect(registry).to_contain_text("Registry unverified")
        expect(publish).to_be_disabled()
        registry_input.fill(REG_CUSTOM)
        expect(publish).to_be_enabled()
        print("PASS live Mainnet audit needs a compatible deployed Mainnet registry; stale registry discarded")

        # A late same-network scan must not overwrite a user's newer local-demo selection.
        late = (MAINNET, "vm/qfile", GOV)
        mock.sources[(MAINNET, GOV)] = GNO_SOURCE
        mock.hold.add(late)
        scan(page, GOV)
        await_held(page, mock, late)
        page.get_by_test_id("sample-vulnerable").click()
        expect(source).to_have_text("Sample preview · local demo")
        with page.expect_request_finished(lambda req: rpc_matches(req, "vm/qrender", GOV + ":")):
            mock.release(late)
        after_paint(page)
        expect(source).to_have_text("Sample preview · local demo")
        expect(publish).to_be_disabled()
        print("PASS late same-network refresh cannot re-authorize a selected sample")

        mock.sources[(MAINNET, USERS)] = ""
        scan(page, USERS)
        expect(source).to_have_text("Unverified")
        expect(page.get_by_text("No usable Gno source", exact=False)).to_be_visible()
        mock.sources[(MAINNET, USERS)] = GNO_SOURCE
        for wrong_chain in (None, ONYX):
            mock.state[MAINNET] = wrong_chain
            scan(page, USERS)
            expect(source).to_have_text("Unverified")
            expect(page.get_by_text("RPC did not confirm", exact=False)).to_be_visible()
            expect(publish).to_be_disabled()
        mock.state[MAINNET] = MAINNET
        mock.status_errors.add(MAINNET)
        scan(page, USERS)
        expect(source).to_have_text("Unverified")
        expect(page.get_by_text("Status HTTP 503", exact=False)).to_be_visible()
        expect(publish).to_be_disabled()
        scan(page, "https://onyx.testnets.gno.land/r/sys/users")
        expect(page.get_by_text("a gnoweb URL for the selected network", exact=False)).to_be_visible()
        print("PASS empty response, missing/wrong network identity, HTTP failure, and wrong-chain URL fail closed")
        assert not failures, failures
        browser.close()


if __name__ == "__main__":
    run()
