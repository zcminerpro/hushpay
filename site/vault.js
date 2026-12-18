import * as Gh from "./hushpay-core.js";
import { $, el, api, toast, short, why, wireChrome, wireWallet, connect, balances, balanceOf, blockhash, sendRaw, fmt, explorer } from "./chain.js";
import { fogText, vaultKeys } from "./fx.js";
wireChrome();
let me = null, keys = null, found = [];
wireWallet(a => { me = a; });
const LS = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

$("#openBtn").onclick = async () => {
  const err = $("#openErr"), btn = $("#openBtn"); err.textContent = ""; btn.disabled = true;
  try {
    me = await connect(); keys = await vaultKeys(me);
    try { const u = await api("u/" + me); $("#linkBox").replaceChildren("Your link: ", el("a", { href: "/@" + u.name, class: "addr" }, `${location.origin}/@${u.name}`)); }
    catch { $("#linkBox").replaceChildren("No link yet. ", el("a", { href: "/" }, "Get one on the home page.")); }
    $("#vault").hidden = false; btn.textContent = "Rescan"; await scan();
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false;
};

// Every note is public. The browser tries each one with the viewing key; the view tag skips most strangers cheaply.
async function scan() {
  const info = $("#scanInfo"), k = "hushpay.scan." + Gh.fingerprint(Gh.metaAddress(keys));
  const state = LS.get(k, { to: 0, found: [] });
  info.textContent = "Reading public notes...";
  const r = await api("notes?from=" + state.to);
  for (let i = 0; i < r.notes.length; i++) {
    const n = r.notes[i];
    if (i % 300 === 299) { info.textContent = `Opening notes: ${i + 1} of ${r.notes.length}...`; await new Promise(r => setTimeout(r)); }
    try { const m = Gh.checkAnnouncement(keys, n.e, n.t, n.st, n.ct); if (m && !state.found.some(f => f.address === m.address)) state.found.push({ address: m.address, e: n.e, t: n.t, ct: n.ct || null, tx: n.tx }); }
    catch { /* malformed note, skip */ }
  }
  state.to = r.head; LS.set(k, state); found = state.found;
  await refresh();
  info.textContent = found.length ? `Found ${found.length} private payment${found.length === 1 ? "" : "s"}.` : "No private payments yet. Share your link.";
}
async function refresh() {
  const bal = found.length ? await balances(found.map(f => f.address)) : [];
  let total = 0n; const box = $("#ghosts"); box.replaceChildren();
  found.forEach((f, i) => {
    f.bal = bal[i]; total += f.bal;
    box.append(el("div", { class: "ghostrow" }, fogText(f.address, "appear"), el("b", {}, fmt(f.bal) + " SOL"), el("small", {}, f.bal ? "one-time address, only you can open it" : "already withdrawn")));
  });
  $("#total").textContent = fmt(total) + " SOL";
  $("#wForm").hidden = total === 0n;
}
$("#dest").addEventListener("input", () => { $("#destWarn").hidden = $("#dest").value.trim() !== me; });

$("#wForm").onsubmit = async e => {
  e.preventDefault(); const err = $("#wErr"), log = $("#wLog"), btn = $("#wBtn"); err.textContent = ""; log.textContent = "";
  const dest = $("#dest").value.trim();
  if (!Gh.isAddr(dest)) { err.textContent = "Enter the Solana address to withdraw to."; return; }
  btn.disabled = true;
  try {
    let destBal = await balanceOf(dest);
    for (const f of found.filter(f => f.bal > Gh.FEE)) {
      const m = Gh.checkAnnouncement(keys, f.e, f.t, f.address, f.ct);
      if (!m) { log.textContent += `${short(f.address)}: could not rebuild the key, skipped\n`; continue; }
      const amount = f.bal - Gh.FEE;
      if (destBal === 0n && amount < Gh.RENT_MIN) { log.textContent += `${short(f.address)}: ${fmt(amount)} SOL is below the minimum for a new address, skipped\n`; continue; }
      const w = Gh.buildWithdraw(m.priv, dest, f.bal, await blockhash());
      const sig = await sendRaw(w.raw); destBal += w.lamports;
      log.append(`${short(f.address)}: ${fmt(w.lamports)} SOL sent, `, el("a", { href: explorer("tx", sig), target: "_blank", rel: "noopener" }, "tx " + short(sig)), "\n");
    }
    await new Promise(r => setTimeout(r, 3000)); await refresh();
    toast("Withdrawn. Each one-time address paid its own network fee.");
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false;
};
