from playwright.sync_api import sync_playwright
import urllib.request
B="http://127.0.0.1:8797"
WALLET = """
(() => {
  const KEYS = { alice: 31337n, bob: 4242n, dave: 777n }; const who = localStorage.getItem('who');
  const rpc = (method, params) => fetch(location.origin + '/__rpc', {method:'POST', body: JSON.stringify({jsonrpc:'2.0', id:1, method, params})}).then(r => r.json()).then(j => { if (j.error) throw new Error(j.error.message); return j.result; });
  window.ethereum = { async request({ method, params }) {
    const T = await import('/hushpay-core.js'), me = T.privToAddress(KEYS[who]);
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [me];
    if (method === 'eth_chainId') return '0x1863d';
    if (method === 'personal_sign') return T.signDigest(KEYS[who], T.personalHash(T.unhex(params[0])));
    if (method === 'eth_sendTransaction') return rpc('test_send', [params[0]]);
    throw new Error('wallet mock ' + method);
  }, on() {} };
})();
"""
with sync_playwright() as pw:
    br = pw.chromium.launch(); errs = []
    def page(who, w=1280, h=900):
        ctx = br.new_context(viewport={"width":w,"height":h}); ctx.add_init_script(f"localStorage.setItem('who','{who}');" + WALLET)
        def fwd(r):
            req = urllib.request.Request(B+"/__rpc", data=(r.request.post_data or "").encode(), method="POST"); r.fulfill(body=urllib.request.urlopen(req).read(), content_type="application/json", headers={"access-control-allow-origin":"*"})
        ctx.route("https://rpc.elysium.kinetiq.xyz/**", fwd)
        p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(str(e))); p.on("console", lambda m: m.type=="error" and "404" not in m.text and errs.append(m.text)); return p
    a = page("alice"); a.goto(B+"/"); a.wait_for_timeout(800)
    a.fill("#claimIn", "casper"); a.wait_for_timeout(600); a.click("#claimBtn"); a.wait_for_timeout(2000); print("claim:", a.inner_text("#claimNote"))
    b = page("bob")
    for v in ["0.05","0.1"]:
        b.goto(B+"/@casper"); b.wait_for_timeout(900); b.fill("#amt", v); b.click("#payBtn"); b.wait_for_timeout(2200); print("pay:", b.inner_text("#payErr"), b.inner_text("#sent")[:80].replace(chr(10)," "))
    b.screenshot(path="g-pay.png")
    dv = page("dave"); dv.goto(B+"/"); dv.wait_for_timeout(800); dv.fill("#claimIn", "lumen"); dv.wait_for_timeout(600); dv.click("#claimBtn"); dv.wait_for_timeout(2000); print("claim 2:", dv.inner_text("#claimNote"))
    b.goto(B+"/drop"); b.wait_for_timeout(800)
    b.fill("#list", "@casper 0.2\n@lumen 0.3\n@nobodyhere\n0x" + "12"*20 + " 1"); b.fill("#each", "0.4"); b.click("#checkBtn"); b.wait_for_timeout(2000)
    print("drop check:", b.inner_text("#sumInfo"), "|", b.inner_text("#sumTotal"), "|", b.inner_text("#rows").replace(chr(10)," / ")[:300])
    b.screenshot(path="g-drop.png", full_page=True)
    b.click("#sendBtn"); b.wait_for_timeout(3500); print("drop send:", b.inner_text("#log").strip(), "|", b.inner_text("#dropErr"))
    a.goto(B+"/vault"); a.wait_for_timeout(600); a.click("#openBtn"); a.wait_for_timeout(3000); print("vault:", a.inner_text("#total"), "|", a.inner_text("#scanInfo"), "|", a.inner_text("#openErr"))
    a.screenshot(path="g-vault.png")
    a.fill("#dest", "0x" + "77"*20); a.click("#wBtn"); a.wait_for_timeout(4500); print("withdraw:", a.inner_text("#wLog").replace(chr(10)," / "), "|", a.inner_text("#wErr"), "| total:", a.inner_text("#total"))
    # a stranger does not see casper's payments
    c = page("bob"); c.goto(B+"/vault"); c.wait_for_timeout(500); c.click("#openBtn"); c.wait_for_timeout(2500); print("stranger vault:", c.inner_text("#total"), c.inner_text("#scanInfo"))
    h = page("bob"); h.goto(B+"/"); h.wait_for_timeout(2500); h.screenshot(path="g-home.png")
    m = page("bob", 390, 844); m.goto(B+"/"); m.wait_for_timeout(1500); print("phone overflow:", m.evaluate("document.documentElement.scrollWidth-innerWidth")); m.screenshot(path="g-phone.png", full_page=True)
    m.goto(B+"/@casper"); m.wait_for_timeout(1000); print("phone pay overflow:", m.evaluate("document.documentElement.scrollWidth-innerWidth"))
    m.goto(B+"/drop"); m.wait_for_timeout(1000); print("phone drop overflow:", m.evaluate("document.documentElement.scrollWidth-innerWidth"))
    print("errors:", errs); br.close()
