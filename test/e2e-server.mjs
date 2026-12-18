// Local server on a fake Solana with two funded test wallets, for test/e2e.py.
import fs from "node:fs";
import * as C from "../site/hushpay-core.js";
import { ed25519 } from "../site/vendor.js";
import { fakeChain } from "./fakechain.mjs";
const mk = () => { const seed = ed25519.utils.randomPrivateKey(); return { seed: C.hex(seed), addr: C.b58(ed25519.getPublicKey(seed)) }; };
const keys = { alice: mk(), bob: mk(), carol: mk(), fresh: mk() };
fs.writeFileSync(new URL("./e2e-keys.json", import.meta.url), JSON.stringify(keys));
const chain = fakeChain(C, { rich: [keys.alice.addr, keys.bob.addr, keys.carol.addr] });
globalThis.__RPC__ = chain.rpc;
globalThis.__TEST_HANDLER__ = async (req, res, url) => {
  if (url.pathname !== "/test/bal") return false;
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ lamports: Number(chain.get(url.searchParams.get("a"))) })); return true;
};
process.argv[2] ??= "8797";
await import("./server.mjs");
