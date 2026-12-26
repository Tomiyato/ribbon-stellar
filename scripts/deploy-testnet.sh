#!/usr/bin/env bash
# Deploys a fresh Ribbon demo on Stellar testnet: test USDC, contract, gift list with envelopes.
# Needs: stellar CLI >= 30, funded testnet identities owner/agent/shop (stellar keys generate <name> --network testnet --fund).
set -euo pipefail
N=testnet
USD=10000000  # 7 decimals
cd "$(dirname "$0")/.."

stellar keys generate usdc-issuer --network $N --fund >/dev/null 2>&1 || true
ISSUER=$(stellar keys address usdc-issuer)
OWNER=$(stellar keys address owner); AGENT=$(stellar keys address agent); SHOP=$(stellar keys address shop)
ASSET="USDC:$ISSUER"

# Wrap the classic asset as a Soroban token (ignore "already exists" on reruns)
stellar contract asset deploy --asset "$ASSET" --source owner --network $N >/dev/null 2>&1 || true
TOK=$(stellar contract id asset --asset "$ASSET" --network $N)

# Owner and shop need a trustline, then the issuer pays out test USDC
for who in owner shop; do
  stellar tx new change-trust --line "$ASSET" --source $who --network $N >/dev/null 2>&1 || true
done
stellar tx new payment --destination "$OWNER" --asset "$ASSET" --amount $((1000*USD)) --source usdc-issuer --network $N >/dev/null

stellar contract build --optimize=false >/dev/null 2>&1
ID=$(stellar contract deploy --wasm target/wasm32v1-none/release/ribbon.wasm --source owner --network $N 2>/dev/null | tail -1)
call(){ stellar contract invoke --id "$ID" --source "$1" --network $N -- "${@:2}" >/dev/null; }
EXP=$(( $(date +%s) + 25*24*3600 ))
call owner init --owner "$OWNER" --agent "$AGENT" --token "$TOK" --ask_over $((45*USD)) --expires_at $EXP
call owner add_merchant --merchant "$SHOP"  # the only address the agent may pay
for p in "mom:60" "dad:50" "leo:30" "sam:30" "santa:30"; do
  call owner add_person --person "${p%%:*}" --limit $((${p##*:}*USD))
done
printf 'RIBBON_CONTRACT=%s\nUSDC_TOKEN=%s\nOWNER=%s\nAGENT=%s\nSHOP=%s\n' "$ID" "$TOK" "$OWNER" "$AGENT" "$SHOP" > deployment.env
echo "Deployed: $ID"; cat deployment.env
