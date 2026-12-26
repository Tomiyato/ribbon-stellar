// Creates a private Ribbon demo on Stellar testnet and writes app/.env.
// Needs only Node: new testnet keys, test USDC, the prebuilt contract and five envelopes. No Rust, no Stellar CLI.
// An app/.env that already has the demo values is left alone; --fresh replaces them and keeps a backup.
import {
  Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative,
} from "@stellar/stellar-sdk";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ENV = fileURLToPath(new URL("../.env", import.meta.url));
const EXAMPLE = fileURLToPath(new URL("../.env.example", import.meta.url));
const WASM = fileURLToPath(new URL("../../contracts/ribbon/ribbon.wasm", import.meta.url));
const NEEDED = ["RIBBON_CONTRACT", "USDC_TOKEN", "OWNER_SECRET", "AGENT_SECRET", "SHOP_SECRET"];

// Same demo as scripts/deploy-testnet.sh.
const ENVELOPES = { mom: 60, dad: 50, leo: 30, sam: 30, santa: 30 };
const ASK_OVER = 45;
const DAYS = 25;
const usd = (n) => nativeToScVal(BigInt(n) * 10_000_000n, { type: "i128" });

const text = readFileSync(existsSync(ENV) ? ENV : EXAMPLE, "utf8");
const filled = NEEDED.filter((k) => new RegExp(`^${k}=[^\\S\\r\\n]*\\S`, "m").test(text));
if (!process.argv.includes("--fresh")) {
  if (filled.length === NEEDED.length) process.exit(0);
  if (filled.length > 0) {
    console.error(`app/.env is only partly filled (missing ${NEEDED.filter((k) => !filled.includes(k)).join(", ")}).`);
    console.error("Complete it, or run `npm run fresh` for a new demo (your file is backed up first).");
    process.exit(1);
  }
}

const server = new rpc.Server(process.env.RPC_URL ?? "https://soroban-testnet.stellar.org");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function retry(what, fn, times = 6) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i === times) throw new Error(`${what}: ${e.message}`);
      await sleep(1500 * i);
    }
  }
}

async function fund(key) {
  await retry("Friendbot (testnet faucet)", async () => {
    const r = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`);
    // A retry after a lost answer finds the account already there, which is fine.
    if (!r.ok) await server.getAccount(key.publicKey());
  });
  await retry("New account", () => server.getAccount(key.publicKey()));
}

/** Signs with every key (the first one pays), submits and waits for the result. */
async function submit(what, signers, ops, soroban = true) {
  const builder = new TransactionBuilder(await server.getAccount(signers[0].publicKey()), {
    fee: String(Number(BASE_FEE) * 100),
    networkPassphrase: Networks.TESTNET,
  });
  for (const op of ops) builder.addOperation(op);
  let tx = builder.setTimeout(120).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(...signers);
  let sent = await server.sendTransaction(tx);
  for (let i = 0; i < 10 && sent.status === "TRY_AGAIN_LATER"; i++) {
    await sleep(2000);
    sent = await server.sendTransaction(tx);
  }
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") throw new Error(`${what}: the network answered ${sent.status}`);
  for (let i = 0; i < 90; i++) {
    const r = await server.getTransaction(sent.hash);
    if (r.status === "SUCCESS") return r.returnValue && scValToNative(r.returnValue);
    if (r.status === "FAILED") throw new Error(`${what}: transaction ${sent.hash} failed`);
    await sleep(1000);
  }
  throw new Error(`${what}: no result for transaction ${sent.hash}`);
}

async function main() {
  console.log("Setting up your own demo on Stellar testnet (about a minute, test money only).");
  const [owner, agent, shop, issuer] = Array.from({ length: 4 }, () => Keypair.random());
  console.log("  1/4 testnet accounts");
  await Promise.all([owner, agent, shop, issuer].map(fund));

  console.log("  2/4 test USDC and contract code");
  const usdc = new Asset("USDC", issuer.publicKey());
  const wasm = readFileSync(WASM);
  await Promise.all([
    submit("Test USDC", [issuer, owner, shop], [
      Operation.changeTrust({ asset: usdc, source: owner.publicKey() }),
      Operation.changeTrust({ asset: usdc, source: shop.publicKey() }),
      Operation.payment({ asset: usdc, destination: owner.publicKey(), amount: "1000" }),
    ], false),
    submit("Contract code", [owner], [Operation.uploadContractWasm({ wasm })]),
  ]);

  console.log("  3/4 contract");
  const [, id] = await Promise.all([
    submit("USDC token contract", [issuer], [Operation.createStellarAssetContract({ asset: usdc })]),
    submit("Ribbon contract", [owner], [
      Operation.createCustomContract({
        address: new Address(owner.publicKey()),
        wasmHash: createHash("sha256").update(wasm).digest(),
        salt: randomBytes(32),
      }),
    ]),
  ]);
  const token = usdc.contractId(Networks.TESTNET);

  console.log("  4/4 gift list with five envelopes");
  const ribbon = new Contract(id);
  const addr = (a) => new Address(a).toScVal();
  const call = (method, ...args) => submit(method, [owner], [ribbon.call(method, ...args)]);
  const expires = BigInt(Math.floor(Date.now() / 1000) + DAYS * 24 * 3600);
  await call("init", addr(owner.publicKey()), addr(agent.publicKey()), addr(token), usd(ASK_OVER), nativeToScVal(expires, { type: "u64" }));
  await call("add_merchant", addr(shop.publicKey())); // the only address the agent may pay
  for (const [person, limit] of Object.entries(ENVELOPES)) {
    await call("add_person", nativeToScVal(person, { type: "symbol" }), usd(limit));
  }

  const values = {
    RIBBON_CONTRACT: id,
    USDC_TOKEN: token,
    OWNER_SECRET: owner.secret(),
    AGENT_SECRET: agent.secret(),
    SHOP_SECRET: shop.secret(),
  };
  // Other lines, such as GEMINI_API_KEY, stay as they are. Old public addresses would be stale, so they go.
  let out = text.replace(/^(OWNER|AGENT|SHOP)=.*\r?\n?/gm, "");
  for (const [k, v] of Object.entries(values)) {
    const line = new RegExp(`^${k}=.*$`, "m");
    out = line.test(out) ? out.replace(line, () => `${k}=${v}`) : `${out.trimEnd()}\n${k}=${v}\n`;
  }
  if (existsSync(ENV)) copyFileSync(ENV, `${ENV}.backup-${Date.now()}`);
  writeFileSync(ENV, out, { mode: 0o600 });
  console.log("Saved to app/.env (testnet keys, ignored by git).");
}

main().catch((e) => {
  console.error(`\nSetup stopped. ${e.message}\nNothing was saved. Check the internet connection and run the command again.`);
  process.exit(1);
});
