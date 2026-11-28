globalThis.__HUSHPAY_MEMORY__ = true;
import * as Gh from "../site/hushpay-core.js";
const bal = {}, logs = []; let block = 0x7700000, sent = 0;
const w = n => "0x" + BigInt(n).toString(16).padStart(64, "0");
// some older announcements from strangers, so the network section has data
for (let i = 0; i < 40; i++) {
  const b = 85_400_000 + Math.floor(i * 970_000 + (i % 7) * 113_000), st = "0x" + Gh.hex(Gh.rand(20));
  if (i % 3) bal[st] = BigInt(1e14) * BigInt(i % 5);
  logs.push({ address: Gh.ANNOUNCER, blockNumber: "0x" + b.toString(16), transactionHash: "0x" + Gh.hex(Gh.rand(32)), topics: [Gh.ANNOUNCEMENT_TOPIC, w(1), "0x" + st.slice(2).padStart(64, "0"), w("0x" + Gh.hex(Gh.rand(20)))], data: "0x" });
}
globalThis.__HUSHPAY_RPC__ = async (m, p) => {
  if (m === "eth_blockNumber") return "0x" + block.toString(16);
  if (m === "eth_getBalance") return "0x" + (bal[p[0].toLowerCase()] ?? 10n ** 19n).toString(16);
  if (m === "eth_getBlockByNumber") { const n = p[0] === "latest" ? block : parseInt(p[0], 16); return { number: "0x" + n.toString(16), baseFeePerGas: "0x1323820", timestamp: "0x" + Math.floor(1795000000 - (block - n) * 0.13).toString(16) }; }
  if (m === "eth_gasPrice") return "0x1313b40";
  if (m === "eth_call" && p[0].to.toLowerCase() === Gh.REGISTRY.toLowerCase()) return "0x" + w(32).slice(2) + w(0).slice(2);
  if (m === "eth_call" && p[0].to.toLowerCase() === Gh.MULTICALL.toLowerCase() && p[0].data.startsWith("0x82ad56cb")) {
    // aggregate3 of getEthBalance: answer with (bool,bytes)[]
    const addrs = [...p[0].data.matchAll(/4d2301cc000000000000000000000000([0-9a-f]{40})/g)].map(x => "0x" + x[1]);
    const n = addrs.length, items = addrs.map(a => w(1).slice(2) + w(64).slice(2) + w(32).slice(2) + w(bal[a] ?? 0n).slice(2));
    return "0x" + w(32).slice(2) + w(n).slice(2) + items.map((_, i) => w(n * 32 + i * 128).slice(2)).join("") + items.join("");
  }
  if (m === "eth_estimateGas") return "0x7530";
  if (m === "eth_getTransactionCount") return "0x0";
  if (m === "eth_getTransactionReceipt") return { status: "0x1", logs: [] };
  if (m === "eth_sendRawTransaction") { for (const a of Object.keys(bal)) if (a.startsWith("0x") && bal[a] > 0n && bal[a] < 10n ** 19n) bal[a] = 12345n; sent++; return "0x" + Gh.hex(Gh.rand(32)); }
  if (m === "eth_getLogs") {
    const f = p[0], from = parseInt(f.fromBlock, 16), to = parseInt(f.toBlock, 16);
    return logs.filter(l => { const b = parseInt(l.blockNumber, 16); return b >= from && b <= to && (!f.topics?.[2] || l.topics[2] === f.topics[2]); });
  }
  if (m === "test_send") {
    // decode Multicall3.aggregate3Value((address,bool,uint256,bytes)[]): credit each payee, log each announce
    const { data } = p[0], d = data.slice(10), at = o => parseInt(d.slice(o * 2, o * 2 + 64), 16), word = o => d.slice(o * 2, o * 2 + 64);
    const arr = at(0), n = at(arr), base = arr + 32; block += 10;
    for (let k = 0; k < n; k++) {
      const t = base + at(base + 32 * k), target = "0x" + word(t).slice(24), val = BigInt("0x" + word(t + 64)), bo = t + at(t + 96), blen = at(bo), cd = d.slice((bo + 32) * 2, (bo + 32 + blen) * 2);
      if (target.toLowerCase() !== Gh.ANNOUNCER.toLowerCase()) { bal[target] = (bal[target] || 0n) + val; continue; }
      const a2 = cd.slice(8), stealth = "0x" + a2.slice(64 + 24, 128), o1 = parseInt(a2.slice(128, 192), 16) * 2, o2 = parseInt(a2.slice(192, 256), 16) * 2;
      const rd = o => a2.slice(o + 64, o + 64 + parseInt(a2.slice(o, o + 64), 16) * 2);
      const eph = rd(o1), md = rd(o2);
      const enc = h => w(h.length / 2).slice(2) + h.padEnd(Math.ceil(h.length / 64) * 64, "0");
      const dataOut = "0x" + w(64).slice(2) + w(64 + 32 + Math.ceil(eph.length / 64) * 32).slice(2) + enc(eph) + enc(md);
      logs.push({ address: Gh.ANNOUNCER, blockNumber: "0x" + block.toString(16), transactionHash: "0x" + Gh.hex(Gh.rand(32)), topics: [Gh.ANNOUNCEMENT_TOPIC, w(1), "0x" + stealth.slice(2).padStart(64, "0"), "0x" + Gh.MULTICALL.slice(2).toLowerCase().padStart(64, "0")], data: dataOut });
    }
    return "0x" + Gh.hex(Gh.rand(32));
  }
  if (m === "eth_chainId") return "0x1863d";
  throw new Error("mock " + m);
};
globalThis.__HUSHPAY_TEST_HANDLER__ = async (req, res) => {
  if (req.url !== "/__rpc") return false;
  const c = []; for await (const x of req) c.push(x); const j = JSON.parse(Buffer.concat(c));
  let out; try { out = { jsonrpc: "2.0", id: j.id, result: await globalThis.__HUSHPAY_RPC__(j.method, j.params) }; } catch (e) { out = { jsonrpc: "2.0", id: j.id, error: { message: e.message } }; }
  res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(out)); return true;
};
await import("./server.mjs");
