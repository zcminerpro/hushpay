import { CONFIG } from "./config.js";
import * as P from "./hushpay-core.js";

export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
};
export function toast(text, ms = 3200) { document.querySelectorAll(".toast").forEach(t => t.remove()); const t = el("div", { class: "toast", role: "status" }, text); document.body.append(t); setTimeout(() => t.remove(), ms); }
export const short = a => a ? a.slice(0, 4) + "..." + a.slice(-4) : "";
export const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
export const api = async (p, body) => {
  const r = await fetch("/api/" + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({ error: "The HUSHPAY server is not reachable." }));
  if (!r.ok) throw new Error(j.error || "Server answered " + r.status); return j;
};
export const fmt = v => P.fromUnits(v);
export const who = (name, addr) => name ? "@" + name : short(addr);
export const explorer = (kind, id) => `${CONFIG.EXPLORER}/${kind}/${id}`;

// ---------- Solana reads, through the site's own RPC relay (keeps any RPC key off the page) ----------
export async function rpc(method, params = []) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch("/api/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method, params }) });
    if (r.status === 429) { await new Promise(r => setTimeout(r, 700 * (i + 1))); continue; }
    const j = await r.json().catch(() => ({ error: { message: "Solana RPC answered " + r.status } }));
    if (j.error) throw new Error(j.error.message || String(j.error)); return j.result;
  }
  throw new Error("Solana RPC is busy. Try again in a moment.");
}
export const blockhash = async () => (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }])).value.blockhash;
export const balanceOf = async a => BigInt((await rpc("getBalance", [a, { commitment: "confirmed" }])).value);
export async function balances(addrs) {
  const out = [];
  for (let i = 0; i < addrs.length; i += 100) {
    const r = await rpc("getMultipleAccounts", [addrs.slice(i, i + 100), { commitment: "confirmed", encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
    out.push(...r.value.map(a => a ? BigInt(a.lamports) : 0n));
  }
  return out;
}
export async function waitSig(sig) {
  for (let i = 0; i < 90; i++) {
    const r = await rpc("getSignatureStatuses", [[sig]]).catch(() => null), s = r?.value?.[0];
    if (s) { if (s.err) throw new Error("The transaction failed on chain."); if (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized") return s; }
    await new Promise(r => setTimeout(r, 1200));
  }
  throw new Error("Still waiting for the transaction. Check it in the explorer.");
}
export const sendRaw = raw => rpc("sendTransaction", [raw, { encoding: "base64", preflightCommitment: "confirmed" }]);

// ---------- wallet: Phantom, Solflare, Backpack or any injected Solana wallet ----------
export const wallet = () => window.phantom?.solana || window.solflare || window.backpack || window.solana || null;
export async function connect() {
  const w = wallet(); if (!w) throw new Error("No Solana wallet found. Install Phantom or Solflare, or open this page in your wallet app.");
  const r = await w.connect(); const pkey = r?.publicKey || w.publicKey; if (!pkey) throw new Error("The wallet did not share an address.");
  return pkey.toString();
}
export async function signMessage(text, addr) {
  const w = wallet(), r = await w.signMessage(P.utf8(text), "utf8"), sig = new Uint8Array(r.signature || r);
  if (!P.verifySig(text, sig, addr)) throw new Error("The wallet signed with a different account. Switch accounts and try again.");
  return sig;
}
export async function sendTx(tx) {
  const w = wallet(), r = await w.signAndSendTransaction(tx);
  return typeof r === "string" ? r : r.signature;
}
export function why(e) {
  const m = e?.message || String(e);
  if (e?.code === 4001 || /reject|declin|cancel/i.test(m)) return "You declined in the wallet. Nothing happened.";
  if (/insufficient|0x1\b/i.test(m)) return "Not enough SOL for this payment plus the network fee.";
  return m;
}
export function wireChrome() {
  document.querySelectorAll("[data-x]").forEach(a => { if (CONFIG.X_URL) { a.href = CONFIG.X_URL; a.target = "_blank"; a.rel = "noopener"; } else a.remove(); });
  document.querySelectorAll("[data-ca]").forEach(renderCA);
}
// Contract address slot: hidden before launch, address with copy and buy after.
export function renderCA(box) {
  const ca = CONFIG.TOKEN_CA; box.classList.toggle("live", !!ca); box.hidden = !ca;
  if (!ca) { box.replaceChildren(); return; }
  box.replaceChildren(el("span", { class: "lab" }, "CA"), el("span", { class: "val", title: ca }, ca),
    el("button", { class: "cbtn", type: "button", onclick: () => navigator.clipboard.writeText(ca).then(() => toast("Contract address copied"), () => toast(ca, 8000)) }, "Copy"),
    CONFIG.BUY_URL ? el("a", { class: "cbtn buy", href: CONFIG.BUY_URL.replace("{ca}", ca), target: "_blank", rel: "noopener" }, "Buy $HUSHPAY") : "");
}
export async function wireWallet(onChange) {
  const b = document.getElementById("walletBtn"); if (!b) return;
  const show = a => { b.textContent = a ? short(a) : "Connect wallet"; b.classList.toggle("ghost", !!a); onChange && onChange(a); };
  b.onclick = async () => { try { show(await connect()); } catch (e) { toast(why(e)); } };
  const w = wallet(); if (!w) return;
  try { const r = await w.connect({ onlyIfTrusted: true }); show((r?.publicKey || w.publicKey)?.toString() || null); } catch { show(null); }
  w.on?.("accountChanged", k => show(k ? k.toString() : null));
}
// Report a payment to the server right away so receivers see it at once (it is also found on chain later).
export async function announce(sig, extra) { for (let i = 0; i < 6; i++) { try { return await api("announce", { sig, ...extra }); } catch { await new Promise(r => setTimeout(r, 2000)); } } }
