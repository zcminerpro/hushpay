import * as Gh from "../site/hushpay-core.js";
const k = Gh.keysFromSig("0x" + "ab".repeat(65)), meta = Gh.metaAddress(k);
const st = Gh.generateStealth(meta), value = 10n ** 15n;
const payer = "0x00000000000000000000000000000000000ba5e1";
const priv = 987654321987654321n, from = Gh.privToAddress(priv);
const raw = Gh.signTx1559(priv, { chainId: 99901, nonce: 0, maxPriorityFeePerGas: 0, maxFeePerGas: 40000000, gas: 30000, to: payer, value: 10n ** 15n, data: "0x" }).raw;
console.log(JSON.stringify({ st, data: Gh.callPay(st, value), value: "0x" + value.toString(16), payer, rawFrom: from, raw, topic: Gh.ANNOUNCEMENT_TOPIC, mine: Gh.checkAnnouncement(k, st.ephemeralPub, st.viewTag, st.stealthAddress).address }));
