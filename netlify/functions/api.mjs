// HUSHPAY server. It maps names to stealth meta-addresses, keeps an index of the public payment
// notes found on Solana, and relays a few read-only RPC calls. It never sees keys or balances it could move.
import * as C from "../../site/hushpay-core.js";
const WINDOW = 10 * 60e3, NOTES_TTL = 45e3, NET_TTL = 120e3, DAY = 864e5;
const ENV = k => (typeof process !== "undefined" && process.env[k]) || "";
const RPC_URL = ENV("SOLANA_RPC") || "https://api.mainnet-beta.solana.com";

let memory = null;
async function store(name) {
  if (globalThis.__MEMORY__) {
    memory ??= new Map(); if (!memory.has(name)) memory.set(name, new Map()); const m = memory.get(name);
    return { get: async k => m.has(k) ? structuredClone(m.get(k)) : null, setJSON: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async k => { m.delete(k); } };
  }
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name, consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), setJSON: (k, v) => s.setJSON(k, v), delete: k => s.delete(k) };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status, error) => json({ error }, status);

async function rpc(method, params) {
  if (globalThis.__RPC__) return globalThis.__RPC__(method, params);
  const r = await fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
// The page may only make these calls through the relay.
const RELAY = new Set(["getLatestBlockhash", "getBalance", "getMultipleAccounts", "getSignatureStatuses", "sendTransaction", "getSlot"]);

// ---------- names ----------
async function claim(b) {
  const name = C.normName(b.name), addr = String(b.addr || ""), meta = String(b.meta || "");
  if (!name) return fail(400, "Names are 3 to 20 letters, digits or _, starting with a letter.");
  if (!C.isAddr(addr)) return fail(400, "Wallet address is malformed.");
  if (!C.isMeta(meta)) return fail(400, "That is not a valid HUSHPAY meta-address.");
  if (!(Math.abs(Date.now() - b.ts) < WINDOW)) return fail(400, "This signature is too old. Try again.");
  let sig; try { sig = C.unb64(String(b.sig || "")); } catch { return fail(400, "Signature is malformed."); }
  if (!C.verifySig(C.claimText({ name, addr, meta, ts: b.ts }), sig, addr)) return fail(400, "The signature does not match this wallet.");
  const s = await store("hushpay-names"), taken = await s.get("n/" + name);
  if (taken && taken.addr !== addr) return fail(409, `@${name} is taken.`);
  const prev = await s.get("a/" + addr); if (prev && prev.name !== name) await s.delete("n/" + prev.name);
  await s.setJSON("n/" + name, { name, addr, meta, ts: Date.now() }); await s.setJSON("a/" + addr, { name });
  return json({ ok: true, name });
}

// ---------- payment notes ----------
// A payment is one transaction with system transfers to one-time addresses, the beacon account
// riding along read only, and a memo holding one note per transfer, in the same order.
function readTx(sig, tx) {
  if (!tx || tx.meta?.err) return [];
  const ixs = tx.transaction.message.instructions, memo = ixs.filter(i => i.program === "spl-memo").map(i => i.parsed).join(";");
  const notes = C.parseNotes(memo); if (!notes.length) return [];
  const keys = tx.transaction.message.accountKeys.map(k => k.pubkey || k);
  if (!keys.includes(C.BEACON)) return [];
  const transfers = ixs.filter(i => i.program === "system" && i.parsed?.type === "transfer").map(i => i.parsed.info);
  const out = [];
  notes.forEach((n, i) => {
    const t = transfers[i]; if (!t) return;
    out.push({ st: t.destination, e: n.e, t: n.t, ch: n.ch, by: t.source, lam: String(t.lamports), tx: sig, slot: tx.slot, time: (tx.blockTime || 0) * 1000 });
  });
  return out;
}
const getTx = sig => rpc("getTransaction", [sig, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
async function addNotes(idx, list) {
  const seen = new Set(idx.notes.map(n => n.tx + n.st));
  for (const n of list) if (!seen.has(n.tx + n.st)) { seen.add(n.tx + n.st); idx.notes.push(n); }
  idx.notes.sort((a, b) => a.slot - b.slot);
}
let busy = null;
async function index(force) {
  const s = await store("hushpay-index"), idx = (await s.get("idx")) || { notes: [], last: null, at: 0 };
  if (!force && Date.now() - idx.at < NOTES_TTL) return idx;
  busy ??= (async () => {
    const fresh = [];
    let before = undefined;
    for (let page = 0; page < 20; page++) {
      const sigs = await rpc("getSignaturesForAddress", [C.BEACON, { limit: 1000, commitment: "confirmed", ...(idx.last ? { until: idx.last } : {}), ...(before ? { before } : {}) }]);
      fresh.push(...sigs); if (sigs.length < 1000) break; before = sigs.at(-1).signature;
    }
    const known = new Set(idx.notes.map(n => n.tx));
    for (const x of fresh.reverse()) { if (x.err || known.has(x.signature)) continue; try { await addNotes(idx, readTx(x.signature, await getTx(x.signature))); } catch { } }
    if (fresh.length) idx.last = fresh.at(-1).signature;
    idx.at = Date.now(); await s.setJSON("idx", idx); return idx;
  })().finally(() => { busy = null; });
  return busy;
}
async function announce(b) {
  const sig = String(b.sig || ""); if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sig)) return fail(400, "Signature is malformed.");
  const tx = await getTx(sig); if (!tx) return fail(404, "Transaction not found yet.");
  const found = readTx(sig, tx); if (!found.length) return fail(400, "No HUSHPAY payment in that transaction.");
  const s = await store("hushpay-index"), idx = (await s.get("idx")) || { notes: [], last: null, at: 0 };
  await addNotes(idx, found); await s.setJSON("idx", idx);
  return json({ ok: true, notes: found.length });
}
async function notesFrom(from) {
  const idx = await index(false), list = idx.notes.slice(Math.max(0, from));
  return { head: idx.notes.length, notes: list };
}

// ---------- network numbers for the home page ----------
async function network() {
  const s = await store("hushpay-net"), cached = await s.get("net");
  if (cached && Date.now() - cached.at < NET_TTL) return cached;
  const idx = await index(false), notes = idx.notes, now = Date.now();
  const bal = [];
  for (let i = 0; i < notes.length; i += 100) {
    const r = await rpc("getMultipleAccounts", [notes.slice(i, i + 100).map(n => n.st), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
    bal.push(...r.value.map(a => a ? BigInt(a.lamports) : 0n));
  }
  const slot = await rpc("getSlot", [{ commitment: "confirmed" }]);
  const days = [], day0 = notes.length ? Math.floor(notes[0].time / DAY) : Math.floor(now / DAY);
  for (let d = day0; d <= Math.floor(now / DAY); d++) days.push({ d: new Date(d * DAY).toISOString().slice(0, 10), n: 0 });
  for (const n of notes) { const i = Math.floor(n.time / DAY) - day0; if (days[i]) days[i].n++; }
  const net = {
    at: now, slot, slotTs: now, slotTime: 0.4, fee: String(C.FEE),
    total: notes.length, senders: new Set(notes.map(n => n.by)).size, funded: bal.filter(b => b > 0n).length, held: String(bal.reduce((a, b) => a + b, 0n)),
    week: notes.filter(n => n.time > now - 7 * DAY).length, first: notes[0]?.time || null, last: notes.at(-1)?.time || null,
    days: days.slice(-60), recent: notes.slice(-14).reverse().map(n => ({ t: n.time, slot: n.slot, st: n.st, by: n.by, tx: n.tx, bal: String(bal[notes.indexOf(n)] ?? 0n) })),
  };
  await s.setJSON("net", net); return net;
}

export default async (req) => {
  const res = await handle(req);
  // Public data is open to other apps; the RPC relay and writes stay same-origin.
  if (req.method === "GET") res.headers.set("access-control-allow-origin", "*");
  return res;
};
async function handle(req) {
  const url = new URL(req.url), path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  try {
    const s = await store("hushpay-names");
    if (req.method === "GET") {
      if (path.startsWith("u/")) {
        const id = decodeURIComponent(path.slice(2)).replace(/^@/, "");
        let rec = null;
        if (C.isAddr(id)) { const a = await s.get("a/" + id); rec = a ? await s.get("n/" + a.name) : null; }
        else { const n = C.normName(id); rec = n ? await s.get("n/" + n) : null; }
        // Only the name and the meta-address are public. The wallet stays private.
        return rec ? json({ name: rec.name, meta: rec.meta }) : fail(404, "Nobody by that name on HUSHPAY yet.");
      }
      if (path === "name") { const n = C.normName(url.searchParams.get("n")); if (!n) return json({ ok: false }); return json({ ok: !(await s.get("n/" + n)) }); }
      if (path === "notes") return json(await notesFrom(Number(url.searchParams.get("from") || 0)));
      if (path === "net") return json(await network());
      if (path === "health") return json({ ok: true });
      return fail(404, "Unknown endpoint.");
    }
    if (req.method !== "POST") return fail(405, "Use GET or POST.");
    const text = await req.text(); if (text.length > 8000) return fail(413, "Request is too large.");
    let b; try { b = JSON.parse(text); } catch { return fail(400, "Body must be JSON."); }
    if (path === "rpc") {
      if (!RELAY.has(b.method) || !Array.isArray(b.params)) return json({ error: { message: "Method not allowed." } }, 400);
      try { return json({ result: await rpc(b.method, b.params) }); } catch (e) { return json({ error: { message: e.message } }, 502); }
    }
    if (path === "claim") return claim(b);
    if (path === "announce") return announce(b);
    return fail(404, "Unknown endpoint.");
  } catch (e) { console.error(e); return fail(500, "Server error. Try again in a moment."); }
}
export const config = { path: "/api/*" };
