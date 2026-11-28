// HUSHPAY server. It only maps names to stealth meta-addresses. It never sees payments,
// keys or balances: payments and announcements live on Elysium (ERC-5564).
import * as Gh from "../../site/hushpay-core.js";
const WINDOW = 10 * 60e3;
let memory = null;
async function store(name) {
  if (globalThis.__HUSHPAY_MEMORY__) {
    memory ??= new Map(); if (!memory.has(name)) memory.set(name, new Map()); const m = memory.get(name);
    return { get: async k => m.has(k) ? structuredClone(m.get(k)) : null, setJSON: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async k => { m.delete(k); } };
  }
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name, consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), setJSON: (k, v) => s.setJSON(k, v), delete: k => s.delete(k) };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "cache-control": "no-store" } });
const fail = (status, error) => json({ error }, status);
async function claim(b) {
  const name = Gh.normName(b.name), addr = String(b.addr || "").toLowerCase(), meta = String(b.meta || "");
  if (!name) return fail(400, "Names are 3 to 20 letters, digits or _, starting with a letter.");
  if (!/^0x[0-9a-f]{40}$/.test(addr)) return fail(400, "Wallet address is malformed.");
  try { Gh.parseMeta(meta); } catch { return fail(400, "That is not a valid stealth meta-address."); }
  if (!(Math.abs(Date.now() - b.ts) < WINDOW)) return fail(400, "This signature is too old. Try again.");
  if (Gh.recoverAddress(Gh.claimText({ name, addr, meta, ts: b.ts }), b.sig || "") !== addr) return fail(400, "The signature does not match this wallet.");
  const s = await store("hushpay-names"), taken = await s.get("n/" + name);
  if (taken && taken.addr !== addr) return fail(409, `@${name} is taken.`);
  const prev = await s.get("a/" + addr); if (prev && prev.name !== name) await s.delete("n/" + prev.name);
  await s.setJSON("n/" + name, { name, addr, meta, ts: Date.now() }); await s.setJSON("a/" + addr, { name });
  return json({ ok: true, name });
}
// ---------- Network data: every ERC-5564 announcement on Elysium, refreshed every few minutes ----------
const RPC = (typeof process !== "undefined" && process.env.HUSHPAY_RPC) || "https://rpc.elysium.kinetiq.xyz";
const SCAN_FROM = 0, TTL = 4 * 60e3, PAY_GAS = 72_125n, DAY = 864e5;
async function rpc(method, params) {
  if (globalThis.__HUSHPAY_RPC__) return globalThis.__HUSHPAY_RPC__(method, params);
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
const qty = n => "0x" + n.toString(16);
async function blockTs(n) { return parseInt((await rpc("eth_getBlockByNumber", [qty(n), false])).timestamp, 16); }
// Multicall3 aggregate3 of getEthBalance: all one-time balances in a few calls.
function decodeAgg3(h) {
  const d = h.slice(2), at = o => Number(BigInt("0x" + d.slice(o * 2, o * 2 + 64))), out = [];
  const arr = at(0), n = at(arr), base = arr + 32;
  for (let i = 0; i < n; i++) {
    const t = base + at(base + 32 * i), ok = at(t) === 1, bo = t + at(t + 32), len = at(bo);
    out.push(ok && len ? BigInt("0x" + d.slice((bo + 32) * 2, (bo + 32 + len) * 2)) : 0n);
  }
  return out;
}
async function balances(addrs) {
  const out = [];
  for (let i = 0; i < addrs.length; i += 150) {
    const part = addrs.slice(i, i + 150);
    const data = Gh.abiCall("aggregate3((address,bool,bytes)[])", part.map(a => [Gh.MULTICALL, true, Gh.abiCall("getEthBalance(address)", a)]));
    out.push(...decodeAgg3(await rpc("eth_call", [{ to: Gh.MULTICALL, data }, "latest"])));
  }
  return out;
}
async function buildNet(prev) {
  const head = parseInt(await rpc("eth_blockNumber", []), 16);
  const logs = prev?.logs || [], seen = new Set(logs.map(l => l.tx + l.st));
  for (let lo = prev ? prev.scanned + 1 : SCAN_FROM; lo <= head; lo += 10_000_000) {
    const hi = Math.min(head, lo + 9_999_999);
    for (const l of await rpc("eth_getLogs", [{ address: Gh.ANNOUNCER, topics: [Gh.ANNOUNCEMENT_TOPIC], fromBlock: qty(lo), toBlock: qty(hi) }])) {
      const e = { b: parseInt(l.blockNumber, 16), st: "0x" + l.topics[2].slice(26), by: "0x" + l.topics[3].slice(26), tx: l.transactionHash, sch: parseInt(l.topics[1], 16) };
      if (!seen.has(e.tx + e.st)) { seen.add(e.tx + e.st); logs.push(e); }
    }
  }
  logs.sort((a, b) => a.b - b.b);
  const b0 = logs.length ? logs[0].b : head - 1_000_000;
  const [headTs, oldTs, firstTs, gas] = await Promise.all([blockTs(head), blockTs(head - 1_000_000), blockTs(b0), rpc("eth_gasPrice", [])]);
  // block time is not constant over months, so place each block between two real timestamps
  const bt = (headTs - oldTs) / 1_000_000, span = Math.max(1, head - b0);
  const when = b => Math.round((firstTs + (headTs - firstTs) * (b - b0) / span) * 1000);
  const bal = logs.length ? await balances(logs.map(l => l.st)) : [];
  const held = bal.reduce((a, b) => a + b, 0n), now = headTs * 1000;
  // payments per day since the first announcement (UTC days)
  const days = [], day0 = logs.length ? Math.floor(when(logs[0].b) / DAY) : Math.floor(now / DAY);
  for (let d = day0; d <= Math.floor(now / DAY); d++) days.push({ d: new Date(d * DAY).toISOString().slice(0, 10), n: 0 });
  for (const l of logs) { const i = Math.floor(when(l.b) / DAY) - day0; if (days[i]) days[i].n++; }
  const recent = logs.slice(-14).reverse().map(l => ({ t: when(l.b), b: l.b, st: l.st, by: l.by, tx: l.tx, bal: bal[logs.indexOf(l)].toString() }));
  return {
    at: Date.now(), scanned: head, logs,
    pub: {
      at: Date.now(), head, headTs: now, blockTime: bt, gasWei: BigInt(gas).toString(), payCostWei: (BigInt(gas) * PAY_GAS).toString(),
      total: logs.length, senders: new Set(logs.map(l => l.by)).size, held: held.toString(), funded: bal.filter(b => b > 0n).length,
      week: logs.filter(l => when(l.b) > now - 7 * DAY).length, day: logs.filter(l => when(l.b) > now - DAY).length,
      first: logs.length ? when(logs[0].b) : null, last: logs.length ? when(logs.at(-1).b) : null, days, recent,
    },
  };
}
let netBusy = null;
async function network() {
  const s = await store("hushpay-net"), cached = await s.get("net");
  if (cached && Date.now() - cached.at < TTL) return cached.pub;
  netBusy ??= buildNet(cached).then(async fresh => { await s.setJSON("net", fresh); return fresh; }).finally(() => { netBusy = null; });
  try { return (await netBusy).pub; } catch (e) { if (cached) return cached.pub; throw e; }
}

export default async (req) => {
  if (req.method === "OPTIONS") return json({});
  const url = new URL(req.url), path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  try {
    const s = await store("hushpay-names");
    if (req.method === "GET") {
      if (path.startsWith("u/")) {
        const id = decodeURIComponent(path.slice(2)).toLowerCase().replace(/^@/, "");
        let rec = null;
        if (/^0x[0-9a-f]{40}$/.test(id)) { const a = await s.get("a/" + id); rec = a ? await s.get("n/" + a.name) : null; }
        else { const n = Gh.normName(id); rec = n ? await s.get("n/" + n) : null; }
        // Only the name and the meta-address are public. The wallet stays private.
        return rec ? json({ name: rec.name, meta: rec.meta }) : fail(404, "Nobody by that name on HUSHPAY yet.");
      }
      if (path === "name") { const n = Gh.normName(url.searchParams.get("n")); if (!n) return json({ ok: false }); return json({ ok: !(await s.get("n/" + n)) }); }
      if (path === "health") return json({ ok: true });
      if (path === "net") return json(await network());
      return fail(404, "Unknown endpoint.");
    }
    if (req.method !== "POST") return fail(405, "Use GET or POST.");
    const text = await req.text(); if (text.length > 4000) return fail(413, "Request is too large.");
    let b; try { b = JSON.parse(text); } catch { return fail(400, "Body must be JSON."); }
    if (path === "claim") return claim(b);
    return fail(404, "Unknown endpoint.");
  } catch (e) { console.error(e); return fail(500, "Server error. Try again in a moment."); }
};
export const config = { path: "/api/*" };
