import * as Gh from "./hushpay-core.js";
import { $, el, api, toast, why, wireChrome, wireWallet, connect, balanceOf, blockhash, sendTx, waitSig, announce, fmt, explorer } from "./chain.js";
import { fogText } from "./fx.js";
wireChrome(); wireWallet();
const id = (decodeURIComponent(location.pathname).match(/^\/@([^/]+)/) || [])[1];
let target = null;
(async () => {
  try {
    target = await api("u/" + id); Gh.parseMeta(target.meta);
    $("#name").textContent = "Pay @" + target.name + " privately"; document.title = `HUSHPAY: pay @${target.name}`;
    $("#meta").textContent = target.meta; $("#metaBox").hidden = false;
    // Invoice link: /@name?amount=1.5&for=Logo%20design fixes the amount and shows what it is for.
    const q = new URLSearchParams(location.search), a = q.get("amount"), f = (q.get("for") || "").replace(/[\u0000-\u001f]/g, "").slice(0, 60);
    if (a) { try { Gh.toUnits(a); $("#amt").value = a; $("#amt").readOnly = true; $("#quick").hidden = true; } catch { } }
    if (a || f) {
      $("#name").textContent = `Invoice from @${target.name}`; $("#cardhead").textContent = "Private invoice";
      $("#invoice").hidden = false; $("#invFor").textContent = f || "Payment"; $("#invAmt").textContent = a ? a + " SOL" : "any amount";
      $("#payBtn").textContent = "Pay invoice privately";
    }
  } catch (e) { $("#name").textContent = "Not found"; $("#lede").textContent = e.message || "This link does not exist."; $("#payForm").hidden = true; }
})();
$("#quick").addEventListener("click", e => { if (e.target.dataset.v) $("#amt").value = e.target.dataset.v; });
$("#payForm").onsubmit = async e => {
  e.preventDefault(); const err = $("#payErr"), btn = $("#payBtn"); err.textContent = "";
  try {
    const value = Gh.toUnits($("#amt").value || "0"); if (!value) throw new Error("Enter an amount.");
    if (value < Gh.MIN_PAY) throw new Error(`The smallest private payment is ${fmt(Gh.MIN_PAY)} SOL, so the one-time address is a valid Solana account.`);
    btn.disabled = true; btn.textContent = "Connecting...";
    const me = await connect();
    const bal = await balanceOf(me); if (bal < value + 2n * Gh.FEE) throw new Error(`Your wallet has ${fmt(bal)} SOL, not enough for this plus the network fee.`);
    const st = Gh.generateStealth(target.meta);
    btn.textContent = "Confirm in your wallet...";
    const sig = await sendTx(Gh.buildPayTx(me, [{ st, lamports: value }], await blockhash()));
    btn.textContent = "Vanishing...";
    await waitSig(sig); announce(sig);
    const box = $("#sent"); box.hidden = false;
    box.replaceChildren(el("b", {}, `${fmt(value)} SOL sent to a one-time address:`), fogText(st.stealthAddress, "dissolve", 1800),
      el("p", { class: "note", style: "margin:6px 0 0" }, `Only @${target.name} can open it. On chain it looks like a stranger. `, el("a", { href: explorer("tx", sig), target: "_blank", rel: "noopener" }, "View transaction")));
    if (!$("#amt").readOnly) $("#amt").value = ""; toast("Sent privately.");
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false; btn.textContent = $("#invoice").hidden ? "Pay privately" : "Pay invoice privately";
};
