import * as Gh from "./hushpay-core.js";
import { CONFIG } from "./config.js";
import { $, el, api, toast, why, wireChrome, wireWallet, connect, signMessage, ago, explorer } from "./chain.js";
import { fogText, vaultKeys } from "./fx.js";
wireChrome();
let me = null;
wireWallet(async a => { me = a; if (!a) return; try { const u = await api("u/" + a); showLink(u.name); } catch { } });
function showLink(name) {
  const url = `${location.origin}/@${name}`, box = $("#mine"); box.hidden = false;
  const amt = el("input", { inputmode: "decimal", placeholder: "Amount in SOL", autocomplete: "off", "aria-label": "Invoice amount in SOL" });
  const what = el("input", { placeholder: "What it is for, e.g. Logo design", maxlength: "60", autocomplete: "off", "aria-label": "What the invoice is for" });
  const out = el("div", { class: "addr", style: "margin-top:8px" });
  const make = () => {
    try {
      const v = Gh.toUnits(amt.value || "0"); if (v < Gh.MIN_PAY) throw new Error(`At least ${Gh.fromUnits(Gh.MIN_PAY)} SOL.`);
      const q = new URLSearchParams({ amount: Gh.fromUnits(v, 9, 9) }); if (what.value.trim()) q.set("for", what.value.trim());
      const link = `${url}?${q}`; out.textContent = link; navigator.clipboard.writeText(link).then(() => toast("Invoice link copied"), () => { });
    } catch (x) { out.textContent = x.message; }
  };
  box.replaceChildren(el("b", {}, `Your link: @${name}`), el("div", { class: "addr", style: "margin:6px 0 12px" }, url),
    el("div", { style: "display:flex;gap:10px;flex-wrap:wrap" }, el("button", { class: "btn small", type: "button", onclick: () => navigator.clipboard.writeText(url).then(() => toast("Link copied")) }, "Copy link"), el("a", { class: "btn small ghost", href: "/vault" }, "Open my vault")),
    el("b", { style: "display:block;margin-top:18px" }, "Private invoice"),
    el("div", { class: "invoice", style: "display:grid;grid-template-columns:1fr 2fr auto;gap:8px;margin-top:8px" }, amt, what, el("button", { class: "btn small", type: "button", onclick: make }, "Make link")), out);
}
let t = 0;
$("#claimIn").addEventListener("input", () => {
  clearTimeout(t); const note = $("#claimNote"), n = Gh.normName($("#claimIn").value); note.className = "claimnote";
  if (!$("#claimIn").value) { note.textContent = "Free. Two signatures with your wallet, no transactions."; return; }
  if (!n) { note.className = "claimnote bad"; note.textContent = "3 to 20 letters, digits or _, starting with a letter."; return; }
  t = setTimeout(async () => { try { const r = await api("name?n=" + n); note.className = "claimnote " + (r.ok ? "ok" : "bad"); note.textContent = r.ok ? `@${n} is free.` : `@${n} is taken.`; } catch { } }, 300);
});
$("#claimForm").onsubmit = async e => {
  e.preventDefault(); const note = $("#claimNote"), btn = $("#claimBtn"), name = Gh.normName($("#claimIn").value);
  if (!name) { note.className = "claimnote bad"; note.textContent = "Pick a name first."; $("#claimIn").focus(); return; }
  btn.disabled = true;
  try {
    me = await connect();
    note.className = "claimnote"; note.textContent = "Signature 1 of 2: this creates your private keys.";
    const keys = await vaultKeys(me), meta = Gh.metaAddress(keys), ts = Date.now();
    note.textContent = "Signature 2 of 2: this ties the name to your keys.";
    const sig = await signMessage(Gh.claimText({ name, addr: me, meta, ts }), me);
    await api("claim", { name, addr: me, meta, ts, sig: Gh.b64(sig) });
    note.className = "claimnote ok"; note.textContent = `Done. @${name} is yours.`; showLink(name);
  } catch (x) { note.className = "claimnote bad"; note.textContent = why(x); }
  btn.disabled = false;
};
document.querySelectorAll('a[href="#claimIn"]').forEach(a => a.addEventListener("click", e => { e.preventDefault(); $("#claimIn").scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => $("#claimIn").focus({ preventScroll: true }), 400); }));

// Two views of the same five payments. The stealth addresses are real HUSHPAY math on ed25519, worked out
// here with throwaway demo keys; the recipient view really finds them with the viewing key.
function lens() {
  const keys = Gh.keysFromSig(Gh.rand(64)), meta = Gh.metaAddress(keys);
  const amounts = ["2.5", "0.4", "12", "0.8", "5"];
  const pays = amounts.map(v => {
    const st = Gh.generateStealth(meta), mine = Gh.checkAnnouncement(keys, st.ephemeralPub, st.viewTag, st.stealthAddress);
    return { addr: st.stealthAddress, v, mine: !!mine };
  });
  const total = Gh.fromUnits(pays.reduce((a, p) => a + Gh.toUnits(p.v), 0n));
  const box = $("#lens"), rows = $("#lensRows");
  rows.replaceChildren(...pays.map(p => el("div", { class: "row" },
    el("span", { class: "a" }, fogText(p.addr, "appear")), el("span", { class: "v" }, p.v + " SOL"), el("span", { class: "who" }, "unknown address"))));
  const set = view => {
    const mine = view === "mine"; box.classList.toggle("mine-view", mine);
    box.querySelectorAll(".switch button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
    rows.querySelectorAll(".who").forEach((w, i) => { w.textContent = mine ? (pays[i].mine ? "Casper's, found with the viewing key" : "not Casper's") : "unknown address, no history"; });
    $("#lensSumLab").textContent = mine ? "Casper's private balance" : "Linked to Casper on chain";
    $("#lensSum").textContent = mine ? total + " SOL" : "nothing";
  };
  set("chain");
  let auto = matchMedia("(prefers-reduced-motion: reduce)").matches ? null : setInterval(() => set(box.classList.contains("mine-view") ? "chain" : "mine"), 4800);
  box.querySelectorAll(".switch button").forEach(b => b.addEventListener("click", () => { clearInterval(auto); auto = null; set(b.dataset.view); }));
}
lens();

// Network data, gathered and cached by the server so visitors do not hammer the RPC.
const sol = l => { const x = Number(BigInt(l)) / 1e9; return x === 0 ? "0" : x >= 0.01 ? x.toFixed(4).replace(/0+$/, "").replace(/\.$/, "") : String(parseFloat(x.toPrecision(2))); };
const shortA = a => a.slice(0, 6) + "..." + a.slice(-6);
const fmtDay = (t, y) => new Date(t).toLocaleDateString("en", { month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" });
document.querySelectorAll("[data-addr]").forEach(a => { a.href = explorer("account", a.dataset.addr); a.target = "_blank"; a.rel = "noopener"; });
async function network() {
  let d;
  try { d = await api("net"); } catch {
    $("#netStamp").textContent = "Network data is unavailable right now. Refresh in a minute.";
    $("#ledgerRows").replaceChildren(el("tr", {}, el("td", { colspan: "5", class: "empty" }, "Could not reach Solana. Refresh in a minute.")));
    return;
  }
  const n = x => Number(x).toLocaleString("en"), set = (id, ...k) => $(id).replaceChildren(...k);
  // ticker: the slot runs on from the last reading at Solana's own pace
  const slot = () => d.slot + Math.max(0, Math.floor((Date.now() - d.slotTs) / 1000 / d.slotTime));
  const tick = () => { $("#tkBlock").textContent = n(slot()); };
  tick(); if (!matchMedia("(prefers-reduced-motion: reduce)").matches) setInterval(() => { if (!document.hidden) tick(); }, 400);
  $("#tkBt").textContent = d.slotTime.toFixed(1) + " s";
  $("#tkGas").textContent = sol(d.fee) + " SOL";
  $("#tkTotal").textContent = n(d.total);
  $("#tkLast").textContent = d.last ? ago(d.last) : "none yet";
  $("#netStamp").textContent = "Updated " + ago(d.at) + ", slot " + n(d.slot);
  set("#mTotal", n(d.total));
  set("#mSenders", n(d.senders));
  set("#mWeek", n(d.week));
  set("#mFunded", n(d.funded), el("small", {}, "of " + n(d.total)));
  set("#mCost", sol(d.fee), el("small", {}, "SOL"));
  set("#mFirst", d.first ? fmtDay(d.first) : "none", el("small", {}, d.first ? String(new Date(d.first).getUTCFullYear()) : ""));
  const max = Math.max(1, ...d.days.map(x => x.n)), recent = d.days.length - 7;
  $("#bars").replaceChildren(...d.days.map((x, i) => {
    const b = el("i", { title: `${x.d}: ${x.n} payment${x.n === 1 ? "" : "s"}`, "data-n": String(x.n), class: i >= recent && x.n ? "hot" : "" });
    b.style.height = x.n ? Math.max(4, Math.round(x.n / max * 100)) + "%" : "2px"; return b;
  }));
  $("#capFrom").textContent = d.days.length ? fmtDay(Date.parse(d.days[0].d), true) : "";
  $("#capMax").textContent = "busiest day: " + max;
  $("#capTo").textContent = "today";
  if (!d.recent.length) { set("#ledgerRows", el("tr", {}, el("td", { colspan: "5", class: "empty" }, "No private payments yet. Be the first."))); return; }
  set("#ledgerRows", ...d.recent.map((r, i) => el("tr", { class: i < 3 ? "fresh" : "" },
    el("td", {}, ago(r.t)),
    el("td", { class: "hide-sm" }, el("a", { href: explorer("block", r.slot), target: "_blank", rel: "noopener" }, n(r.slot))),
    el("td", { class: "st" }, el("a", { href: explorer("account", r.st), target: "_blank", rel: "noopener", title: r.st }, shortA(r.st))),
    el("td", {}, el("a", { href: explorer("tx", r.tx), target: "_blank", rel: "noopener", title: r.by }, shortA(r.by))),
    el("td", { class: "num" }, BigInt(r.bal) ? sol(r.bal) : "emptied"))));
}
network();
