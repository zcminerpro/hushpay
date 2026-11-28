import * as Gh from "./hushpay-core.js";
import { CONFIG } from "./config.js";
import { $, el, api, toast, short, why, wireChrome, wireWallet, connect, ensureChain, rpc, fmt } from "./chain.js";
import { fogText, vaultKeys } from "./fx.js";
wireChrome();
let me = null, keys = null, found = [];
wireWallet(a => { me = a; });
const LS = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

$("#openBtn").onclick = async () => {
  const err = $("#openErr"), btn = $("#openBtn"); err.textContent = ""; btn.disabled = true;
  try {
    me = await connect(); keys = await vaultKeys(me);
    try { const u = await api("u/" + me); $("#linkBox").replaceChildren("Your link: ", el("a", { href: "/@" + u.name, class: "addr" }, `${location.origin}/@${u.name}`)); }
    catch { $("#linkBox").replaceChildren("No link yet. ", el("a", { href: "/" }, "Get one on the home page.")); }
    $("#vault").hidden = false; btn.textContent = "Rescan"; await scan();
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false;
};

async function scan() {
  const info = $("#scanInfo"), meta = Gh.metaAddress(keys), k = "hushpay.scan." + meta.slice(9, 29);
  const state = LS.get(k, { to: CONFIG.SCAN_FROM - 1, found: [] });
  const head = parseInt(await rpc("eth_blockNumber", []), 16);
  let step = 10_000_000;
  for (let from = state.to + 1; from <= head;) {
    const to = Math.min(head, from + step - 1);
    info.textContent = `Reading public notes, block ${from.toLocaleString("en")}...`;
    let logs;
    try { logs = await rpc("eth_getLogs", [{ address: Gh.ANNOUNCER, topics: [Gh.ANNOUNCEMENT_TOPIC, "0x" + "1".padStart(64, "0")], fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }]); }
    catch (e) { if (step > 100000) { step = Math.floor(step / 5); continue; } throw e; }
    for (const l of logs) {
      try { const a = Gh.decodeAnnouncement(l), m = Gh.checkAnnouncement(keys, a.ephemeralPub, a.viewTag, a.stealthAddress); if (m && !state.found.some(f => f.address === m.address)) state.found.push({ address: m.address, block: a.block, tx: a.tx }); }
      catch { /* malformed note, skip */ }
    }
    state.to = to; LS.set(k, state); from = to + 1;
  }
  found = state.found;
  await balances();
  info.textContent = found.length ? `Found ${found.length} private payment${found.length === 1 ? "" : "s"}.` : "No private payments yet. Share your link.";
}
async function balances() {
  let total = 0n; const box = $("#ghosts"); box.replaceChildren();
  for (const f of found) {
    f.bal = BigInt(await rpc("eth_getBalance", [f.address, "latest"])); total += f.bal;
    box.append(el("div", { class: "ghostrow" }, fogText(f.address, "appear"), el("b", {}, fmt(f.bal) + " HYPE"), el("small", {}, f.bal ? "one-time address, only you can open it" : "already withdrawn")));
  }
  $("#total").textContent = fmt(total) + " HYPE";
  $("#wForm").hidden = total === 0n;
}
$("#dest").addEventListener("input", () => { $("#destWarn").hidden = $("#dest").value.trim().toLowerCase() !== me; });

$("#wForm").onsubmit = async e => {
  e.preventDefault(); const err = $("#wErr"), log = $("#wLog"), btn = $("#wBtn"); err.textContent = ""; log.textContent = "";
  const dest = $("#dest").value.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(dest)) { err.textContent = "Enter the address to withdraw to: 0x and 40 characters."; return; }
  btn.disabled = true;
  try {
    const block = await rpc("eth_getBlockByNumber", ["latest", false]), base = BigInt(block.baseFeePerGas || "0x0"), maxFee = base * 2n + 1n;
    for (const f of found.filter(f => f.bal > 0n)) {
      const priv = Gh.checkAnnouncement(keys, ...(await noteFor(f))).priv;
      const gas = BigInt(await rpc("eth_estimateGas", [{ from: f.address, to: dest, value: "0x1" }])) * 12n / 10n;
      const value = f.bal - gas * maxFee;
      if (value <= 0n) { log.textContent += `${short(f.address)}: too small to cover gas, skipped\n`; continue; }
      const nonce = BigInt(await rpc("eth_getTransactionCount", [f.address, "pending"]));
      const { raw } = Gh.signTx1559(priv, { chainId: CONFIG.CHAIN_ID, nonce, maxPriorityFeePerGas: 0n, maxFeePerGas: maxFee, gas, to: dest, value, data: "0x" });
      const hash = await rpc("eth_sendRawTransaction", [raw]);
      log.textContent += `${short(f.address)}: ${fmt(value)} HYPE sent, tx ${short(hash)}\n`;
    }
    await new Promise(r => setTimeout(r, 2500)); await balances();
    toast("Withdrawn. A tiny remainder may stay behind from unused gas.");
  } catch (x) { err.textContent = why(x); }
  btn.disabled = false;
};
// Re-read the announcement for a found address, to rebuild its key.
async function noteFor(f) {
  const logs = await rpc("eth_getLogs", [{ address: Gh.ANNOUNCER, topics: [Gh.ANNOUNCEMENT_TOPIC, "0x" + "1".padStart(64, "0"), "0x" + f.address.slice(2).padStart(64, "0")], fromBlock: "0x" + f.block.toString(16), toBlock: "0x" + f.block.toString(16) }]);
  const a = Gh.decodeAnnouncement(logs[0]); return [a.ephemeralPub, a.viewTag, a.stealthAddress];
}
