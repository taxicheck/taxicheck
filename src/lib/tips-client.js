// Отзывы пассажиров. Хранятся в Google-таблице владельца (scripts/feedback-apps-script.js),
// на сайте видны только одобренные владельцем.
import { EX } from "./texts.js";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
export function initTips(root, scope) {
  if (!root) return;
  const url = root.dataset.url;
  const lang = document.documentElement.lang, x = EX[lang];
  const list = root.querySelector("[data-tips-list]"), form = root.querySelector("form"), msg = root.querySelector("[data-tips-msg]");
  const say = (t, ok) => { msg.style.color = ok ? "var(--good)" : "var(--warn)"; msg.textContent = t; };
  const show = (items) => {
    list.innerHTML = items.length ? items.slice(0, 30).map((t) => `<div class="rev"><div class="rev-head"><strong>${esc(t.where)}${t.app ? " · " + esc(t.app) : ""}${t.price ? " · " + esc(t.price) + " €" : ""}</strong><span>${esc(t.when || t.d)}</span></div><p>${esc(t.text)}</p></div>`).join("") : `<p class="empty">${x.tipsEmpty}</p>`;
  };
  if (url) fetch(url + (scope && scope !== "all" ? "?scope=" + encodeURIComponent(scope) : "")).then((r) => r.json()).then((d) => show(d.items || [])).catch(() => {});
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = (n) => form.querySelector(`[name=${n}]`).value.trim();
    if (f("text").length < 5) return say(x.tipsErr, false);
    const btn = form.querySelector("button"); btn.disabled = true;
    try {
      // text/plain — без лишнего запроса CORS; Apps Script читает тело как JSON
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ scope, where: f("where"), app: f("app"), when: f("when"), price: f("price"), text: f("text"), hp: f("hp"), lang }) });
      const d = await r.json();
      if (!d.ok) throw new Error();
      form.reset(); form.querySelector("[name=where]").value = root.dataset.where || "";
      say(x.tipsOk, true);
    } catch (err) { say(x.tipsFail, false); }
    btn.disabled = false;
  });
}
