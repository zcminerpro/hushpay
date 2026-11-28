import * as Gh from "./hushpay-core.js";
import { $, el, api, toast, short, why, wireChrome, wireWallet, connect, ensureChain, balanceOf, sendTx, waitTx, fmt } from "./chain.js";
import { fogText } from "./fx.js";
wireChrome(); wireWallet();
const id = (decodeURIComponent(location.pathname).match(/^\/@([^/]+)/) || [])[1];
let target = null;
(async () => {
  try {
    target = await api("u/" + id); Gh.parseMeta(target.meta);
    $("#name").textContent = "Pay @" + target.name + " privately"; document.title = `HUSHPAY: pay @${target.name}`;
    $("#meta").textContent = target.meta; $("#metaBox").hidden = false;
  } catch (e) { $("#name").textContent = "Not found"; $("#lede").textContent = e.message || "This link does not exist."; $("#payForm").hidden = true; }
})();
$("#quick").addEventListener("click", e => { if (e.target.dataset.v) $("#amt").value = e.target.dataset.v; });
$("#payForm").onsubmit = async e => {
  e.preventDefault(); const err = $("#payErr"), btn = $("#payBtn"); err.textContent = "";
  try {
    const value = Gh.toUnits($("#amt").value || "0", 18); if (!value) throw new Error("Enter an amount.");
    btn.disabled = true; btn.textContent = "Connecting...";
    const me = await connect(); await ensureChain();
    const bal = await balanceOf(null, me); if (bal < value) throw new Error(`Your wallet has ${fmt(bal)} HYPE, not enough for this plus gas.`);
    const st = Gh.generateStealth(target.meta);
    btn.textContent = "Confirm in your wallet...";
    const hash = await sendTx(me, Gh.MULTICALL, Gh.callPay(st, value), value);
    btn.textContent = "Vanishing...";
    await waitTx(hash);
    const box = $("#sent"); box.hidden = false;
    box.replaceChildren(el("b", {}, `${fmt(value)} HYPE sent to a one-time address:`), fogText(st.stealthAddress, "dissolve", 1800),
      el("p", { class: "note", style: "margin:6px 0 0" }, `Only @${target.name} can open it. On chain it looks like a stranger.`));
    $("#amt").value = ""; toast("Sent privately.");
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false; btn.textContent = "Pay privately";
};
