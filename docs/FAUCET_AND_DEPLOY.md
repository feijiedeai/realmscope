# Zero-Cost Onyx Testnet Faucet, Deployment & Frontend Hosting Guide

> **Security Note:** Never commit, paste, or hardcode private keys, mnemonics, or keystore passphrases in scripts or repositories. Always use `gnokey`'s encrypted local keystore or the Adena browser wallet.

## 1. Network Parameters (`onyx-1`)

| Parameter | Value |
| :--- | :--- |
| **Network** | Gno.land Onyx Testnet |
| **Chain ID** | `onyx-1` |
| **RPC Endpoint** | `https://rpc.onyx.testnets.gno.land:443` |
| **Verified gnoweb Host** | `https://onyx.testnets.gno.land` |
| **Faucet Hub** | `https://faucet.gno.land` |
| **Explorer** | `https://gnoscan.io` |

## 2. Create a Local Testnet Key (One-Time)

```bash
gnokey add my-onyx-key
gnokey list
```

Copy your `g1...` address from the output (store your recovery phrase offline).

## 3. Claim Free Test `ugnot` from the Official Faucet

1. Open **https://faucet.gno.land** in your browser.
2. Select **Onyx (`onyx-1`)**.
3. Paste your `g1...` address and click **Request Drip**.
4. Verify your balance via CLI:

```bash
gnokey query bank/balances/<YOUR_G1_ADDRESS> \
  --remote https://rpc.onyx.testnets.gno.land:443
```

## 4. One-Command Deploy + Live Seed Audits

Because `realms/realmscope/*.gno` declares `package registry`, the deployment scripts align the target module path to `gno.land/r/<namespace>/realmscope/registry` (matching `package registry` so `gnovm addpkg` succeeds cleanly and third-party realms can `import "gno.land/r/<namespace>/realmscope/registry"` and call `registry.RenderBadgeSVG(...)`).

You have **two deployment modes**:

### Option A (Fastest · Zero Registration): Deploy directly under your wallet's own `g1...` address
Onyx-1 natively allows any funded address to deploy under `gno.land/r/<your_g1_address>/...` with zero username registration! Simply omit the namespace argument and the script resolves your `g1...` address automatically from `gnokey list`:

```powershell
# Windows PowerShell
.\scripts\deploy-onyx.ps1 -KeyName "my-onyx-key"
```

```bash
# Linux / macOS / WSL
chmod +x ./scripts/deploy-onyx.sh
./scripts/deploy-onyx.sh my-onyx-key
```

### Option B (Custom Username): Deploy under a registered `r/sys/namereg/v0` username
If you have already registered a username on Onyx-1 via `r/sys/namereg/v0` (e.g., `alice`), pass it explicitly:

```powershell
# Windows PowerShell
.\scripts\deploy-onyx.ps1 -KeyName "my-onyx-key" -Namespace "alice"
```

```bash
# Linux / macOS / WSL
./scripts/deploy-onyx.sh my-onyx-key alice
```

What the script does automatically:
1. Resolves `<namespace>` (explicitly supplied or auto-parsed `g1...` address from `gnokey list`).
2. Copies `realms/realmscope` into a temporary `.deploy-stage` folder inside the workspace.
3. Rewrites `gno.land/r/<namespace>/realmscope/registry` consistently across `gnomod.toml`, `render.gno` (`realmBasePath`), and `badge.gno` (`RenderBadgeEmbedSnippet`).
4. Auto-detects `-max-deposit` (Gno 0.9+) vs legacy `-deposit` from `gnokey maketx addpkg -h`.
5. Runs `gno test -v` (when `gno` is installed) before broadcasting.
6. Calls `gnokey maketx addpkg` to deploy on `onyx-1` (prompts interactively for your keystore passphrase).
7. Broadcasts **2 live `SubmitAudit` seed attestations** (`gno.land/r/sys/users` + self-audit of your deployed RealmScope registry) so judges immediately see real audit rows and live rendered SVG badges when visiting `https://onyx.testnets.gno.land/r/<namespace>/realmscope/registry`.
8. Cleans up `.deploy-stage` automatically.

## 5. Verify Live `gnoweb` & Bind Hosted Frontend (Vercel)

1. Open your deployed realm directly in any browser:
   - `https://onyx.testnets.gno.land/r/<namespace>/realmscope/registry`
   - `https://onyx.testnets.gno.land/r/<namespace>/realmscope/registry:badge/gno.land/r/sys/users`
2. Deploy the web workbench to Vercel in one click (configured by `vercel.json`):
   - Import your GitHub repository in Vercel.
   - Set environment variable:
     ```text
     VITE_REGISTRY_PKG_PATH=gno.land/r/<namespace>/realmscope/registry
     ```
   - Click **Deploy**.
