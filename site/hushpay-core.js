// HUSHPAY core: Solana stealth payments on ed25519. Runs in browsers and Node 20+.
// Everything that touches keys happens here, client side.
import { ed25519, sha256, sha512, base58, Transaction, PublicKey, SystemProgram, TransactionInstruction, Buffer } from "./vendor.js";

const enc = new TextEncoder(), dec = new TextDecoder();
export const utf8 = s => enc.encode(s);
export const fromUtf8 = b => dec.decode(b);
export const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
export function unhex(h) { h = h.replace(/^0x/, ""); if (h.length % 2) h = "0" + h; const u = new Uint8Array(h.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return u; }
export function concat(...a) { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }
export function b64(u) { u = new Uint8Array(u); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
export const b58 = u => base58.encode(u);
export const unb58 = s => base58.decode(s);
export { sha256, sha512 };

// ---------- amounts: SOL has 9 decimals ----------
export const DECIMALS = 9;
export function toUnits(str, d = DECIMALS) {
  str = String(str).trim().replace(",", "."); if (!/^\d*\.?\d*$/.test(str) || str === "" || str === ".") throw new Error("Enter a number.");
  const [i, f = ""] = str.split("."); if (f.length > d) throw new Error(`Up to ${d} decimals.`);
  return BigInt(i || "0") * 10n ** BigInt(d) + BigInt((f + "0".repeat(d)).slice(0, d) || "0");
}
export function fromUnits(v, d = DECIMALS, max = 4) {
  v = BigInt(v); const neg = v < 0n; if (neg) v = -v; const base = 10n ** BigInt(d), i = v / base, f = (v % base).toString().padStart(d, "0");
  let fs = f.slice(0, max).replace(/0+$/, ""); if (!fs && v % base && i === 0n) fs = f.replace(/0+$/, "").slice(0, Math.max(max, f.search(/[1-9]/) + 2));
  return (neg ? "-" : "") + i.toString() + (fs ? "." + fs : "");
}

// ---------- ed25519 scalars and points ----------
const Point = ed25519.ExtendedPoint, L = ed25519.CURVE.n, G = Point.BASE;
const mod = (a, m = L) => { const r = a % m; return r >= 0n ? r : r + m; };
const leToBig = u => { let x = 0n; for (let i = u.length - 1; i >= 0; i--) x = (x << 8n) | BigInt(u[i]); return x; };
const bigToLe = (x, n = 32) => { const o = new Uint8Array(n); for (let i = 0; i < n; i++) { o[i] = Number(x & 255n); x >>= 8n; } return o; };
const scalar = (...parts) => { const s = mod(leToBig(sha512(concat(...parts)))); if (s === 0n) throw new Error("Zero scalar."); return s; };
const tagged = (t, ...parts) => concat(utf8(t), ...parts);
const ptBytes = P => P.toRawBytes();
const ptFrom = b => { const P = Point.fromHex(b); P.assertValidity(); if (P.is0() || P.isSmallOrder()) throw new Error("Bad point."); return P; };
export const CURVE_L = L;

// ---------- brand ----------
export const BRAND = "HUSHPAY";
export const KEY = "hushpay";                  // short lowercase tag used in memos and domain separation
export const META_PREFIX = "st:hushpay:";
// Public marker account included (read only, never written) in every payment, so all payments
// can be listed on chain with getSignaturesForAddress. It has no private key and holds nothing.
export const BEACON = b58(sha256(utf8("HUSHPAY stealth beacon v1")));
export const SYSTEM = "11111111111111111111111111111111";
export const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const FEE = 5000n;                      // lamports per signature
export const RENT_MIN = 890880n;               // rent-exempt minimum for a plain system account
export const MIN_PAY = 1_000_000n;             // 0.001 SOL, so every one-time address is a valid account

export const NAME_RE = /^[a-z][a-z0-9_]{2,19}$/;
export const normName = n => { n = String(n || "").trim().toLowerCase().replace(/^@/, ""); return NAME_RE.test(n) ? n : null; };
export const isAddr = a => { try { return typeof a === "string" && unb58(a).length === 32; } catch { return false; } };
export function keyText(addr) { return `HUSHPAY private payments on Solana\n\nSign to open your HUSHPAY vault. This is not a transaction and costs nothing.\nOnly sign this on the HUSHPAY website: anyone holding this signature can spend your private payments.\n\nwallet: ${addr}\nversion: 1`; }
export function claimText(c) { return `HUSHPAY link\n\nname: @${c.name}\nwallet: ${c.addr}\nkeys: ${hex(sha256(utf8(c.meta))).slice(0, 32)}\ntime: ${c.ts}\n\nSigning is free and is not a transaction.`; }
export function verifySig(msg, sig, addr) { try { return ed25519.verify(sig, typeof msg === "string" ? utf8(msg) : msg, unb58(addr)); } catch { return false; } }
export const fingerprint = m => { const h = hex(sha256(utf8(String(m)))); return `${KEY.slice(0, 2).toUpperCase()}-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`.toUpperCase(); };

// ---------- keys from one wallet signature ----------
export function keysFromSig(sig) {
  if (sig.length !== 64) throw new Error("Expected a 64-byte signature.");
  const spend = scalar(tagged(KEY + "-spend"), sig), view = scalar(tagged(KEY + "-view"), sig);
  const k = { spend, view, spendPub: G.multiply(spend), viewPub: G.multiply(view) };
  return k;
}
export function metaAddress(k) {
  return META_PREFIX + b58(concat(ptBytes(k.spendPub), ptBytes(k.viewPub)));
}
export function parseMeta(m) {
  if (typeof m !== "string" || !m.startsWith(META_PREFIX)) throw new Error("Not a " + BRAND + " meta-address.");
  const b = unb58(m.slice(META_PREFIX.length));
  if (b.length !== 64) throw new Error("Meta-address has the wrong length.");
  return { S: ptFrom(b.subarray(0, 32)), V: ptFrom(b.subarray(32, 64)) };
}
export const isMeta = m => { try { parseMeta(m); return true; } catch { return false; } };

// ---------- stealth math ----------
// Payer: random r, R = r·G, shared = r·V, h = H(shared, R), P = S + h·G. P is the one-time address.
// Recipient: shared = v·R, the same h, p = s + h is the private scalar of P.
function derive(sharedPt, R, extra) {
  const sh = ptBytes(sharedPt);
  return {
    h: scalar(tagged(KEY + "/v1/stealth"), extra || new Uint8Array(0), sh, R),
    tag: sha256(concat(tagged(KEY + "/v1/tag"), extra || new Uint8Array(0), sh))[0],
  };
}
export function generateStealth(meta, ephScalar) {
  const { S, V, ek } = parseMeta(meta);
  const r = ephScalar ?? scalar(rand(64)), R = ptBytes(G.multiply(r));
  let extra = null, ct = null;
  const { h, tag } = derive(V.multiply(r), R, extra);
  const P = S.add(G.multiply(h));
  return { stealthAddress: b58(ptBytes(P)), ephemeralPub: b58(R), viewTag: tag, ct };
}
export function checkAnnouncement(keys, ephemeralPub, viewTag, stealthAddress, ct) {
  const R = unb58(ephemeralPub);
  let extra = null;
  const Rp = ptFrom(R), { h, tag } = derive(Rp.multiply(keys.view), R, extra);
  if (tag !== Number(viewTag)) return null;
  const P = keys.spendPub.add(G.multiply(h));
  if (b58(ptBytes(P)) !== stealthAddress) return null;
  return { address: stealthAddress, priv: mod(keys.spend + h) };
}
// Ed25519 signature with a bare scalar (one-time keys have no seed). Standard verification accepts it.
export function signWithScalar(p, msg) {
  const A = ptBytes(G.multiply(p)), prefix = sha512(concat(tagged(KEY + "-nonce"), bigToLe(p))).subarray(0, 32);
  const k = mod(leToBig(sha512(concat(prefix, msg)))), Rb = ptBytes(G.multiply(k));
  const e = mod(leToBig(sha512(concat(Rb, A, msg))));
  return concat(Rb, bigToLe(mod(k + e * p)));
}
export const addressOf = p => b58(ptBytes(G.multiply(p)));

// ---------- memos: the public note of each payment ----------
// "<key>:1:<R>:<tag>" (QUANTPAY adds ":<sha256(ct) in base58>"; the ciphertext itself is too big for a Solana memo).
export function noteText(st) {
  const t = st.viewTag.toString(16).padStart(2, "0");
  return st.ct ? `${KEY}:1:${st.ephemeralPub}:${t}:${b58(sha256(st.ct))}` : `${KEY}:1:${st.ephemeralPub}:${t}`;
}
export function parseNotes(memo) {
  const out = [];
  for (const part of String(memo || "").split(/[;\s]+/)) {
    const m = part.match(new RegExp(`^${KEY}:1:([1-9A-HJ-NP-Za-km-z]{32,44}):([0-9a-f]{2})(?::([1-9A-HJ-NP-Za-km-z]{32,44}))?$`));
    if (m) out.push({ e: m[1], t: parseInt(m[2], 16), ch: m[3] || null });
  }
  return out;
}

// ---------- transactions ----------
const pk = a => new PublicKey(a);
// One payment, or a batch: one transfer per recipient, all notes in one memo, the beacon riding along read only.
export function buildPayTx(payer, items, blockhash) {
  const tx = new Transaction({ feePayer: pk(payer), recentBlockhash: blockhash });
  items.forEach((it, i) => {
    const ix = SystemProgram.transfer({ fromPubkey: pk(payer), toPubkey: pk(it.st.stealthAddress), lamports: BigInt(it.lamports) });
    if (i === 0) ix.keys.push({ pubkey: pk(BEACON), isSigner: false, isWritable: false });
    tx.add(ix);
  });
  tx.add(new TransactionInstruction({ programId: pk(MEMO), keys: [], data: Buffer.from(items.map(it => noteText(it.st)).join(";")) }));
  return tx;
}
export function payTxSize(payer, items) {
  try { return buildPayTx(payer, items, SYSTEM).serializeMessage().length + 1 + 64; } catch { return 9999; }
}
// Withdraw everything from a one-time address: it pays its own fee, so the main wallet is never needed.
export function buildWithdraw(priv, to, balance, blockhash) {
  const from = addressOf(priv), lamports = BigInt(balance) - FEE;
  if (lamports <= 0n) throw new Error("Too small to cover the network fee.");
  const tx = new Transaction({ feePayer: pk(from), recentBlockhash: blockhash });
  tx.add(SystemProgram.transfer({ fromPubkey: pk(from), toPubkey: pk(to), lamports }));
  const msg = tx.serializeMessage();
  tx.addSignature(pk(from), Buffer.from(signWithScalar(priv, new Uint8Array(msg))));
  if (!tx.verifySignatures()) throw new Error("Signature check failed.");
  return { from, lamports, raw: b64(tx.serialize()) };
}
