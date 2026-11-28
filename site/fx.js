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
import { eth } from "./chain.js";
export async function vaultKeys(addr, { ask = true } = {}) {
  let sig = null; try { sig = sessionStorage.getItem("hushpay.sig." + addr); } catch { }
  if (!sig && ask) {
    sig = await eth().request({ method: "personal_sign", params: ["0x" + Gh.hex(Gh.utf8(Gh.keyText(addr))), addr] });
    if (Gh.recoverAddress(Gh.keyText(addr), sig) !== addr) throw new Error("The wallet signed with a different address. Switch accounts and try again.");
    try { sessionStorage.setItem("hushpay.sig." + addr, sig); } catch { }
  }
  return sig ? Gh.keysFromSig(sig) : null;
}
