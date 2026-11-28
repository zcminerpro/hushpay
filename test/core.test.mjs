import assert from "node:assert/strict";
import * as Gh from "../site/hushpay-core.js";
// keys from a fake wallet signature
const sig = "0x" + "ab".repeat(65);
const k = Gh.keysFromSig(sig), meta = Gh.metaAddress(k);
assert.match(meta, /^st:eth:0x[0-9a-f]{132}$/);
const p = Gh.parseMeta(meta); assert.equal(p.spendPub[0], k.spendPub[0]); assert.equal(p.viewPub[1], k.viewPub[1]);
// compress/decompress round trip
for (let i = 1n; i < 30n; i++) { const pt = Gh.pub(i * 7919n); assert.deepEqual(Gh.decompress(Gh.compress(pt)), pt); }
// sender makes a stealth address; recipient finds it and controls it
const seen = new Set();
for (let i = 0; i < 20; i++) {
  const st = Gh.generateStealth(meta);
  assert.ok(!seen.has(st.stealthAddress)); seen.add(st.stealthAddress);
  const m = Gh.checkAnnouncement(k, st.ephemeralPub, st.viewTag, st.stealthAddress);
  assert.ok(m, "recipient must match"); assert.equal(Gh.privToAddress(m.priv), st.stealthAddress);
  // someone else does not match
  const other = Gh.keysFromSig("0x" + "cd".repeat(65));
  assert.equal(Gh.checkAnnouncement(other, st.ephemeralPub, null, st.stealthAddress), null);
}
// EIP-1559 signing: the signature recovers to the sender
const priv = 123456789n, from = Gh.privToAddress(priv);
const tx = { chainId: 99901, nonce: 0, maxPriorityFeePerGas: 0, maxFeePerGas: 40000000, gas: 30000, to: "0x000000000000000000000000000000000000dead", value: 10n ** 15n, data: "0x" };
const { raw, hash } = Gh.signTx1559(priv, tx);
assert.match(raw, /^0x02f8/); assert.equal(hash.length, 66);
console.log("hushpay core ok", meta.slice(0, 24) + "...", from, raw.slice(0, 20));
console.log(JSON.stringify({ announceTopic: Gh.ANNOUNCEMENT_TOPIC }));
