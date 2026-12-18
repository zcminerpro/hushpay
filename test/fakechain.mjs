// A tiny in-memory Solana for local tests: system transfers, memos, signatures checked for real.
import { Transaction, Buffer } from "../site/vendor.js";
export function fakeChain(C, { rich = [] } = {}) {
  const bal = new Map(), txs = new Map(), order = []; let slot = 300_000_000;
  for (const a of rich) bal.set(a, 50n * 10n ** 9n);
  const get = a => bal.get(a) ?? 0n;
  function apply(raw) {
    const tx = Transaction.from(Buffer.from(raw, "base64"));
    if (!tx.verifySignatures()) throw new Error("signature verification failed");
    const msg = tx.compileMessage(), keys = msg.accountKeys.map(k => k.toBase58());
    const payer = keys[0], next = new Map(bal); next.set(payer, (next.get(payer) ?? 0n) - C.FEE * BigInt(tx.signatures.length));
    const parsed = [];
    for (const ix of tx.instructions) {
      const prog = ix.programId.toBase58();
      if (prog === C.SYSTEM) {
        const d = ix.data; if (d.readUInt32LE(0) !== 2) throw new Error("only transfers");
        const lam = d.readBigUInt64LE(4), from = ix.keys[0].pubkey.toBase58(), to = ix.keys[1].pubkey.toBase58();
        if (!ix.keys[0].isSigner) throw new Error("missing signature for " + from);
        next.set(from, (next.get(from) ?? 0n) - lam);
        const before = next.get(to) ?? 0n; next.set(to, before + lam);
        if (before === 0n && lam < C.RENT_MIN) throw new Error("insufficient funds for rent");
        parsed.push({ program: "system", programId: prog, parsed: { type: "transfer", info: { source: from, destination: to, lamports: Number(lam) } } });
      } else if (prog === C.MEMO) parsed.push({ program: "spl-memo", programId: prog, parsed: Buffer.from(ix.data).toString("utf8") });
      else throw new Error("unknown program " + prog);
    }
    for (const [a, v] of next) { if (v < 0n) throw new Error("insufficient lamports in " + a); if (v > 0n && v < C.RENT_MIN && a !== payer && (bal.get(a) ?? 0n) === 0n) throw new Error("rent"); }
    for (const [a, v] of next) bal.set(a, v);
    const sig = C.b58(tx.signature); slot += 3;
    txs.set(sig, { slot, blockTime: Math.floor(Date.now() / 1000), meta: { err: null }, transaction: { message: { accountKeys: keys.map(pubkey => ({ pubkey })), instructions: parsed } } });
    order.push({ sig, keys }); return sig;
  }
  async function rpc(m, p) {
    if (m === "getLatestBlockhash") return { value: { blockhash: C.b58(C.sha256(C.utf8("bh" + slot))), lastValidBlockHeight: slot + 150 } };
    if (m === "getBalance") return { value: Number(get(p[0])) };
    if (m === "getMultipleAccounts") return { value: p[0].map(a => get(a) > 0n ? { lamports: Number(get(a)) } : null) };
    if (m === "getSignatureStatuses") return { value: p[0].map(s => txs.has(s) ? { confirmationStatus: "confirmed", err: null } : null) };
    if (m === "sendTransaction") return apply(p[0]);
    if (m === "getSlot") return slot;
    if (m === "getTransaction") return txs.get(p[0]) ?? null;
    if (m === "getSignaturesForAddress") {
      let list = order.filter(o => o.keys.includes(p[0])).reverse();
      if (p[1]?.until) { const i = list.findIndex(o => o.sig === p[1].until); if (i >= 0) list = list.slice(0, i); }
      return list.slice(0, p[1]?.limit ?? 1000).map(o => ({ signature: o.sig, slot: txs.get(o.sig).slot, err: null }));
    }
    throw new Error("fake chain: " + m);
  }
  return { rpc, bal, get, txs };
}
