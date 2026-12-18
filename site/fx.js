// Text that appears out of fog, or dissolves into it.
import { el } from "./chain.js";
export function fogText(text, mode = "dissolve", wait = 1600) {
  const s = el("span", { class: "addr " + mode, "aria-label": text });
  s.style.setProperty("--wait", wait + "ms");
  [...text].forEach((c, i) => { const x = el("span", { "aria-hidden": "true" }, c); x.style.setProperty("--d", String(Math.round(Math.random() * 900 + i * 8))); s.append(x); });
  return s;
}
// Keys are derived from one wallet signature, kept only for this browser tab.
import * as Gh from "./hushpay-core.js";
import { signMessage } from "./chain.js";
export async function vaultKeys(addr, { ask = true } = {}) {
  let sig = null; try { const s = sessionStorage.getItem("hushpay.sig." + addr); if (s) sig = Gh.unb64(s); } catch { }
  if (!sig && ask) {
    sig = await signMessage(Gh.keyText(addr), addr);
    try { sessionStorage.setItem("hushpay.sig." + addr, Gh.b64(sig)); } catch { }
  }
  return sig ? Gh.keysFromSig(sig) : null;
}
