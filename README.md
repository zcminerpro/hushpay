<p align="center"><img src="site/logo-mark.svg" width="110" alt="HUSHPAY"></p>

<h1 align="center">HUSHPAY</h1>

<p align="center"><b>Private invoices and payment links on Solana.</b><br>
Your clients pay. Your wallet, balance and other clients stay out of sight.</p>

<p align="center"><a href="https://hushpay.one">hushpay.one</a> · <a href="https://x.com/hushpayonsol">@hushpayonsol</a></p>

---

## Why

On Solana an address is a public ledger page. Share it once and anyone can read your balance, your history and every wallet that ever paid you.

That is a problem for anyone who gets paid by clients. Send your address with an invoice and the client can read your balance, your rates and every other client who paid you.

HUSHPAY gives you one link, `hushpay.one/@yourname`, and invoices built on it. Every payment lands at a fresh one-time address that only you can open. To anyone watching the chain, the payments go to strangers.

## Features

- **Payment link.** `hushpay.one/@yourname`, for any amount.
- **Private invoices.** `hushpay.one/@yourname?amount=1.5&for=Logo%20design` shows the payer what it is for and fixes the amount. Made from the home page after you claim a link.
- **Payouts.** `/drop` pays a list of HUSHPAY names, meta-addresses or wallets with a HUSHPAY link, each at their own fresh address. Up to 8 recipients per Solana transaction; longer lists are split.
- **Vault.** Finds your payments and withdraws them anywhere; each one-time address pays its own fee.

## How it works

Stealth addresses on ed25519, the curve Solana accounts already use. Everything that touches keys runs in the browser.

**1. You get a link.** Your wallet signs one message (free, not a transaction). The browser derives two keys from that signature:

```
s, v  = spending key, viewing key   (private, never leave the page)
S = s·G,  V = v·G                   (public)
meta-address = st:hushpay:<S‖V in base58>   (published under your name)
```

**2. The payer makes a new address.** For every payment the payer's browser picks a random `r` and computes:

```
R = r·G
h = H("hushpay/v1/stealth" ‖ r·V ‖ R)  mod L
P = S + h·G          -> the one-time address, a normal Solana account
```

One transaction sends the SOL to `P` and posts a memo `hushpay:1:<R>:<view tag>`. The HUSHPAY beacon account rides along read only, so every payment can be listed with `getSignaturesForAddress`.

**3. Your vault finds it.** Your browser reads the notes and checks each one with the viewing key:

```
view tag check             skips ~255 of 256 strangers' notes cheaply
h = H(… ‖ v·R ‖ R)
p = s + h                  private scalar of the one-time address
p·G == P                   -> it is yours
```

**4. Withdraw without fees from your wallet.** The vault signs a Solana transfer with each one-time key, right in the page (a standard ed25519 signature made from the bare scalar). The one-time address is its own fee payer, so your main wallet needs no SOL and is never linked by a funding transfer.

## Programs and accounts

HUSHPAY deploys no program of its own.

| What | Address |
| --- | --- |
| System Program (moves the SOL) | `11111111111111111111111111111111` |
| Memo Program (the public note) | `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr` |
| HUSHPAY beacon (read only marker, no key, holds nothing) | `6si5p9jKxwshnAbzgNu6H7Pdr6DgbN4WNtZdHyCZacq4` |

## Cost

| Action | Who pays | Fee |
| --- | --- | --- |
| Get a link | nobody | free (two signatures) |
| Private payment | payer | 0.000005 SOL |
| Withdraw one payment | the payment itself | 0.000005 SOL |

The smallest payment is 0.001 SOL, so every one-time address is a rent-exempt account. HUSHPAY takes no fee.

## Privacy model

**Hidden:** who received a payment, which payments belong together, the recipient's balance and history.

**Still public:** who paid and how much. Where you withdraw to: sending everything to your main wallet links the payments to it, so withdraw to a fresh address.

**Your signature is your key.** Anyone holding the HUSHPAY signature can derive your keys. Sign it only on hushpay.one. The site keeps it in `sessionStorage` for the open tab only.

**The server** maps names to meta-addresses, keeps an index of the public notes and relays a few read-only RPC calls. It never sees keys or signatures used for keys, and it never returns the wallet behind a name.

## Run locally

Node 20 or newer, no build step.

```
npm test                    # core crypto + API on a fake chain
node test/server.mjs        # http://127.0.0.1:8785, in-memory names, Solana mainnet
```

On Windows, double-click `Start HUSHPAY.bat`.

End-to-end test with two mock Phantom wallets on a fake Solana (Python + Playwright):

```
node test/e2e-server.mjs 8797 &
cd test && python3 e2e.py
```

## Deploy

Netlify, from this repository: publish directory `site`, functions `netlify/functions` (already set in `netlify.toml`). Names and the note index are stored in Netlify Blobs.

Set the environment variable `SOLANA_RPC` to a private RPC URL (Helius, QuickNode, Triton). The public endpoint works but is rate-limited. The page never sees this URL: it calls `/api/rpc`, which only allows read calls and `sendTransaction`.

After launch, put the mint address in `site/config.js` (`TOKEN_CA`) and the buy page in `BUY_URL`.

## Layout

```
site/
  hushpay-core.js    ed25519 stealth math, notes, transactions. Uses vendor.js.
  vendor.js          @noble/curves, @noble/hashes, @scure/base and @solana/web3.js, bundled (npm run vendor)
  chain.js           wallet (Phantom, Solflare, Backpack), RPC relay, helpers
  home.js            claim a link, make invoice links, the two-view demo, live network data
  pay.js             pay @name or an invoice privately
  drop.js            payouts to a list
  docs.html          docs
  vault.js           scan notes, balances, withdraw all
  index.html  u.html  vault.html  drop.html  hushpay.css
netlify/functions/
  api.mjs            names, note index, network stats, RPC relay
test/                unit, API and end-to-end tests, fake chain, local server
tools/               vendor bundle entry
brand/               logo, X avatar and banner
```

## Status

Early and unaudited. The math is standard and the programs are Solana's own, but the HUSHPAY code is new. Start with small amounts.

The only official `$HUSHPAY` mint address is the one published on hushpay.one and by [@hushpayonsol](https://x.com/hushpayonsol) on X.

## License

MIT
