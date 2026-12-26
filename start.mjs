// One-command demo: `npm start`.
// Installs the app, sets up a private demo on Stellar testnet (first run only), then runs the API and the UI.
// `npm run fresh` does the same with new keys and a new contract (the old app/.env is kept as a backup).
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const APP = fileURLToPath(new URL("./app/", import.meta.url));
const API_PORT = process.env.PORT ?? "8787";
const WEB_PORT = process.env.WEB_PORT ?? "5173";
const fresh = process.argv.includes("--fresh");

const stop = (msg) => {
  console.error(`\n${msg}`);
  process.exit(1);
};

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 12)) stop(`Ribbon needs Node 22.12 or newer, this is ${process.versions.node}.`);

// A program may listen on localhost only, over IPv4 or IPv6, so all three are tried.
const canListen = (port, host) =>
  new Promise((done) => {
    const s = createServer();
    s.once("error", (e) => done(e.code === "EADDRNOTAVAIL" || e.code === "EAFNOSUPPORT")); // no IPv6 here
    s.listen(Number(port), host, () => s.close(() => done(true)));
  });
const portFree = async (port) => {
  for (const host of [undefined, "127.0.0.1", "::1"]) if (!(await canListen(port, host))) return false;
  return true;
};
for (const [name, port] of [["PORT", API_PORT], ["WEB_PORT", WEB_PORT]]) {
  if (!(await portFree(port))) stop(`Port ${port} is already in use. Close that program or set ${name} to another port.`);
}

if (!existsSync(`${APP}node_modules/vite`) || !existsSync(`${APP}node_modules/tsx`)) {
  console.log("Installing the app (first run only)...");
  const r = spawnSync("npm ci --no-audit --no-fund", { cwd: APP, stdio: "inherit", shell: true });
  if (r.status !== 0) stop("npm ci failed, see the message above.");
}

const setup = spawnSync(process.execPath, ["scripts/setup.mjs", ...(fresh ? ["--fresh"] : [])], { cwd: APP, stdio: "inherit" });
if (setup.status !== 0) process.exit(setup.status ?? 1);

const env = { ...process.env, PORT: API_PORT, WEB_PORT };
const children = [];
let closing = false;
const shutdown = (code) => {
  if (closing) return;
  closing = true;
  for (const c of children) c.kill();
  process.exit(code);
};
const run = (args) => {
  const c = spawn(process.execPath, args, { cwd: APP, stdio: "inherit", env });
  c.on("exit", (code) => shutdown(code ?? 1));
  children.push(c);
};
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("Starting the app...");
run(["--env-file=.env", "--import", "tsx", "server/index.ts"]);
const deadline = Date.now() + 120_000;
let state;
let errors = 0;
while (!state && Date.now() < deadline) {
  const r = await fetch(`http://localhost:${API_PORT}/api/state`).catch(() => null);
  if (r?.ok) state = await r.json();
  else if (r && ++errors === 4) stopApp((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
  else await new Promise((done) => setTimeout(done, 1000));
}
if (!state) stopApp("the API did not answer in 2 minutes");

function stopApp(reason) {
  console.error(`\nThe demo contract could not be read: ${reason}\nStellar testnet is reset from time to time. Run \`npm run fresh\` for a new demo contract.`);
  shutdown(1);
}

// The UI starts once the API answers, so an open browser tab never hits a missing server.
run(["node_modules/vite/bin/vite.js", "--config", "web/vite.config.ts", "--logLevel", "warn"]);
while (!(await fetch(`http://localhost:${WEB_PORT}/`).catch(() => null))) await new Promise((done) => setTimeout(done, 200));

console.log(`\nRibbon is running: http://localhost:${WEB_PORT}`);
console.log(`Contract: ${state.contract.url}`);
if (state.config.status !== "Active" || state.config.expiresAt * 1000 < Date.now()) {
  console.log("This gift list is revoked or expired. Run `npm run fresh` for a new one.");
}
console.log("Press Ctrl+C to stop.");
