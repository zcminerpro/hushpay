// HUSHPAY core: private payments on Elysium with ERC-5564 stealth addresses (scheme 1, secp256k1, view tags). Runs in browsers and Node 20+, no dependencies.
const S = globalThis.crypto.subtle;
const enc = new TextEncoder(), dec = new TextDecoder();
// ---------- bytes ----------
export const utf8 = s => enc.encode(s);
export const fromUtf8 = b => dec.decode(b);
export const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
export function b64(u) { u = new Uint8Array(u); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
export const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
export function unhex(h) { h = h.replace(/^0x/, ""); if (h.length % 2) h = "0" + h; const u = new Uint8Array(h.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return u; }
export function concat(...a) { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }
export async function sha256(u) { return new Uint8Array(await S.digest("SHA-256", u)); }

// ---------- keccak-256 ----------
const M64 = (1n << 64n) - 1n, ROT = new Array(25).fill(0), RC = [];
{
  let x = 1, y = 0;
  for (let t = 0; t < 24; t++) { ROT[x + 5 * y] = ((t + 1) * (t + 2) / 2) % 64; [x, y] = [y, (2 * x + 3 * y) % 5]; }
  const bit = t => { let R = 1; for (let i = 0; i < t % 255; i++) { R <<= 1; if (R & 0x100) R ^= 0x171; } return R & 1; };
  for (let i = 0; i < 24; i++) { let c = 0n; for (let j = 0; j < 7; j++) if (bit(j + 7 * i)) c |= 1n << BigInt((1 << j) - 1); RC.push(c); }
}
const rotl = (v, n) => n ? ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64 : v;
function keccakF(s) {
  const C = new Array(5), B = new Array(25);
  for (let r = 0; r < 24; r++) {
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) { const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) s[x + y] ^= D; }
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x++) s[x + y] = B[x + y] ^ ((~B[(x + 1) % 5 + y] & M64) & B[(x + 2) % 5 + y]);
    s[0] ^= RC[r];
  }
}
export function keccak256(data) {
  if (typeof data === "string") data = utf8(data);
  const rate = 136, padded = new Uint8Array(Math.floor(data.length / rate) * rate + rate);
  padded.set(data); padded[data.length] ^= 0x01; padded[padded.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let o = 0; o < padded.length; o += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(padded[o + i * 8 + b]); s[i] ^= v; }
    keccakF(s);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) { let v = s[i]; for (let b = 0; b < 8; b++) { out[i * 8 + b] = Number(v & 0xffn); v >>= 8n; } }
  return out;
}

// ---------- secp256k1 (only what wallet-signature recovery needs) ----------
const P = 2n ** 256n - 2n ** 32n - 977n;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => ((a % m) + m) % m;
function inv(a, m) { let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return mod(s0, m); }
function powmod(b, e, m) { let r = 1n; b = mod(b, m); while (e) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
// Jacobian coordinates
function jdbl([X, Y, Z]) { if (!Y) return [0n, 1n, 0n]; const A = X * X % P, B = Y * Y % P, C = B * B % P, D = mod(2n * (mod((X + B) ** 2n - A - C, P)), P), E = 3n * A % P, F = E * E % P; const X3 = mod(F - 2n * D, P); return [X3, mod(E * (D - X3) - 8n * C, P), 2n * Y * Z % P]; }
function jadd(p, q) {
  if (!p[2]) return q; if (!q[2]) return p;
  const [X1, Y1, Z1] = p, [X2, Y2, Z2] = q, Z1Z1 = Z1 * Z1 % P, Z2Z2 = Z2 * Z2 % P;
  const U1 = X1 * Z2Z2 % P, U2 = X2 * Z1Z1 % P, S1 = Y1 * Z2 % P * Z2Z2 % P, S2 = Y2 * Z1 % P * Z1Z1 % P;
  if (U1 === U2) return S1 === S2 ? jdbl(p) : [0n, 1n, 0n];
  const H = mod(U2 - U1, P), R = mod(S2 - S1, P), HH = H * H % P, HHH = H * HH % P, V = U1 * HH % P;
  const X3 = mod(R * R - HHH - 2n * V, P);
  return [X3, mod(R * (V - X3) - S1 * HHH, P), Z1 * Z2 % P * H % P];
}
function jmul(pt, k) { let r = [0n, 1n, 0n], a = [pt[0], pt[1], 1n]; while (k) { if (k & 1n) r = jadd(r, a); a = jdbl(a); k >>= 1n; } return r; }
function toAffine([X, Y, Z]) { if (!Z) return null; const zi = inv(Z, P), z2 = zi * zi % P; return [X * z2 % P, Y * z2 % P * zi % P]; }
const big = u => BigInt("0x" + (hex(u) || "0"));
const be32 = n => unhex(n.toString(16).padStart(64, "0"));
export function pubToAddress([x, y]) { return "0x" + hex(keccak256(concat(be32(x), be32(y))).subarray(12)); }
export function privToAddress(d) { return pubToAddress(toAffine(jmul(G, typeof d === "bigint" ? d : big(d)))); }
export function personalHash(msg) { const m = typeof msg === "string" ? utf8(msg) : msg; return keccak256(concat(utf8("\x19Ethereum Signed Message:\n" + m.length), m)); }
// Returns the lower-case 0x address that produced an Ethereum personal_sign signature, or null.
export function recoverAddress(msg, sigHex) {
  try {
    const sig = unhex(sigHex); if (sig.length !== 65) return null;
    const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32, 64)); let v = sig[64]; if (v >= 27) v -= 27;
    if (v > 1 || !r || r >= N || !s || s >= N) return null;
    const e = big(personalHash(msg)) % N, x = r;
    let y = powmod((x * x % P * x + 7n) % P, (P + 1n) / 4n, P);
    if ((y * y - (x * x * x + 7n)) % P !== 0n) return null;
    if (Number(y & 1n) !== v) y = P - y;
    const ri = inv(r, N), Q = toAffine(jadd(jmul([x, y], s * ri % N), jmul(G, mod(-e * ri, N))));
    return Q ? pubToAddress(Q) : null;
  } catch { return null; }
}

// ---------- raw-digest ECDSA (wallet signatures over EIP-712 digests) ----------
export function recoverDigest(digest, sigHex) {
  try {
    const sig = unhex(sigHex); if (sig.length !== 65) return null;
    const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32, 64)); let v = sig[64]; if (v >= 27) v -= 27;
    if (v > 1 || !r || r >= N || !s || s >= N) return null;
    const e = big(digest) % N; let y = powmod((r * r % P * r + 7n) % P, (P + 1n) / 4n, P);
    if (Number(y & 1n) !== v) y = P - y;
    const ri = inv(r, N), Q = toAffine(jadd(jmul([r, y], s * ri % N), jmul(G, mod(-e * ri, N))));
    return Q ? pubToAddress(Q) : null;
  } catch { return null; }
}
// Test helper only: sign a digest with a private key (random nonce, low-s).
export function signDigest(d, digest) {
  d = BigInt(d); const e = big(digest) % N;
  for (;;) {
    const k = big(rand(32)) % N; if (!k) continue;
    const R = toAffine(jmul(G, k)); const r = R[0] % N; if (!r) continue;
    let s = inv(k, N) * (e + r * d) % N; if (!s) continue;
    let v = Number(R[1] & 1n); if (s > N / 2n) { s = N - s; v ^= 1; }
    return "0x" + hex(be32(r)) + hex(be32(s)) + (27 + v).toString(16);
  }
}

// ---------- ABI encoding ----------
function parseType(t) {
  t = t.trim();
  if (t.endsWith("[]")) return { kind: "array", of: parseType(t.slice(0, -2)) };
  if (t.startsWith("(")) {
    const inner = t.slice(1, -1), parts = []; let depth = 0, cur = "";
    for (const ch of inner) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { parts.push(cur); cur = ""; } else cur += ch; }
    if (cur) parts.push(cur);
    return { kind: "tuple", items: parts.map(parseType) };
  }
  return { kind: t };
}
const isDyn = t => t.kind === "bytes" || t.kind === "string" || t.kind === "array" || (t.kind === "tuple" && t.items.some(isDyn));
const word = n => BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, "0");
function encodeOne(t, v) {
  switch (t.kind) {
    case "address": return v.toLowerCase().replace(/^0x/, "").padStart(64, "0");
    case "bool": return word(v ? 1 : 0);
    case "bytes32": return v.replace(/^0x/, "").padEnd(64, "0");
    case "bytes": { const h = v.replace(/^0x/, ""); return word(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, "0"); }
    case "array": return word(v.length) + encodeSeq(v.map(() => t.of), v);
    case "tuple": return encodeSeq(t.items, v);
    default: if (/^u?int\d*$/.test(t.kind)) return word(v); throw new Error("abi type " + t.kind);
  }
}
function encodeSeq(types, vals) {
  let head = "", tail = ""; const headLen = types.length * 32;
  types.forEach((t, i) => {
    const enc = encodeOne(t, vals[i]);
    if (isDyn(t)) { head += word(headLen + tail.length / 2); tail += enc; } else head += enc;
  });
  return head + tail;
}
export const selector = sig => "0x" + hex(keccak256(sig).subarray(0, 4));
export function abiCall(sig, ...args) {
  const types = parseType(sig.slice(sig.indexOf("("))).items;
  return selector(sig) + encodeSeq(types, args);
}
export const words = h => (h || "0x").slice(2).match(/.{64}/g)?.map(w => BigInt("0x" + w)) || [];

export const ZERO = "0x0000000000000000000000000000000000000000";
export const callTransfer = (to, amt) => abiCall("transfer(address,uint256)", to, amt);
export const callBalance = a => abiCall("balanceOf(address)", a);
export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
// ---------- amounts and plain-words parsing ----------
export function toUnits(str, dec = 18) {
  let s = String(str).trim().toLowerCase().replace(/,/g, ""); let mul = 1n;
  const m = s.match(/^([\d.]+)\s*([kmb])?$/); if (!m) throw new Error("Amount must be a number like 5000000, 5M or 0.4");
  if (m[2]) mul = { k: 1000n, m: 1000000n, b: 1000000000n }[m[2]];
  const [i, f = ""] = m[1].split("."); if (f.length > dec) throw new Error("Too many decimals");
  return (BigInt(i || "0") * 10n ** BigInt(dec) + BigInt((f + "0".repeat(dec)).slice(0, dec) || "0")) * mul;
}
export function fromUnits(v, dec = 18, max = 4) {
  v = BigInt(v); const neg = v < 0n; if (neg) v = -v; const base = 10n ** BigInt(dec), i = v / base, f = v % base;
  const units = [[1000000000n, "B"], [1000000n, "M"], [1000n, "K"]];
  for (const [u, l] of units) if (i >= u) { const x = Number(v * 100n / (u * base)) / 100; return (neg ? "-" : "") + x.toLocaleString("en", { maximumFractionDigits: 2 }) + l; }
  let fs = f.toString().padStart(dec, "0").slice(0, max).replace(/0+$/, "");
  return (neg ? "-" : "") + i.toLocaleString("en") + (fs ? "." + fs : "");
}

// ---------- secp256k1 points ----------
export const CURVE_N = N;
export const modN = x => mod(x, N);
export const toBig = u => typeof u === "bigint" ? u : typeof u === "number" ? BigInt(u) : big(typeof u === "string" ? unhex(u) : u);
export function pub(priv) { return toAffine(jmul(G, modN(toBig(priv)))); }
export function compress([x, y]) { return concat(new Uint8Array([y & 1n ? 3 : 2]), be32(x)); }
export function uncompressed([x, y]) { return concat(new Uint8Array([4]), be32(x), be32(y)); }
export function decompress(b) {
  b = typeof b === "string" ? unhex(b) : b; if (b.length !== 33 || (b[0] !== 2 && b[0] !== 3)) throw new Error("bad compressed key");
  const x = big(b.subarray(1)); let y = powmod((x * x % P * x + 7n) % P, (P + 1n) / 4n, P);
  if ((y * y - (x * x * x + 7n)) % P !== 0n) throw new Error("not on curve");
  if (Number(y & 1n) !== (b[0] & 1)) y = P - y; return [x, y];
}
export const mul = (pt, k) => toAffine(jmul(pt, modN(k)));
export const add = (a, b) => toAffine(jadd([a[0], a[1], 1n], [b[0], b[1], 1n]));
export const addrOf = pt => pubToAddress(pt);
export const privHex = k => "0x" + modN(k).toString(16).padStart(64, "0");

// ---------- HUSHPAY keys: derived from one wallet signature ----------
export const NAME_RE = /^[a-z][a-z0-9_]{2,19}$/;
export const normName = n => { n = String(n || "").trim().toLowerCase().replace(/^@/, ""); return NAME_RE.test(n) ? n : null; };
export function claimText(c) { return `HUSHPAY link\n\nname: @${c.name}\nwallet: ${c.addr}\nmeta: ${c.meta}\ntime: ${c.ts}\n\nSigning is free and is not a transaction.`; }
export function keyText(addr) { return `HUSHPAY private payments\n\nSign to open your HUSHPAY vault. This is not a transaction and costs no gas.\nOnly sign this on the HUSHPAY website: anyone holding this signature can spend your private payments.\n\nwallet: ${addr}\nversion: 1`; }
export function keysFromSig(sigHex) {
  const seed = keccak256(unhex(sigHex));
  const spend = modN(big(keccak256(concat(utf8("hushpay-spend"), seed)))) || 1n, view = modN(big(keccak256(concat(utf8("hushpay-view"), seed)))) || 1n;
  return { spend, view, spendPub: pub(spend), viewPub: pub(view) };
}
export const metaAddress = k => "st:eth:0x" + hex(compress(k.spendPub)) + hex(compress(k.viewPub));
export function parseMeta(m) {
  const h = String(m || "").replace(/^st:[a-z]+:/, "").replace(/^0x/, "");
  if (!/^[0-9a-f]{132}$/i.test(h)) throw new Error("Not a stealth meta-address.");
  return { spendPub: decompress(h.slice(0, 66)), viewPub: decompress(h.slice(66)) };
}
// Sender side: a fresh one-time address for the recipient.
export function generateStealth(meta, ephPriv) {
  const { spendPub, viewPub } = typeof meta === "string" ? parseMeta(meta) : meta;
  const r = ephPriv != null ? modN(toBig(ephPriv)) : (modN(big(rand(32))) || 1n);
  const R = pub(r), S = compress(mul(viewPub, r)), h = keccak256(S);
  const P2 = add(spendPub, mul(G, big(h)));
  return { stealthAddress: addrOf(P2), ephemeralPub: "0x" + hex(compress(R)), viewTag: h[0], metadata: "0x" + h[0].toString(16).padStart(2, "0") };
}
// Recipient side: is this announcement for me? If so, the private key that controls it.
export function checkAnnouncement(keys, ephemeralPub, viewTag, stealthAddress) {
  const R = decompress(ephemeralPub), S = compress(mul(R, keys.view)), h = keccak256(S);
  if (viewTag != null && h[0] !== viewTag) return null;
  const P2 = add(keys.spendPub, mul(G, big(h)));
  if (addrOf(P2) !== String(stealthAddress).toLowerCase()) return null;
  return { priv: modN(keys.spend + big(h)), address: addrOf(P2) };
}

// ---------- contracts ----------
export const ANNOUNCER = "0x55649E01B5Df198D18D95b5cc5051630cfD45564";
export const REGISTRY = "0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538";
export const MULTICALL = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const ANNOUNCEMENT_TOPIC = "0x" + hex(keccak256("Announcement(uint256,address,address,bytes,bytes)"));
export const callAnnounce = (stealth, ephPub, metadata) => abiCall("announce(uint256,address,bytes,bytes)", 1, stealth, ephPub, metadata);
// One transaction: pay the fresh address and announce it, through Multicall3.aggregate3Value.
export function callPay(st, value) {
  return abiCall("aggregate3Value((address,bool,uint256,bytes)[])", [[st.stealthAddress, false, value, "0x"], [ANNOUNCER, false, 0, callAnnounce(st.stealthAddress, st.ephemeralPub, st.metadata)]]);
}
// Hush Drop: many private payments in one transaction. Each item pays its own fresh address
// and posts its own note, so nothing on chain groups the recipients together.
export function callDrop(items) {
  const calls = [];
  for (const { st, value } of items) {
    calls.push([st.stealthAddress, false, value, "0x"]);
    calls.push([ANNOUNCER, false, 0, callAnnounce(st.stealthAddress, st.ephemeralPub, st.metadata)]);
  }
  return abiCall("aggregate3Value((address,bool,uint256,bytes)[])", calls);
}
// ERC-6538: the stealth meta-address a wallet registered for itself, if any (scheme 1).
export const callMetaOf = addr => abiCall("stealthMetaAddressOf(address,uint256)", addr, 1);
export function decodeBytes(h) {
  const d = String(h || "").slice(2); if (d.length < 128) return "0x";
  const off = parseInt(d.slice(0, 64), 16) * 2, len = parseInt(d.slice(off, off + 64), 16);
  return "0x" + d.slice(off + 64, off + 64 + len * 2);
}
export function decodeAnnouncement(log) {
  const d = log.data.slice(2), w = i => d.slice(i * 64, i * 64 + 64), at = off => parseInt(d.slice(off * 2, off * 2 + 64), 16);
  const o1 = parseInt(w(0), 16), o2 = parseInt(w(1), 16);
  const bytesAt = o => { const len = at(o); return "0x" + d.slice((o + 32) * 2, (o + 32 + len) * 2); };
  const md = bytesAt(o2);
  return { schemeId: BigInt(log.topics[1]), stealthAddress: "0x" + log.topics[2].slice(26), caller: "0x" + log.topics[3].slice(26), ephemeralPub: bytesAt(o1), metadata: md, viewTag: md.length >= 4 ? parseInt(md.slice(2, 4), 16) : null, block: parseInt(log.blockNumber, 16), tx: log.transactionHash };
}

// ---------- raw transactions (EIP-1559), signed with a stealth key in the page ----------
function rlpBytes(b) {
  if (b.length === 1 && b[0] < 0x80) return b;
  if (b.length < 56) return concat(new Uint8Array([0x80 + b.length]), b);
  const l = unhex(b.length.toString(16)); return concat(new Uint8Array([0xb7 + l.length]), l, b);
}
function rlp(x) {
  if (Array.isArray(x)) { const body = concat(...x.map(rlp)); if (body.length < 56) return concat(new Uint8Array([0xc0 + body.length]), body); const l = unhex(body.length.toString(16)); return concat(new Uint8Array([0xf7 + l.length]), l, body); }
  return rlpBytes(x);
}
const num = n => { n = BigInt(n); return n === 0n ? new Uint8Array(0) : unhex(n.toString(16)); };
export function signTx1559(priv, tx) {
  const f = [num(tx.chainId), num(tx.nonce), num(tx.maxPriorityFeePerGas), num(tx.maxFeePerGas), num(tx.gas), tx.to ? unhex(tx.to) : new Uint8Array(0), num(tx.value || 0), unhex(tx.data || "0x"), []];
  const digest = keccak256(concat(new Uint8Array([2]), rlp(f)));
  const sig = unhex(signDigest(priv, digest)), r = sig.subarray(0, 32), s = sig.subarray(32, 64), v = sig[64] - 27;
  const strip = b => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; return b.subarray(i); };
  const raw = concat(new Uint8Array([2]), rlp([...f, num(v), strip(r), strip(s)]));
  return { raw: "0x" + hex(raw), hash: "0x" + hex(keccak256(raw)) };
}
export const fromForTx = priv => privToAddress(modN(toBig(priv)));
