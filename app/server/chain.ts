// Thin layer over the Ribbon Soroban contract (stellar-sdk). Every money rule lives in the contract;
// this file only builds, signs and submits calls and decodes the answers.
import {
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  Address,
} from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";

export const RPC_URL = process.env.RPC_URL ?? "https://soroban-testnet.stellar.org";
export const CONTRACT_ID = must("RIBBON_CONTRACT");
export const EXPLORER = "https://stellar.expert/explorer/testnet";
const server = new rpc.Server(RPC_URL);
const contract = new Contract(CONTRACT_ID);

export const UNIT = 10_000_000n; // 7 decimals, like USDC on Stellar

function must(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name} (run scripts/deploy-testnet.sh and copy app/.env.example)`);
  return v;
}

export type Role = "owner" | "agent" | "shop";
const keys: Record<Role, Keypair> = {
  owner: Keypair.fromSecret(must("OWNER_SECRET")),
  agent: Keypair.fromSecret(must("AGENT_SECRET")),
  shop: Keypair.fromSecret(must("SHOP_SECRET")),
};
export const addresses = {
  owner: keys.owner.publicKey(),
  agent: keys.agent.publicKey(),
  shop: keys.shop.publicKey(),
  contract: CONTRACT_ID,
  token: process.env.USDC_TOKEN ?? "",
};

// Error codes of the contract (contracts/ribbon/src/lib.rs `Error`).
export const CONTRACT_ERRORS: Record<number, { name: string; text: string }> = {
  1: { name: "AlreadyInitialized", text: "The gift list already exists." },
  2: { name: "NotInitialized", text: "The gift list is not set up." },
  3: { name: "NotActive", text: "The gift list was revoked: the agent has no spending power." },
  4: { name: "Expired", text: "The gift list expired." },
  5: { name: "UnknownPerson", text: "That person is not on the gift list." },
  6: { name: "PersonExists", text: "That person already has an envelope." },
  7: { name: "InvalidAmount", text: "Invalid amount." },
  8: { name: "OverEnvelope", text: "The gift does not fit that person's envelope." },
  9: { name: "DuplicateGift", text: "That gift is already bought or waiting for someone on the list." },
  10: { name: "UnknownPurchase", text: "No such purchase." },
  11: { name: "WrongStatus", text: "The purchase is not in the right state for this action." },
  12: { name: "InvalidExpiry", text: "Invalid expiry or threshold." },
  13: { name: "UnknownMerchant", text: "That address is not a merchant the owner allowed." },
};

export class ContractRejection extends Error {
  constructor(public code: number | null, public name_: string, message: string, public raw: string) {
    super(message);
  }
}

function decodeFailure(text: string): ContractRejection {
  const m = /Error\(Contract, #(\d+)\)/.exec(text);
  if (m) {
    const code = Number(m[1]);
    const e = CONTRACT_ERRORS[code];
    return new ContractRejection(code, e?.name ?? `Error${code}`, e?.text ?? `Contract error #${code}`, text);
  }
  return new ContractRejection(null, "Failed", text.slice(0, 300), text);
}

export const productHash = (productId: string): Buffer => createHash("sha256").update(productId).digest();

const sym = (s: string) => nativeToScVal(s, { type: "symbol" });
const addr = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const bytes32 = (b: Buffer) => xdr.ScVal.scvBytes(b);

async function build(role: Role, method: string, args: xdr.ScVal[]) {
  const account = await server.getAccount(keys[role].publicKey());
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
}

/** Read-only call: simulate and decode. */
async function read<T>(method: string, args: xdr.ScVal[] = []): Promise<T> {
  const tx = await build("owner", method, args);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw decodeFailure(sim.error);
  const ret = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
  return (ret ? scValToNative(ret) : null) as T;
}

export interface TxResult {
  hash: string;
  url: string;
  result: unknown;
}

/** State-changing call: simulate (the contract's rules run here and may refuse), sign, submit, wait. */
async function write(role: Role, method: string, args: xdr.ScVal[]): Promise<TxResult> {
  const tx = await build(role, method, args);
  let prepared;
  try {
    prepared = await server.prepareTransaction(tx);
  } catch (e) {
    throw decodeFailure(String((e as Error).message ?? e));
  }
  prepared.sign(keys[role]);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw decodeFailure(JSON.stringify(sent.errorResult ?? sent));
  let res = await server.getTransaction(sent.hash);
  for (let i = 0; i < 30 && res.status === rpc.Api.GetTransactionStatus.NOT_FOUND; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    res = await server.getTransaction(sent.hash);
  }
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw decodeFailure(`Transaction ${res.status}`);
  const ret = (res as rpc.Api.GetSuccessfulTransactionResponse).returnValue;
  return { hash: sent.hash, url: `${EXPLORER}/tx/${sent.hash}`, result: ret ? scValToNative(ret) : null };
}

export interface Envelope { limit: bigint; paid: bigint; reserved: bigint }
export interface Purchase { person: string; merchant: string; amount: bigint; product: Buffer; status: { tag: string } | string }
export interface Config { owner: string; agent: string; token: string; ask_over: bigint; expires_at: bigint; status: { tag: string } | string }

export const chain = {
  config: () => read<Config>("get_config"),
  people: () => read<string[]>("get_people"),
  envelope: (person: string) => read<Envelope>("get_envelope", [sym(person)]),
  purchase: (id: number) => read<Purchase>("get_purchase", [u32(id)]),
  purchaseCount: () => read<number>("purchase_count"),

  spend: (person: string, amount: bigint, productId: string, payTo = addresses.shop) =>
    write("agent", "spend", [sym(person), addr(payTo), i128(amount), bytes32(productHash(productId))]),
  approve: (id: number) => write("owner", "approve", [u32(id)]),
  reject: (id: number) => write("owner", "reject", [u32(id)]),
  refund: (id: number) => write("shop", "refund", [u32(id)]),
  revoke: () => write("owner", "revoke", []),
};

export async function tokenBalance(of: string): Promise<bigint> {
  const token = new Contract(addresses.token);
  const account = await server.getAccount(keys.owner.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(token.call("balance", addr(of)))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw decodeFailure(sim.error);
  return scValToNative((sim as rpc.Api.SimulateTransactionSuccessResponse).result!.retval) as bigint;
}
