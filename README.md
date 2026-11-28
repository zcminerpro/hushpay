<p align="center"><img src="site/logo-mark.svg" width="110" alt="HUSHPAY"></p>

<h1 align="center">HUSHPAY</h1>

<p align="center"><b>Private payments on Elysium.</b><br>
One link. A new address for every payment. Withdrawals that pay their own gas.</p>

<p align="center"><a href="https://hushpay.one">hushpay.one</a> &nbsp; <a href="https://x.com/usehushpay">@usehushpay</a></p>

---

## Why

On Elysium (the Kinetiq L2 that settles to HyperEVM, gas in HYPE), like on every EVM chain, an address is a public ledger page. Share it once and anyone can read your balance, your history and every wallet that ever paid you.

HUSHPAY gives you one link, `hushpay.one/@yourname`. Every payment sent through it lands at a fresh one-time address that only you can open. To anyone watching the chain, the payments go to strangers.

## How it works

HUSHPAY implements [ERC-5564](https://eips.ethereum.org/EIPS/eip-5564) stealth addresses, scheme 1 (secp256k1 with view tags). Everything that touches keys runs in the browser.

**1. You get a link.** Your wallet signs one message (free, not a transaction). The browser derives two keys from that signature:

```
s, v  = spending key, viewing key   (private, never leave the page)
S = s·G,  V = v·G                   (public)
meta-address = st:eth:0x<S><V>      (published under your name)
```

**2. The payer makes a new address.** For every payment the payer's browser picks a random `r` and computes:

```
R = r·G
h = keccak256(r·V)
P = S + h·G          -> the one-time address
```

One transaction (through Multicall3) sends the HYPE to `P` and posts a public note with `R` and a one-byte view tag to the ERC-5564 Announcer.

**3. Your vault finds it.** Your browser reads the notes and checks each one with the viewing key:

```
h = keccak256(v·R)          view tag filters out ~255 of 256 notes cheaply
p = s + h                   private key of the one-time address
p·G == P                    -> it is yours
```

**4. Withdraw without gas.** The vault signs EIP-1559 transactions with each one-time key, right in the page. Gas is paid out of the payment itself, so your main wallet needs no HYPE and is never linked by a funding transfer.

## Hush Drop

`/drop` pays a whole list of recipients privately in one transaction: HUSHPAY names, stealth meta-addresses, or wallets with a meta-address in the ERC-6538 registry. Each recipient gets their own fresh address and their own announcement, batched through `Multicall3.aggregate3Value` (up to 100 per transaction, about 56,000 gas each instead of 72,000).

## Contracts

HUSHPAY deploys no contract of its own. A payment only touches public contracts already live on Elysium (chain id 99901):

| Contract | Address |
| --- | --- |
| ERC-5564 Announcer | [`0x55649E01B5Df198D18D95b5cc5051630cfD45564`](https://elysium.kinetiq.xyz/address/0x55649E01B5Df198D18D95b5cc5051630cfD45564) |
| ERC-6538 Registry | [`0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538`](https://elysium.kinetiq.xyz/address/0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538) |
| Multicall3 | [`0xcA11bde05977b3631167028862bE2a173976CA11`](https://elysium.kinetiq.xyz/address/0xcA11bde05977b3631167028862bE2a173976CA11) |

## Cost

| Action | Who pays | Gas | At 0.5 gwei |
| --- | --- | --- | --- |
| Get a link | nobody | 0 (two signatures) | free |
| Private payment (pay + announce) | payer | ~72,000 | ~0.000036 HYPE |
| Withdraw one payment | the payment itself | 21,000 | ~0.0000105 HYPE |

HUSHPAY takes no fee.

## Privacy model

**Hidden:** who received a payment, which payments belong together, the recipient's balance and history.

**Still public:** who paid and how much. Where you withdraw to: sending everything to your main wallet links the payments to it, so withdraw to a fresh address.

**Your signature is your key.** Anyone holding the HUSHPAY signature can derive your keys. Sign it only on hushpay.one. The site keeps it in `sessionStorage` for the open tab only.

**The server** maps names to meta-addresses and caches public chain data. It never sees keys, signatures used for keys, payments or balances, and it never returns the wallet behind a name.

## Run locally

Node 20 or newer, no build step.

```
npm test                    # core crypto + API
node test/server.mjs        # http://127.0.0.1:8785, in-memory names, real chain
```

On Windows, double-click `Start HUSHPAY.bat`.

End-to-end test with a mocked wallet and a fake chain (Python + Playwright):

```
node test/e2e-server.mjs 8797 &
cd test && python3 e2e.py
```

## Deploy

Netlify, from this repository: publish directory `site`, functions `netlify/functions` (already set in `netlify.toml`). Names and network data are stored in Netlify Blobs.

## Layout

```
site/
  hushpay-core.js    keccak, secp256k1, ABI, ERC-5564 stealth math, EIP-1559 signing. No dependencies.
  home.js            claim a link, the two-view demo, live network data
  pay.js             pay @name privately
  vault.js           scan notes, balances, withdraw all
  drop.js            Hush Drop: many private payments in one transaction
  docs.html          user docs
  index.html  u.html  vault.html  hushpay.css
netlify/functions/
  api.mjs            names -> meta-addresses, cached network stats
test/                unit, API and end-to-end tests, local server
```

## Status

Early and unaudited. The cryptography follows a public standard and the contracts are shared, but the HUSHPAY code is new. Start with small amounts.

The only official `$HUSHPAY` contract address is the one published on hushpay.one and by [@usehushpay](https://x.com/usehushpay) on X.

## License

MIT
