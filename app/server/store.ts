// Off-chain notes about on-chain purchases (titles, rationale, tx links) and the activity log.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";

const FILE = process.env.RIBBON_DATA ?? `data/${process.env.RIBBON_CONTRACT ?? "local"}.json`;

export interface PurchaseMeta { title: string; productId: string; rationale?: string; txUrl?: string }
export interface LogEntry {
  at: string;
  kind: "spend" | "pending" | "approve" | "reject" | "refund" | "revoke" | "blocked" | "redteam";
  text: string;
  txUrl?: string;
  code?: string;
}
interface Data { meta: Record<string, PurchaseMeta>; log: LogEntry[] }

let data: Data = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { meta: {}, log: [] };
const save = () => {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(data, null, 2));
};

export const store = {
  meta: () => data.meta,
  setMeta(id: number, m: PurchaseMeta) { data.meta[id] = m; save(); },
  log: () => data.log,
  add(e: Omit<LogEntry, "at">) { data.log.push({ at: new Date().toISOString(), ...e }); save(); },
  reset() { data = { meta: {}, log: [] }; save(); },
};
