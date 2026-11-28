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
export const short = a => a ? a.slice(0, 6) + "..." + a.slice(-4) : "";
export const ago = t => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
export const left = t => { const s = (t - Date.now()) / 1000; if (s <= 0) return "expired"; return s < 3600 ? `${Math.ceil(s / 60)} min left` : s < 86400 ? `${Math.floor(s / 3600)} h left` : `${Math.floor(s / 86400)} d left`; };
export const api = async (p, body) => {
  const r = await fetch("/api/" + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({ error: "The deal board is not reachable." }));
  if (!r.ok) throw new Error(j.error || "Board answered " + r.status); return j;
};

// ---------- chain reads ----------
export async function rpc(method, params) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(CONFIG.RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    if (r.status === 429) { await new Promise(r => setTimeout(r, 700 * (i + 1))); continue; }
    const j = await r.json(); if (j.error) { const e = new Error(j.error.message); e.data = j.error.data; throw e; } return j.result;
  }
  throw new Error("The chain RPC is busy. Try again in a moment.");
}
export const ethCall = (to, data, from) => rpc("eth_call", [{ to, data, ...(from ? { from } : {}) }, "latest"]);
function decodeStr(h) {
  try {
    if (h && h.length === 66) return decodeURIComponent(h.slice(2).replace(/(00)+$/, "").replace(/(..)/g, "%$1"));
    const len = parseInt(h.slice(66, 130), 16); return decodeURIComponent(h.slice(130, 130 + len * 2).replace(/(..)/g, "%$1"));
  } catch { return ""; }
}
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, n);
const tokCache = new Map();
export async function token(addr) {
  addr = addr.toLowerCase(); if (tokCache.has(addr)) return tokCache.get(addr);
  const [sym, dec, name] = await Promise.all([ethCall(addr, "0x95d89b41"), ethCall(addr, "0x313ce567"), ethCall(addr, "0x06fdde03")]);
  const t = { token: addr, sym: clean(decodeStr(sym), 16), dec: Number(BigInt(dec)), name: clean(decodeStr(name), 40) };
  tokCache.set(addr, t); return t;
}
export const balanceOf = async (tok, who) => tok ? P.words(await ethCall(tok, P.callBalance(who)))[0] : BigInt(await rpc("eth_getBalance", [who, "latest"]));

// ---------- wallet ----------
export const eth = () => window.ethereum;
export async function connect() {
  if (!eth()) throw new Error("No browser wallet found. Install MetaMask or Rabby, or open this page in your wallet app.");
  const [a] = await eth().request({ method: "eth_requestAccounts" }); return a.toLowerCase();
}
const CHAIN_HEX = "0x" + CONFIG.CHAIN_ID.toString(16);
export async function ensureChain() {
  const c = await eth().request({ method: "eth_chainId" }); if (c.toLowerCase() === CHAIN_HEX) return;
  try { await eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] }); }
  catch (e) {
    if (e.code !== 4902) throw e;
    await eth().request({ method: "wallet_addEthereumChain", params: [{ chainId: CHAIN_HEX, chainName: CONFIG.CHAIN_NAME, nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: [CONFIG.RPC], blockExplorerUrls: [CONFIG.EXPLORER] }] });
  }
}
export async function sendTx(from, to, data, value = 0n) {
  return eth().request({ method: "eth_sendTransaction", params: [{ from, to, data, ...(value ? { value: "0x" + value.toString(16) } : {}) }] });
}
export async function waitTx(hash) {
  for (let i = 0; i < 120; i++) { const r = await rpc("eth_getTransactionReceipt", [hash]).catch(() => null); if (r) { if (r.status !== "0x1") throw new Error("The transaction failed on chain."); return r; } await new Promise(r => setTimeout(r, 1500)); }
  throw new Error("Still waiting for the transaction. Check it in the explorer.");
}
const ERR = {};
export function why(e) {
  if (e?.code === 4001) return "You declined in the wallet. Nothing happened.";
  const d = String(e?.data?.data || e?.data || e?.error?.data || "").slice(0, 10);
  return ERR[d] || e?.message || String(e);
}
export function wireChrome() {
  document.querySelectorAll("[data-x]").forEach(a => { if (CONFIG.X_URL) { a.href = CONFIG.X_URL; a.target = "_blank"; a.rel = "noopener"; } else a.remove(); });
  document.querySelectorAll("[data-ca]").forEach(renderCA);
}
export const fmt = (v, dec = 18) => P.fromUnits(v, dec);
export const who = (name, addr) => name ? "@" + name : short(addr);
// Contract address slot: reserved before launch, address with copy and buy after.
export function renderCA(box) {
  const ca = CONFIG.TOKEN_CA; box.classList.toggle("live", !!ca);
  if (!ca) { box.replaceChildren(el("span", { class: "lab" }, "CA"), el("span", { class: "val" }, "$HUSHPAY contract address appears here at launch")); return; }
  box.replaceChildren(el("span", { class: "lab" }, "CA"), el("span", { class: "val", title: ca }, ca),
    el("button", { class: "cbtn", type: "button", onclick: () => navigator.clipboard.writeText(ca).then(() => toast("Contract address copied"), () => toast(ca, 8000)) }, "Copy"),
    ...(CONFIG.BUY_URL ? [el("a", { class: "cbtn buy", href: CONFIG.BUY_URL, target: "_blank", rel: "noopener" }, "Buy")] : []));
}
export async function wireWallet(onChange) {
  const b = document.getElementById("walletBtn"); if (!b) return;
  const show = a => { b.textContent = a ? short(a) : "Connect wallet"; b.classList.toggle("ghost", !!a); onChange && onChange(a); };
  b.onclick = async () => { try { show(await connect()); } catch (e) { toast(why(e)); } };
  if (eth()) { try { const [a] = await eth().request({ method: "eth_accounts" }); show(a ? a.toLowerCase() : null); } catch { } eth().on?.("accountsChanged", a => show(a[0] ? a[0].toLowerCase() : null)); }
}
