import * as Gh from "./hushpay-core.js";
import { $, el, api, toast, short, why, wireChrome, wireWallet, connect, balanceOf, blockhash, sendTx, waitSig, announce, fmt, explorer } from "./chain.js";
import { fogText } from "./fx.js";
wireChrome(); wireWallet();
const MAX_TOTAL = 300;
let plan = null;

// Turn one line into { raw, value }.
function parseLine(line, each) {
  const parts = line.trim().split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return null;
  const who = parts[0], amt = parts[1] ?? each;
  if (!amt) throw new Error(`No amount for ${who}. Add one, or fill in the amount for lines without one.`);
  let value; try { value = Gh.toUnits(String(amt).replace(/sol$/i, "")); } catch { throw new Error(`"${amt}" is not an amount (${who}).`); }
  if (value < Gh.MIN_PAY) throw new Error(`Amount for ${who} must be at least ${fmt(Gh.MIN_PAY)} SOL.`);
  return { raw: who, value };
}
// Find the meta-address for a HUSHPAY name, a meta-address, or a wallet that has a HUSHPAY name.
async function resolve(who) {
  if (who.startsWith(Gh.META_PREFIX)) { Gh.parseMeta(who); return { meta: who, label: Gh.fingerprint(who) }; }
  if (Gh.isAddr(who)) {
    try { const u = await api("u/" + who); return { meta: u.meta, label: short(who) }; }
    catch { throw new Error("this wallet has no HUSHPAY link yet, so it cannot be paid privately"); }
  }
  const name = Gh.normName(who); if (!name) throw new Error("not a HUSHPAY name, meta-address or wallet");
  const u = await api("u/" + name); Gh.parseMeta(u.meta); return { meta: u.meta, label: "@" + u.name };
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }
// Pack recipients into as few Solana transactions as fit the 1,232-byte limit.
function batches(payer, items) {
  const out = []; let cur = [];
  for (const it of items) { if (cur.length && Gh.payTxSize(payer, [...cur, it]) > 1232) { out.push(cur); cur = []; } cur.push(it); }
  if (cur.length) out.push(cur); return out;
}

$("#dropForm").onsubmit = async e => {
  e.preventDefault(); const err = $("#dropErr"); err.textContent = ""; $("#preview").hidden = true; $("#log").textContent = ""; plan = null;
  const btn = $("#checkBtn"); btn.disabled = true; btn.textContent = "Checking...";
  try {
    const each = $("#each").value.trim();
    const lines = $("#list").value.split("\n").map(l => parseLine(l, each)).filter(Boolean);
    if (!lines.length) throw new Error("Add at least one recipient.");
    if (lines.length > MAX_TOTAL) throw new Error(`Up to ${MAX_TOTAL} recipients per payout.`);
    const rows = await pool(lines, 6, async l => { try { return { ...l, ...(await resolve(l.raw)), ok: true }; } catch (x) { return { ...l, ok: false, why: x.message || String(x) }; } });
    const good = rows.filter(r => r.ok), total = good.reduce((a, r) => a + r.value, 0n);
    $("#rows").replaceChildren(...rows.map(r => el("div", { class: "droprow" + (r.ok ? "" : " bad") },
      el("span", { class: "who" }, r.ok ? r.label : r.raw), el("b", {}, fmt(r.value) + " SOL"),
      el("small", {}, r.ok ? "gets a fresh one-time address" : "skipped: " + r.why))));
    const txs = good.length ? batches(Gh.SYSTEM, good.map(r => ({ st: Gh.generateStealth(r.meta), lamports: r.value }))).length : 0;
    $("#sumInfo").textContent = `${good.length} of ${rows.length} recipients` + (txs > 1 ? `, ${txs} transactions` : ", one transaction");
    $("#sumTotal").textContent = fmt(total) + " SOL";
    $("#sendBtn").disabled = !good.length; $("#sendBtn").textContent = good.length ? `Send ${good.length} private payment${good.length === 1 ? "" : "s"}` : "Nobody to pay";
    $("#gasInfo").textContent = `Network fee: ${Gh.fromUnits(Gh.FEE * BigInt(txs), 9, 9)} SOL on top of the amounts. HUSHPAY takes nothing.`;
    $("#preview").hidden = false; plan = { good, total };
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false; btn.textContent = "Check list";
};

$("#sendBtn").onclick = async () => {
  if (!plan) return; const err = $("#dropErr"), btn = $("#sendBtn"), log = $("#log"); err.textContent = ""; log.textContent = "";
  btn.disabled = true;
  try {
    btn.textContent = "Connecting...";
    const me = await connect();
    const bal = await balanceOf(me); if (bal < plan.total + 20n * Gh.FEE) throw new Error(`Your wallet has ${fmt(bal)} SOL. This payout needs ${fmt(plan.total)} SOL plus the network fee.`);
    const groups = batches(me, plan.good.map(r => ({ ...r, st: Gh.generateStealth(r.meta), lamports: r.value }))), done = [];
    for (let i = 0; i < groups.length; i++) {
      const part = groups[i], value = part.reduce((a, r) => a + r.value, 0n);
      btn.textContent = `Confirm in your wallet (${i + 1} of ${groups.length})...`;
      const sig = await sendTx(Gh.buildPayTx(me, part, await blockhash()));
      btn.textContent = "Sending quietly...";
      await waitSig(sig); announce(sig);
      log.append(`Transaction ${i + 1} of ${groups.length}: ${part.length} payments, ${fmt(value)} SOL, `, el("a", { href: explorer("tx", sig), target: "_blank", rel: "noopener" }, "tx " + short(sig)), "\n");
      done.push(...part);
    }
    const box = el("div", { class: "sent" }, el("b", {}, `${done.length} private payments sent. Each landed somewhere new:`),
      ...done.slice(0, 12).map((r, k) => el("div", { class: "droprow" }, el("span", { class: "who" }, r.label), el("b", {}, fmt(r.value) + " SOL"), el("small", {}, fogText(r.st.stealthAddress, "dissolve", 1400 + k * 120)))),
      done.length > 12 ? el("p", { class: "note" }, `and ${done.length - 12} more`) : "");
    log.after(box);
    toast("Payout sent privately."); plan = null; $("#preview").hidden = true;
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false; btn.textContent = "Send privately";
};
