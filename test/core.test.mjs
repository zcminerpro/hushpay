import assert from "node:assert/strict";
import * as C from "../site/hushpay-core.js";
import { ed25519 } from "../site/vendor.js";
const wallet = ed25519.utils.randomPrivateKey(), addr = C.b58(ed25519.getPublicKey(wallet));
const sig = ed25519.sign(C.utf8(C.keyText(addr)), wallet);
assert.ok(C.verifySig(C.keyText(addr), sig, addr));
const keys = C.keysFromSig(sig), meta = C.metaAddress(keys);
assert.deepEqual(C.keysFromSig(sig).spend, keys.spend, "keys are deterministic");
const other = C.keysFromSig(ed25519.sign(C.utf8("x"), ed25519.utils.randomPrivateKey()));
for (let i = 0; i < 25; i++) {
  const st = C.generateStealth(meta), n = C.parseNotes(C.noteText(st))[0];
  const m = C.checkAnnouncement(keys, n.e, n.t, st.stealthAddress, st.ct);
  assert.ok(m, "recipient finds payment"); assert.equal(C.addressOf(m.priv), st.stealthAddress);
  assert.equal(C.checkAnnouncement(other, n.e, n.t, st.stealthAddress, st.ct), null, "stranger finds nothing");
  const msg = C.rand(80); assert.ok(ed25519.verify(C.signWithScalar(m.priv, msg), msg, C.unb58(st.stealthAddress)), "one-time key signs");
}
const st = C.generateStealth(meta), m = C.checkAnnouncement(keys, st.ephemeralPub, st.viewTag, st.stealthAddress, st.ct);
const w = C.buildWithdraw(m.priv, addr, 2_000_000n, C.SYSTEM); assert.equal(w.lamports, 2_000_000n - C.FEE);
assert.equal(C.toUnits("1.5"), 1_500_000_000n); assert.equal(C.fromUnits(1_500_000_000n), "1.5");
assert.throws(() => C.parseMeta("st:x:abc"));
console.log("HUSHPAY core ok");
