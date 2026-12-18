import { $, wireChrome, wireWallet, explorer } from "./chain.js";
wireChrome(); wireWallet();
document.querySelectorAll("[data-addr]").forEach(a => { a.href = explorer("account", a.dataset.addr); a.target = "_blank"; a.rel = "noopener"; });
// highlight the section in view
const links = [...document.querySelectorAll(".toc a")];
const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle("on", a.getAttribute("href") === "#" + e.target.id)); }), { rootMargin: "-30% 0px -60% 0px" });
document.querySelectorAll(".doc section").forEach(s => io.observe(s));
