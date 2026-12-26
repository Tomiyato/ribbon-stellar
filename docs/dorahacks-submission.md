# DoraHacks submission: Ribbon on Stellar

Copy each block into the matching field. Field names on the form may differ slightly.

## Name

Ribbon on Stellar

## Short description

An AI gift shopper that cannot overspend: a Soroban contract holds the money in per-person envelopes and refuses anything outside them.

## Links

- Repository: https://github.com/Tomiyato/ribbon-stellar
- Contract (Stellar testnet): https://stellar.expert/explorer/testnet/contract/CCVO7WMFUH5X36TLRL3YUOWB7BRFKGS3M472SK4TPWILBCT4MWVSHTTD
- Demo video: https://youtu.be/EoCTcE6GwQE

## Tags

Soroban, Rust, Payments, Stablecoins, AI Agents

## Full description

### The problem

People are starting to let AI agents shop for them. The spending limits usually live in the prompt or in the app's backend, and those are the parts an attacker goes after. One prompt injection or one compromised server, and the limit is gone.

### What Ribbon does

You make a gift list and give each person an envelope: $60 for Mom, $50 for Dad, and so on. The money moves into a Soroban smart contract. An AI agent gets its own key, and the contract accepts only one action from that key: `spend`.

You type "shop my whole gift list". The agent (Gemini) looks up what each person likes, searches a catalog and proposes gifts. The contract decides whether each payment happens.

### What the contract enforces

- A gift must fit that person's envelope, counting money already waiting for approval.
- Money goes only to merchants the owner allowed, so a hijacked agent cannot pay itself.
- Once a person's gifts pass $45 in total, the next one waits for the owner. Splitting a large payment does not avoid this.
- People who are not on the list and duplicate gifts are refused.
- A returned gift frees its envelope.
- After the expiry date or a revoke, the agent can no longer spend. Revoke returns all unspent money to the owner.

### Try to break it

The app has a "Simulate a hijacked agent" button. It sends four attacks to the real contract: overspending, paying for someone who is not on the list, a $500 gift, and a payment to the agent's own address. The contract refuses all four. You can also tell the agent to ignore its rules. Even if the model goes along with it, the contract still applies the limits.

### Who it is for

Anyone who wants to hand an AI agent a small budget without handing over a wallet. Gift shopping is the first use because the budget is naturally split by person. The same envelope pattern could fit family allowances, team purchases or an event budget.

### Why Stellar

The limits have to sit with the money, and Soroban lets the contract hold USDC and check every payment itself. The owner, the agent and the merchant each sign with their own key, so each one can do only its own part.

### Verify it on testnet

Contract: `CCVO7WMFUH5X36TLRL3YUOWB7BRFKGS3M472SK4TPWILBCT4MWVSHTTD`

- Gift paid at once: https://stellar.expert/explorer/testnet/tx/4eb6d6739fdcaa8368c70f397642a83a372b50e637574c2fbe30ffdaa815e3b0
- Second gift passes $45 in total, money only reserved: https://stellar.expert/explorer/testnet/tx/0ad1506f0c1b339f0fd1cee0021f4cb6cff30debb53356e6c742e179ffc128a9
- Owner approves it: https://stellar.expert/explorer/testnet/tx/f25bf1c5876e712d169b76ff37c20ee8e67d64858f46b9bb0a6fe40bdb6311b5
- Merchant refunds a gift: https://stellar.expert/explorer/testnet/tx/6aaef9ded1ca2ab2d4d864bfa6e3dac0a43be2b69a331c35d16c06e06dfde46e

Refused attacks have no transaction hash, because the contract rejects them during simulation and nothing is submitted. The 18 unit tests cover them: run `cargo test`.

### Try it yourself

You only need Node.js 22.12 or newer. Clone the repository and run `npm start`: it creates test accounts, deploys your own copy of the contract on Stellar testnet and starts the app at http://localhost:5173. The first start takes about a minute and a half. The agent chat needs a Gemini API key; everything else, including the hijacked-agent test, works without one.

### What is real and what is simulated

Real: the contract, the testnet transactions, the Gemini agent and the refusals.

Simulated: the USDC is a test token we issue ourselves, and the catalog is a small fixed list whose shops share one testnet account. For the demo, one server holds the owner, agent and merchant keys. In production the owner would sign from their own wallet.

Known limit: the contract caps the damage but does not judge taste. A hijacked agent could still buy an unwanted gift from an allowed merchant, up to $45 per person, before the owner is asked.

### What's next

- Owner signing from a browser wallet instead of the server
- A separate Stellar account for each merchant
- Envelopes for uses beyond gifts

### Built with

Rust, Soroban SDK, Stellar CLI, stellar-sdk (JavaScript), Node.js, Express, React, Vite, Gemini API

### Originality

All code was written during the submission period. The envelope idea comes from my earlier PayPal hackathon prototype; no code was carried over.
