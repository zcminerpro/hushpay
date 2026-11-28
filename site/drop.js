import * as Gh from "./hushpay-core.js";
import { CONFIG } from "./config.js";
import { $, el, api, toast, short, why, wireChrome, wireWallet, connect, ensureChain, balanceOf, sendTx, waitTx, fmt, ethCall, rpc } from "./chain.js";
import { fogText } from "./fx.js";
wireChrome(); wireWallet();
const MAX_PER_TX = 100, MAX_TOTAL = 500;
let plan = null;

// Turn one line into { raw, who, amount }.
function parseLine(line, each) {
  const parts = line.trim().split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return null;
  const who = parts[0], amt = parts[1] ?? each;
  if (!amt) throw new Error(`No amount for ${who}. Add one, or fill in the amount for lines without one.`);
  let value; try { value = Gh.toUnits(String(amt).replace(/hype$/i, ""), 18); } catch { throw new Error(`"${amt}" is not an amount (${who}).`); }
  if (value <= 0n) throw new Error(`Amount for ${who} must be more than 0.`);
  return { raw: who, value };
}
// Find the stealth meta-address for a name, a meta-address or a registered wallet.
async function resolve(who) {
  if (/^st:eth:0x[0-9a-f]{132}$/i.test(who)) { Gh.parseMeta(who); return { meta: who.toLowerCase(), label: short(who.slice(9)) + " (meta)" }; }
  if (/^0x[0-9a-f]{40}$/i.test(who)) {
    const b = Gh.decodeBytes(await ethCall(Gh.REGISTRY, Gh.callMetaOf(who.toLowerCase())));
    if (b.length !== 2 + 132) throw new Error("this wallet has no stealth meta-address registered, so it cannot be paid privately");
    return { meta: "st:eth:" + b, label: short(who) };
  }
  const name = who.replace(/^@/, "").toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,19}$/.test(name)) throw new Error("not a HUSHPAY name, meta-address or wallet");
  const u = await api("u/" + name); Gh.parseMeta(u.meta); return { meta: u.meta, label: "@" + u.name };
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }

$("#dropForm").onsubmit = async e => {
  e.preventDefault(); const err = $("#dropErr"); err.textContent = ""; $("#preview").hidden = true; $("#log").textContent = ""; plan = null;
  const btn = $("#checkBtn"); btn.disabled = true; btn.textContent = "Checking...";
  try {
    const each = $("#each").value.trim();
    const lines = $("#list").value.split("\n").map(l => parseLine(l, each)).filter(Boolean);
    if (!lines.length) throw new Error("Add at least one recipient.");
    if (lines.length > MAX_TOTAL) throw new Error(`Up to ${MAX_TOTAL} recipients per drop.`);
    const rows = await pool(lines, 6, async l => { try { return { ...l, ...(await resolve(l.raw)), ok: true }; } catch (x) { return { ...l, ok: false, why: x.message || String(x) }; } });
    const good = rows.filter(r => r.ok), total = good.reduce((a, r) => a + r.value, 0n);
    $("#rows").replaceChildren(...rows.map(r => el("div", { class: "droprow" + (r.ok ? "" : " bad") },
      el("span", { class: "who" }, r.ok ? r.label : r.raw), el("b", {}, fmt(r.value) + " HYPE"),
      el("small", {}, r.ok ? "gets a fresh one-time address" : "skipped: " + r.why))));
    const txs = Math.ceil(good.length / MAX_PER_TX);
    $("#sumInfo").textContent = `${good.length} of ${rows.length} recipients` + (txs > 1 ? `, ${txs} transactions` : ", one transaction");
    $("#sumTotal").textContent = fmt(total) + " HYPE";
    $("#sendBtn").disabled = !good.length; $("#sendBtn").textContent = good.length ? `Send ${good.length} private payment${good.length === 1 ? "" : "s"}` : "Nobody to pay";
    const gp = BigInt(await rpc("eth_gasPrice", []).catch(() => "0x1dcd6500")), fee = gp * BigInt(56000 * good.length + 25000 * txs);
    $("#gasInfo").textContent = `Network fee: about ${Gh.fromUnits(fee, 18, 7)} HYPE on top of the amounts. HUSHPAY takes nothing.`;
    $("#preview").hidden = false; plan = { good, total };
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false; btn.textContent = "Check list";
};

$("#sendBtn").onclick = async () => {
  if (!plan) return; const err = $("#dropErr"), btn = $("#sendBtn"), log = $("#log"); err.textContent = ""; log.textContent = "";
  btn.disabled = true;
  try {
    btn.textContent = "Connecting...";
    const me = await connect(); await ensureChain();
    const bal = await balanceOf(null, me); if (bal < plan.total) throw new Error(`Your wallet has ${fmt(bal)} HYPE. This drop needs ${fmt(plan.total)} HYPE plus gas.`);
    const done = [];
    for (let i = 0; i < plan.good.length; i += MAX_PER_TX) {
      const part = plan.good.slice(i, i + MAX_PER_TX).map(r => ({ ...r, st: Gh.generateStealth(r.meta) }));
      const value = part.reduce((a, r) => a + r.value, 0n), n = i / MAX_PER_TX + 1, of = Math.ceil(plan.good.length / MAX_PER_TX);
      btn.textContent = `Confirm in your wallet (${n} of ${of})...`;
      const hash = await sendTx(me, Gh.MULTICALL, Gh.callDrop(part), value);
      btn.textContent = "Sending quietly...";
      await waitTx(hash);
      log.textContent += `Transaction ${n} of ${of}: ${part.length} payments, ${fmt(value)} HYPE, tx ${short(hash)}\n`;
      done.push(...part);
    }
    const box = el("div", { class: "sent" }, el("b", {}, `${done.length} private payments sent. Each landed somewhere new:`),
      ...done.slice(0, 12).map((r, k) => el("div", { class: "droprow" }, el("span", { class: "who" }, r.label), el("b", {}, fmt(r.value) + " HYPE"), el("small", {}, fogText(r.st.stealthAddress, "dissolve", 1400 + k * 120)))),
      done.length > 12 ? el("p", { class: "note" }, `and ${done.length - 12} more`) : "");
    log.after(box);
    toast("Drop sent privately."); plan = null; $("#preview").hidden = true;
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false; btn.textContent = "Send privately";
};
