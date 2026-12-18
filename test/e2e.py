# End-to-end: two mock Phantom wallets on a fake Solana. Alice claims a link, Bob pays her privately,
# Alice opens her vault, finds the payment and withdraws it to a fresh address.
import json, sys, time, urllib.request
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8797"
KEYS = json.load(open("e2e-keys.json"))

WALLET = """
(seedHex) => {
  window.__pending = (async () => {
    const V = await import('/vendor.js');
    const seed = Uint8Array.from(seedHex.match(/../g).map(h => parseInt(h, 16)));
    const pub = V.ed25519.getPublicKey(seed), addr = V.base58.encode(pub);
    const publicKey = { toString: () => addr, toBase58: () => addr };
    window.phantom = { solana: {
      isPhantom: true, publicKey,
      connect: async (o) => ({ publicKey }), on: () => {},
      signMessage: async (msg) => ({ signature: V.ed25519.sign(msg, seed), publicKey }),
      signAndSendTransaction: async (tx) => {
        const sig = V.ed25519.sign(tx.serializeMessage(), seed);
        tx.addSignature(new V.PublicKey(addr), V.Buffer.from(sig));
        const r = await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'sendTransaction', params: [tx.serialize().toString('base64'), {}] }) });
        const j = await r.json(); if (j.error) throw new Error(j.error.message); return { signature: j.result };
      },
    } };
  })();
}
"""

def page_for(browser, who):
    ctx = browser.new_context()
    p = ctx.new_page()
    errs = []
    p.on("pageerror", lambda e: errs.append(str(e)))
    p.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    p.add_init_script(f"({WALLET})('{KEYS[who]['seed']}')")
    return p, errs

def wait_wallet(p): p.evaluate("() => window.__pending")

def bal(a):
    return json.load(urllib.request.urlopen(BASE + "/test/bal?a=" + a))["lamports"]

with sync_playwright() as pw:
    br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    a, ea = page_for(br, "alice")
    a.goto(BASE + "/"); wait_wallet(a)
    a.fill("#claimIn", "alice"); a.click("#claimBtn")
    a.wait_for_selector("#mine:not([hidden])", timeout=20000)
    print("claim:", a.inner_text("#claimNote"))
    a.screenshot(path="shot-home.png", full_page=False)

    b, eb = page_for(br, "bob")
    b.goto(BASE + "/@alice"); wait_wallet(b)
    b.wait_for_function("document.querySelector('#name').textContent.includes('alice')", timeout=15000)
    b.goto(BASE + "/@alice?amount=0.25&for=Logo%20design"); wait_wallet(b)
    b.wait_for_selector("#invoice:not([hidden])", timeout=15000)
    print("invoice:", b.inner_text("#invoice").replace("\n", " / "), "| amount locked:", b.eval_on_selector("#amt", "e => e.readOnly"))
    b.click("#payBtn")
    b.wait_for_selector("#sent:not([hidden])", timeout=30000)
    print("pay:", b.inner_text("#sent").split("\n")[0])
    b.screenshot(path="shot-pay.png")

    a.goto(BASE + "/vault"); wait_wallet(a)
    a.click("#openBtn")
    a.wait_for_function("/Found 1/.test(document.querySelector('#scanInfo').textContent)", timeout=30000)
    print("vault:", a.inner_text("#scanInfo"), a.inner_text("#total"))
    dest = KEYS["fresh"]["addr"]
    a.fill("#dest", dest); a.click("#wBtn")
    a.wait_for_function("document.querySelector('#wLog').textContent.includes('sent')", timeout=30000)
    time.sleep(3.5)
    print("withdraw log:", a.inner_text("#wLog").strip())
    print("fresh address balance:", bal(dest))
    a.screenshot(path="shot-vault.png")
    # payout: carol pays @alice and a name that does not exist
    c, ec = page_for(br, "carol")
    c.goto(BASE + "/drop"); wait_wallet(c)
    c.fill("#list", "@alice 0.01\n@nobody 1"); c.click("#checkBtn")
    c.wait_for_selector("#preview:not([hidden])", timeout=15000)
    print("payout check:", c.inner_text("#sumInfo"), c.inner_text("#sumTotal"))
    c.click("#sendBtn")
    c.wait_for_function("document.querySelector('#log').textContent.includes('Transaction 1 of 1')", timeout=30000)
    print("payout:", c.inner_text("#log").strip())
    c.screenshot(path="shot-drop.png")
    a.goto(BASE + "/vault"); wait_wallet(a); a.click("#openBtn")
    a.wait_for_function("/Found 2/.test(document.querySelector('#scanInfo').textContent)", timeout=30000)
    print("vault after payout:", a.inner_text("#scanInfo"), a.inner_text("#total"))
    ea += ec
    errs = [e for e in ea + eb if "favicon" not in e]
    print("page errors:", errs or "none")
    assert bal(dest) > 0, "withdraw did not arrive"
    br.close()
print("E2E OK")
