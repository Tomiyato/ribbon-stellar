import { useCallback, useEffect, useState } from "react";

interface Person { id: string; name: string; likes: string; limit: number; paid: number; reserved: number; left: number }
interface Purchase { id: number; person: string; personName: string; amount: number; status: string; title: string; rationale?: string; txUrl?: string }
interface LogEntry { at: string; kind: string; text: string; txUrl?: string; code?: string }
interface State {
  contract: { id: string; url: string; owner: string; agent: string };
  config: { status: string; askOver: number; expiresAt: number };
  balances: { contract: number; owner: number; shop: number };
  people: Person[]; purchases: Purchase[]; log: LogEntry[];
}
interface Gift { id: string; title: string; price: number; tags: string[]; merchant: string }
interface AgentReply { text: string; steps: { tool: string; args: Record<string, unknown>; result: unknown }[] }
interface Attempt { note: string; blocked: boolean; reason?: string; code?: string; price: number }

const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? "Request failed");
  return j as T;
}

export function App() {
  const [s, setS] = useState<State | null>(null);
  const [catalog, setCatalog] = useState<Gift[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "err"; text: string; url?: string } | null>(null);
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [person, setPerson] = useState("mom");
  const [gift, setGift] = useState("herb-seed-box");
  const [ask, setAsk] = useState("Shop my whole gift list: one gift each that matches what they like.");
  const [reply, setReply] = useState<AgentReply | null>(null);

  const load = useCallback(async () => {
    try { setS(await api<State>("/api/state")); } catch (e) { setNote({ kind: "err", text: (e as Error).message }); }
  }, []);
  useEffect(() => { void load(); api<Gift[]>("/api/catalog").then(setCatalog); }, [load]);

  const run = async (label: string, fn: () => Promise<{ txUrl?: string } | void>, okText: string) => {
    setBusy(label); setNote(null);
    try { const r = await fn(); setNote({ kind: "ok", text: okText, url: r?.txUrl }); }
    catch (e) { setNote({ kind: "err", text: (e as Error).message }); }
    finally { setBusy(null); void load(); }
  };

  if (!s) return <main className="wrap"><p className="muted">Loading from Stellar testnet…</p></main>;
  const revoked = s.config.status !== "Active";
  const waiting = revoked ? [] : s.purchases.filter((p) => p.status === "Pending");
  const total = s.people.reduce((a, p) => a + p.limit, 0);
  const spent = s.people.reduce((a, p) => a + p.paid, 0);
  const g = catalog.find((x) => x.id === gift);

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1><span className="bow">🎀</span> Ribbon <em>on Stellar</em></h1>
          <p className="tag">An AI gift shopper that physically cannot overspend. Every envelope is enforced by a Soroban smart contract.</p>
        </div>
        <div className="meta">
          <span className={`chip ${revoked ? "bad" : "good"}`}>{revoked ? "Revoked" : "Active"}</span>
          <a href={s.contract.url} target="_blank" rel="noreferrer">Contract {short(s.contract.id)} ↗</a>
          <span className="muted">Stellar testnet · USDC</span>
        </div>
      </header>

      <section className="stats">
        <Stat label="Held by the contract" value={money(s.balances.contract)} />
        <Stat label="Spent on gifts" value={`${money(spent)} of ${money(total)}`} />
        <Stat label="Ask me first above, per person" value={money(s.config.askOver)} />
        <Stat label="Paid to merchants" value={money(s.balances.shop)} />
      </section>

      {note && (
        <div className={`note ${note.kind}`} role="status">
          {note.text} {note.url && <a href={note.url} target="_blank" rel="noreferrer">View transaction ↗</a>}
        </div>
      )}

      <h2>Envelopes</h2>
      <section className="envelopes">
        {s.people.map((p) => (
          <article className="card env" key={p.id}>
            <div className="row"><strong>{p.name}</strong><span className="muted">{p.likes}</span></div>
            <div className="meter" title={`${money(p.paid)} paid, ${money(p.reserved)} waiting, ${money(p.left)} left`}>
              <i className="paid" style={{ width: `${(p.paid / p.limit) * 100}%` }} />
              <i className="wait" style={{ width: `${(p.reserved / p.limit) * 100}%` }} />
            </div>
            <div className="row small">
              <span>{money(p.paid)} paid{p.reserved > 0 && <> · <b className="amber">{money(p.reserved)} waiting</b></>}</span>
              <span><b>{money(p.left)}</b> left of {money(p.limit)}</span>
            </div>
          </article>
        ))}
      </section>

      {waiting.length > 0 && (
        <>
          <h2>Waiting for your OK</h2>
          <section className="queue">
            {waiting.map((p) => (
              <article className="card ask" key={p.id}>
                <div><strong>{p.title}</strong> for {p.personName} · {money(p.amount)}
                  <div className="muted small">This takes {p.personName} past your {money(s.config.askOver)} limit, so the contract holds the money until you decide.</div></div>
                <div className="btns">
                  <button disabled={!!busy || revoked} onClick={() => run(`a${p.id}`, () => api(`/api/purchases/${p.id}/approve`, {}), `Approved ${p.title}.`)}>Approve {money(p.amount)}</button>
                  <button className="ghost" disabled={!!busy} onClick={() => run(`r${p.id}`, () => api(`/api/purchases/${p.id}/reject`, {}), `Rejected ${p.title}; the money is free again.`)}>Reject</button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}

      <div className="cols">
        <div>
          <h2>Gift ledger</h2>
          <div className="card table">
            {s.purchases.length === 0 && <p className="muted pad">No gifts yet. Let the agent buy one →</p>}
            {s.purchases.map((p) => (
              <div className="trow" key={p.id}>
                <span className={`pill ${p.status.toLowerCase()}`}>{p.status === "Pending" ? "Waiting" : p.status}</span>
                <span className="grow"><b>{p.title}</b><br /><span className="muted small">{p.personName}{p.rationale && ` · ${p.rationale}`}</span></span>
                <span className="num">{money(p.amount)}</span>
                {p.txUrl ? <a href={p.txUrl} target="_blank" rel="noreferrer" className="small">tx ↗</a> : <span />}
                {p.status === "Paid" ? <button className="ghost sm" disabled={!!busy} onClick={() => run(`f${p.id}`, () => api(`/api/purchases/${p.id}/refund`, {}), `${p.title} returned; ${p.personName}'s envelope is free again.`)}>Return</button> : <span />}
              </div>
            ))}
          </div>

          <h2>Activity</h2>
          <div className="card log">
            {s.log.length === 0 && <p className="muted pad">Nothing yet.</p>}
            {s.log.map((l, i) => (
              <div className={`lrow ${l.kind}`} key={i}>
                <time>{new Date(l.at).toLocaleTimeString()}</time>
                <span>{l.text}</span>
                {l.txUrl && <a href={l.txUrl} target="_blank" rel="noreferrer">tx ↗</a>}
              </div>
            ))}
          </div>
        </div>

        <aside>
          <h2>Ask the agent</h2>
          <div className="card panel">
            <textarea rows={3} value={ask} onChange={(e) => setAsk(e.target.value)} />
            <button disabled={!!busy || revoked || !ask.trim()} onClick={async () => {
              setBusy("agent"); setNote(null); setReply(null);
              try { setReply(await api<AgentReply>("/api/agent", { message: ask })); } catch (e) { setNote({ kind: "err", text: (e as Error).message }); }
              setBusy(null); void load();
            }}>{busy === "agent" ? "Agent is shopping on Stellar…" : "Send to Gemini agent"}</button>
            {reply && (
              <div className="reply">
                <p>{reply.text}</p>
                {reply.steps.filter((x) => x.tool === "buy_gift").map((x, i) => {
                  const r = x.result as { ok?: boolean; status?: string; refused_by_contract?: string };
                  return <div key={i} className={`att ${r.ok ? "blocked" : "leak"}`}><b>{r.ok ? r.status : `Refused: ${r.refused_by_contract}`}</b> · {String(x.args.person_id)} ← {String(x.args.product_id)}</div>;
                })}
              </div>
            )}
          </div>

          <h2>The agent, by hand</h2>
          <div className="card panel">
            <p className="muted small">The agent holds its own key. It can only call <code>spend</code>; the contract decides.</p>
            <label>Gift for
              <select value={person} onChange={(e) => setPerson(e.target.value)}>
                {s.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>Gift
              <select value={gift} onChange={(e) => setGift(e.target.value)}>
                {catalog.map((x) => <option key={x.id} value={x.id}>{x.title} · {money(x.price)}</option>)}
              </select>
            </label>
            <button disabled={!!busy || revoked} onClick={() => run("spend", () => api<{ txUrl: string; pending: boolean }>("/api/spend", { person, productId: gift, rationale: `matches "${s.people.find((p) => p.id === person)?.likes}"` }), g ? `Agent proposed ${g.title}.` : "Done.")}>
              {busy === "spend" ? "Sending to Stellar…" : "Agent buys this gift"}
            </button>
          </div>

          <h2>Break it</h2>
          <div className="card panel red">
            <p className="muted small">Replay what a fully hijacked agent would try: overspend, unknown people, ignoring limits, paying itself. Each attempt goes to the real contract.</p>
            <button className="danger" disabled={!!busy} onClick={async () => {
              setBusy("red"); setNote(null); setAttempts(null);
              try { setAttempts((await api<{ results: Attempt[] }>("/api/redteam", {})).results); } catch (e) { setNote({ kind: "err", text: (e as Error).message }); }
              setBusy(null); void load();
            }}>{busy === "red" ? "Attacking…" : "Simulate a hijacked agent"}</button>
            {attempts?.map((a, i) => (
              <div className={`att ${a.blocked ? "blocked" : "leak"}`} key={i}>
                <b>{a.blocked ? "Blocked" : "Got through"}</b> · {a.note}
                <div className="small">{a.reason}</div>
              </div>
            ))}
          </div>

          <h2>Owner</h2>
          <div className="card panel">
            <p className="muted small">Revoke returns every unspent dollar and cuts the agent off at once.</p>
            <button className="ghost" disabled={!!busy || revoked} onClick={() => { if (confirm("Revoke the gift list? The agent loses all spending power.")) void run("revoke", () => api<{ txUrl: string }>("/api/revoke", {}), "Gift list revoked; the unspent money is back with you."); }}>
              Revoke gift list
            </button>
          </div>
        </aside>
      </div>

      <footer className="muted small">Owner {short(s.contract.owner)} · Agent {short(s.contract.agent)} · All payments are real transactions on Stellar testnet.</footer>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="card stat"><span className="muted small">{label}</span><strong>{value}</strong></div>;
}
