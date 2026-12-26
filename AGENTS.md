# Agent instructions

Ribbon on Stellar: a Soroban contract that holds a gift budget in per-person envelopes, and a demo app where an AI agent can only spend through that contract. Testnet only.

## Run the demo

Node 22.12+ is the only requirement. From the project root:

```sh
npm start
```

It installs the app, creates testnet accounts, deploys a new copy of the contract, writes `app/.env`, and starts the API (http://localhost:8787) and the UI (http://localhost:5173). Later runs reuse `app/.env`. `npm run fresh` makes new keys and a new contract, and keeps the old `app/.env` as a backup.

`GEMINI_API_KEY` in `app/.env` is optional and only turns on the agent chat. Ports: set `PORT` (API) and `WEB_PORT` (UI).

## Layout

- `contracts/ribbon/src/lib.rs`: the contract (`#![no_std]`). Every money rule lives here
- `contracts/ribbon/src/test.rs`: host-side unit tests
- `contracts/ribbon/ribbon.wasm`: the built contract that `npm start` deploys
- `app/server`: Express API. `chain.ts` calls the contract, `agent.ts` is the Gemini agent
- `app/web`: React UI
- `start.mjs`, `app/scripts/setup.mjs`: the one-command demo
- `scripts/deploy-testnet.sh`: the same deployment with the Stellar CLI

## Test

```sh
cargo test                          # contract rules, no network
cd app && npm run typecheck && npm run build
```

## Change the contract

Needs Rust 1.84+, `rustup target add wasm32v1-none` and the Stellar CLI. After an edit, rebuild and update the committed file, or `npm start` keeps deploying the old code:

```sh
stellar contract build --optimize=false
cp target/wasm32v1-none/release/ribbon.wasm contracts/ribbon/ribbon.wasm
```

Do not use `cargo build --target wasm32v1-none` instead: `stellar contract build` applies the flags and metadata the network expects. Keep error codes in `lib.rs` and `app/server/chain.ts` in step.

## Rules

- Never commit `app/.env`, its backups or `deployment.env`.
- Do not revoke the live contract linked in `README.md`; use your own from `npm start`.
