import { CONFIG } from "./config.js";
import { $, wireChrome, wireWallet, connect, ensureChain, why } from "./chain.js";
wireChrome(); wireWallet();
document.querySelectorAll("[data-addr]").forEach(a => { a.href = CONFIG.EXPLORER + "/address/" + a.dataset.addr; a.target = "_blank"; a.rel = "noopener"; });
$("#addNet").onclick = async () => {
  const note = $("#addNetNote");
  try { await connect(); await ensureChain(); note.textContent = "Elysium is set up in your wallet."; }
  catch (e) { note.textContent = why(e); }
};
// highlight the section in view
const links = [...document.querySelectorAll(".toc a")];
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id)); }), { rootMargin: "-30% 0px -60% 0px" });
document.querySelectorAll(".doc section").forEach(s => io.observe(s));
