# Ribbon on Stellar 🎀

**An AI gift shopper that physically cannot overspend.**

You split a budget into per-person envelopes and give an AI agent its own key. The agent can only call one function, `spend`. A Soroban smart contract holds the money and enforces every limit, so even a hijacked agent, a prompt injection or a compromised server cannot move more than you allowed.

Built for **Stellar Hacks: Full Orbit**. All code in this repository was written during the submission period (14–29 December 2026). The idea is a rewrite for Stellar of the envelope policy from the author's earlier PayPal hackathon prototype; no code was carried over.

## Why this matters

AI agents that pay need limits that do not depend on the model behaving. Today those limits usually live in application code, which is exactly what an attacker targets. On Stellar the limit is part of the account itself: the agent's key has no authority beyond what the contract allows.

## Who it is for

* **People who want an AI agent to shop for them** but will not hand it a card or a wallet: families with a gift list, or anyone with a fixed budget per person.
* **Developers building agents that pay**: the same contract pattern works for any budget split into limits, such as team purchases or travel.

## What the contract enforces

`contracts/ribbon` (Rust, Soroban):

| Rule | Enforced by |
|---|---|
| Money is split into one envelope per person, funded up front | `add_person` moves the envelope into the contract |
| The agent may only propose gifts, never move money freely | `spend` requires the agent's auth and pays only inside an envelope |
| A gift cannot exceed that person's envelope (including money waiting for approval) | `OverEnvelope` |
| Money can only go to merchants the owner allowed, so a hijacked agent cannot pay itself | `add_merchant`, `remove_merchant`, `UnknownMerchant` |
| Gifts to people not on the list are refused | `UnknownPerson` |
| The same product cannot be bought twice for the list | `DuplicateGift` |
| Once a person's gifts add up to more than the "ask me first" amount, the next one waits for the owner, so splitting a payment does not help | `spend` reserves, `approve` or `reject` decides |
| Returned gifts free the envelope again | `refund` (signed by the merchant) |
| The agent loses all power after expiry or revoke, unspent money returns to the owner | `Expired`, `NotActive`, `revoke` |

18 unit tests cover these rules, including "hijacked agent" scenarios (draining envelopes, paying itself, splitting a payment) (`cargo test`).

## On testnet

Live contract: [`CCVO7WMFUH5X36TLRL3YUOWB7BRFKGS3M472SK4TPWILBCT4MWVSHTTD`](https://stellar.expert/explorer/testnet/contract/CCVO7WMFUH5X36TLRL3YUOWB7BRFKGS3M472SK4TPWILBCT4MWVSHTTD)

| What happened | Transaction |
|---|---|
| Agent buys a $29 gift for Dad, paid at once | [`4eb6d673…`](https://stellar.expert/explorer/testnet/tx/4eb6d6739fdcaa8368c70f397642a83a372b50e637574c2fbe30ffdaa815e3b0) |
| Agent proposes a second gift, $18: Dad's total passes $45, so the money is only reserved | [`0ad1506f…`](https://stellar.expert/explorer/testnet/tx/0ad1506f0c1b339f0fd1cee0021f4cb6cff30debb53356e6c742e179ffc128a9) |
| Owner approves it and the merchant is paid | [`f25bf1c5…`](https://stellar.expert/explorer/testnet/tx/f25bf1c5876e712d169b76ff37c20ee8e67d64858f46b9bb0a6fe40bdb6311b5) |
| Agent buys a $26 gift for Sam | [`77ac702b…`](https://stellar.expert/explorer/testnet/tx/77ac702bc9423aab0f2055ffb9745b41b4b57bbe54cabcee718d023f7710d9f8) |
| Merchant refunds it and Sam's envelope is free again | [`6aaef9de…`](https://stellar.expert/explorer/testnet/tx/6aaef9ded1ca2ab2d4d864bfa6e3dac0a43be2b69a331c35d16c06e06dfde46e) |

Refused attacks have no transaction hash: the contract already rejects them when the call is simulated, so nothing is submitted.

## Architecture

```
Browser (React)  ──►  Node API (Express)  ──►  Soroban RPC  ──►  Ribbon contract (testnet)
  envelopes,           holds the agent key,       simulate,         holds USDC, enforces
  approvals,           records activity           sign, submit      envelopes
  red-team button
```

* `contracts/ribbon`: the Soroban contract and its tests.
* `app/server`: `chain.ts` (stellar-sdk layer: simulate, sign, submit, decode contract errors), a small gift catalog and the HTTP API.
* `app/web`: the interface. Envelopes, gift ledger with explorer links, approval queue, activity log, **Simulate a hijacked agent**, **Revoke**.
* `start.mjs` and `app/scripts/setup.mjs`: the one-command demo. Creates test USDC, deploys the contract, allows the demo merchant and funds five envelopes.

In this demo the server holds the owner, agent and merchant testnet keys so one page can show the whole flow. In production the owner would sign `approve`, `reject` and `revoke` from a wallet, and only the agent key would live on the server.

## How to run

You need [Node.js](https://nodejs.org) 22.12 or newer and an internet connection. No Rust, no Stellar CLI, no wallet, no accounts to create.

```bash
git clone https://github.com/Tomiyato/ribbon-stellar.git
cd ribbon-stellar
npm start
```

Then open **http://localhost:5173**. The first start takes about a minute and a half: it installs the app, creates and funds testnet accounts, issues test USDC, deploys your own copy of the contract with five envelopes, and saves everything to `app/.env`. Later starts reuse it.

| Command | What it does |
|---|---|
| `npm start` | Set up if needed, then run the API (:8787) and the interface (:5173) |
| `npm run fresh` | The same with new keys and a new contract, for example after **Revoke** (the old `app/.env` is backed up) |

**Environment variables.** All are filled in for you except the optional Gemini key.

| Variable | Where | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | `app/.env`, optional | Turns on the **Ask the agent** chat ([get a key](https://aistudio.google.com/apikey)); restart after adding it. Without it every other part works, including the hijacked-agent attacks |
| `RIBBON_CONTRACT`, `USDC_TOKEN` | `app/.env` | Your demo contract and its test USDC |
| `OWNER_SECRET`, `AGENT_SECRET`, `SHOP_SECRET` | `app/.env` | Testnet-only keys, never committed |
| `PORT`, `WEB_PORT` | shell, optional | Other ports for the API and the interface |

### Contract tests and build

`npm start` deploys the prebuilt `contracts/ribbon/ribbon.wasm`. It is byte-for-byte the code of the live contract above (SHA-256 `74d30354afd1f4f34ddac4dcc512b3e6f3852161d15029211ac661c00a194511`). To test or rebuild it you need Rust 1.84+, and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+ for the build:

```bash
cargo test
rustup target add wasm32v1-none
stellar contract build --optimize=false     # target/wasm32v1-none/release/ribbon.wasm
```

`scripts/deploy-testnet.sh` does the same deployment with the Stellar CLI.

## Try the demo

1. Type a request in **Ask the agent** (for example "shop my whole gift list", needs the Gemini key); or pick a person and a gift and press **Agent buys this gift**: a real USDC transfer from the contract to the merchant, with a link to the transaction.
2. Take one person's gifts above $45 in total: that gift waits in **Waiting for your OK** until you approve or reject it.
3. Press **Simulate a hijacked agent**: four attacks (overspend, unknown person, a $500 gift, a payment to the agent's own address) are sent to the real contract and refused with its error codes.
4. **Return** a gift: the merchant refunds and the envelope is free again.
5. **Revoke**: unspent money returns to the owner and the agent is cut off.

## Demo video

Watch it on YouTube (2:35): https://youtu.be/EoCTcE6GwQE

`app/scripts/video/record.mjs` drives the real app in headless Chrome (real testnet transactions) and writes `demo/ribbon-demo.webm`; `check.mjs` extracts sample frames. Run it against a freshly deployed contract.

## Status

Working on Stellar testnet: contract, tests, API, interface and a Gemini agent that reads a free-text request ("shop my whole list"), searches a catalog and buys through the contract. Even when the agent is told to ignore its rules, the contract refuses anything outside the envelopes (see the activity log). This is a testnet demo with simulated merchants and synthetic data.

## License

MIT
