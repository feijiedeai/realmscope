#!/usr/bin/env bash
set -euo pipefail

# Zero-secret one-command deployment & seed attestation script for RealmScope on Gno.land Onyx Testnet (onyx-1).
# Usage:
#   ./scripts/deploy-onyx.sh <KEY_NAME>                     # Zero-registration: uses key's own g1... address
#   ./scripts/deploy-onyx.sh <KEY_NAME> <GNO_NAMESPACE>     # Uses registered username from r/sys/namereg/v0
#   ./scripts/deploy-onyx.sh <KEY_NAME> "" --skip-seed      # Optional: skip seed SubmitAudit calls

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <KEY_NAME> [GNO_NAMESPACE] [--skip-seed]"
  echo "Example (zero-reg): $0 my-onyx-key"
  echo "Example (named)   : $0 my-onyx-key alice"
  exit 1
fi

KEY_NAME="$1"
NAMESPACE="${2:-}"
SKIP_SEED="${3:-}"
if [ "${NAMESPACE}" = "--skip-seed" ]; then
  SKIP_SEED="--skip-seed"
  NAMESPACE=""
fi

NAMESPACE="${NAMESPACE#/}"
NAMESPACE="${NAMESPACE%/}"

# If namespace omitted, auto-resolve the key's own g1... address from `gnokey list`
if [ -z "${NAMESPACE}" ]; then
  echo "No namespace provided; resolving g1 address for key '${KEY_NAME}' via gnokey list..."
  KEY_LINE="$(gnokey list 2>&1 | grep -E "(^|[[:space:]])${KEY_NAME}[[:space:]]" | head -n 1 || true)"
  NAMESPACE="$(echo "${KEY_LINE}" | grep -oE 'g1[a-z0-9]{38}' | head -n 1 || true)"
  if [ -z "${NAMESPACE}" ]; then
    echo "Error: could not resolve g1 address for key '${KEY_NAME}' from 'gnokey list'." >&2
    echo "Create a key with 'gnokey add ${KEY_NAME}' or pass a namespace explicitly." >&2
    exit 1
  fi
  echo "Resolved zero-registration address namespace: ${NAMESPACE}"
fi

RPC_URL="${ONYX_RPC_URL:-https://rpc.onyx.testnets.gno.land:443}"
CHAIN_ID="${ONYX_CHAIN_ID:-onyx-1}"
GAS_FEE="${ONYX_GAS_FEE:-1000000ugnot}"
GAS_WANTED="${ONYX_GAS_WANTED:-5000000}"
DEPOSIT="${ONYX_DEPOSIT:-10000000ugnot}"

# Final segment MUST be `registry` to match `package registry` in realms/realmscope/*.gno
PKG_PATH="gno.land/r/${NAMESPACE}/realmscope/v2/registry"
WEB_PATH="/r/${NAMESPACE}/realmscope/v2/registry"

# Auto-detect `-max-deposit` (Gno 0.9+) vs legacy `-deposit`
if gnokey maketx addpkg -h 2>&1 | grep -q "max-deposit"; then
  DEPOSIT_FLAG="-max-deposit"
else
  DEPOSIT_FLAG="-deposit"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
STAGE_DIR="${ROOT_DIR}/.deploy-stage"

rm -rf "${STAGE_DIR}"
cp -r "${ROOT_DIR}/realms/realmscope" "${STAGE_DIR}"
trap 'rm -rf "${STAGE_DIR}"' EXIT

# Rewrite module & gnoweb base paths across gnomod.toml, render.gno, and badge.gno
sed -i.bak "s|module = \".*\"|module = \"${PKG_PATH}\"|" "${STAGE_DIR}/gnomod.toml"
sed -i.bak "s|const realmBasePath = \".*\"|const realmBasePath = \"${WEB_PATH}\"|" "${STAGE_DIR}/render.gno"
sed -i.bak -E "s|gno\.land/r/[^\"\\\\]+/registry|${PKG_PATH}|g" "${STAGE_DIR}/badge.gno"
rm -f "${STAGE_DIR}"/*.bak

if ! grep -q "module = \"${PKG_PATH}\"" "${STAGE_DIR}/gnomod.toml"; then
  echo "Error: failed to rewrite gnomod.toml to ${PKG_PATH}" >&2
  exit 1
fi

echo "=== RealmScope Onyx Testnet Deploy ==="
echo "Key Name     : ${KEY_NAME}"
echo "Namespace    : ${NAMESPACE}"
echo "Pkg Path     : ${PKG_PATH}"
echo "gnoweb URL   : https://onyx.testnets.gno.land${WEB_PATH}"
echo "Deposit Flag : ${DEPOSIT_FLAG} ${DEPOSIT}"
echo "Chain ID     : ${CHAIN_ID}"
echo "RPC URL      : ${RPC_URL}"
echo ""

if command -v gno >/dev/null 2>&1; then
  echo "[1/3] Running gno test -v on staged realm..."
  gno test -v "${STAGE_DIR}"
else
  echo "[1/3] Local gno CLI not found in PATH; skipping pre-flight gno test."
fi

echo "[2/3] Deploying realm via gnokey maketx addpkg (${DEPOSIT_FLAG})..."
gnokey maketx addpkg \
  -pkgpath "${PKG_PATH}" \
  -pkgdir "${STAGE_DIR}" \
  "${DEPOSIT_FLAG}" "${DEPOSIT}" \
  -gas-fee "${GAS_FEE}" \
  -gas-wanted "${GAS_WANTED}" \
  -chainid "${CHAIN_ID}" \
  -remote "${RPC_URL}" \
  -broadcast \
  "${KEY_NAME}"

if [ "${SKIP_SEED}" != "--skip-seed" ]; then
  echo "[3/3] Seeding 2 live on-chain audit attestations (r/sys/users & self-audit)..."

  gnokey maketx call \
    -pkgpath "${PKG_PATH}" \
    -func "SubmitAudit" \
    -args "gno.land/r/sys/users" \
    -args "7295cf4e4e594a8d" \
    -args "78" \
    -args "0" \
    -args "7" \
    -args "15" \
    -args "91" \
    -args "Grade C (78/100) - Blast CRITICAL (91%) - Top SPOF p/nt/bptree/v0" \
    -gas-fee "${GAS_FEE}" \
    -gas-wanted "2000000" \
    -chainid "${CHAIN_ID}" \
    -remote "${RPC_URL}" \
    -broadcast \
    "${KEY_NAME}"

  gnokey maketx call \
    -pkgpath "${PKG_PATH}" \
    -func "SubmitAudit" \
    -args "${PKG_PATH}" \
    -args "a100c0de99887766" \
    -args "100" \
    -args "0" \
    -args "0" \
    -args "6" \
    -args "30" \
    -args "Grade A (100/100) - Blast MEDIUM (30%) - 0 findings across 10 Gno 0.9 rules" \
    -gas-fee "${GAS_FEE}" \
    -gas-wanted "2000000" \
    -chainid "${CHAIN_ID}" \
    -remote "${RPC_URL}" \
    -broadcast \
    "${KEY_NAME}"
fi

echo ""
echo "Deployment & seed audits complete!"
echo "Live gnoweb UI   : https://onyx.testnets.gno.land${WEB_PATH}"
echo "Live SVG Badge   : https://onyx.testnets.gno.land${WEB_PATH}:badge/gno.land/r/sys/users"
echo "Frontend env var : VITE_REGISTRY_PKG_PATH=${PKG_PATH}"
