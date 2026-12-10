import { T, LANGS, RTL } from "./i18n.js";
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
let lang = (() => { const s = LS.get("tq_lang"); if (s && LANGS[s]) return s;
  for (const l of navigator.languages || ["en"]) { const c = (l || "").slice(0, 2).toLowerCase(); if (LANGS[c]) return c; } return "en"; })();
const t = (k, v = {}) => (T[lang][k] || T.en[k] || k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
const $ = (id) => document.getElementById(id);
const SCREENS = ["screen-intro", "screen-phone", "screen-code", "screen-main", "screen-loading"];
const show = (id) => SCREENS.forEach((s) => { const el = $(s); if (el) el.hidden = s !== id; });
let report = null;

function weekStart(now = new Date()) {
  const d = new Date(now.getTime() - 4 * 3600e3), dow = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow, 4, 0, 0, 0);
}
function sample() {
  const since = weekStart(), per = [], base = [17, 19, 14, 21, 16, 12, 9];
  const days = Math.min(7, Math.floor((Date.now() - since) / 864e5) + 1);
  let total = 0;
  for (let i = 0; i < days; i++) { const d = new Date(since.getTime() + i * 864e5 + 8 * 3600e3); per.push([d, base[i]]); total += base[i]; }
  return { since, total, per, at: new Date() };
}
function render() {
  if (!report) return;
  const fd = new Intl.DateTimeFormat(lang, { weekday: "short", day: "2-digit", month: "2-digit" });
  const ft = new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  $("week").textContent = t("week_from", { d: ft.format(report.since) });
  $("accepted").textContent = report.total;
  $("days").innerHTML = report.per.map(([d, n]) => `<li>${fd.format(d)}: ${n}</li>`).join("");
  $("status").textContent = t("updated", { d: ft.format(report.at) });
  if ($("in-done").value === "") $("in-done").value = Math.round(report.total * 0.62);
  calc();
}
function calc() {
  const box = $("result"), done = parseInt($("in-done").value, 10);
  if (!report) return;
  if (isNaN(done)) { box.className = "result"; box.textContent = t("enter_done"); return; }
  const acc = report.total, pct = (100 * done) / acc, r = 2 * done - acc;
  const p = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(pct);
  box.className = "result " + (r < 0 ? "bad" : r <= 3 ? "warn" : "ok");
  box.innerHTML = `<b>${t("quota")}: ${p} %</b><br>${r >= 0 ? t("reserve", { n: r }) : t("below", { n: -r })}`;
}
function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.includes(lang) ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
  document.querySelectorAll("[data-ph]").forEach((el) => (el.placeholder = t(el.dataset.ph)));
  $("lang").value = lang;
  render();
}
window.addEventListener("DOMContentLoaded", () => {
  const sel = $("lang");
  for (const [c, n] of Object.entries(LANGS)) { const o = document.createElement("option"); o.value = c; o.textContent = n; sel.appendChild(o); }
  sel.onchange = () => { lang = sel.value; LS.set("tq_lang", lang); applyLang(); };
  applyLang();
  $("btn-start").onclick = () => show("screen-phone");
  $("btn-phone").onclick = () => { $("in-code").value = ""; show("screen-code"); };
  $("btn-code").onclick = () => { show("screen-loading"); setTimeout(() => { report = sample(); show("screen-main"); $("me").textContent = "Demo"; render(); }, 900); };
  $("btn-refresh").onclick = () => { if (report) { report.at = new Date(); render(); } };
  $("btn-logout").onclick = () => { report = null; $("in-done").value = ""; show("screen-intro"); };
  $("in-done").oninput = calc;
  show("screen-intro");
});
