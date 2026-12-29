"use strict";
(() => {
const $ = (i) => document.getElementById(i), M = window.NAV_MODEL, KEY = "navigator-simple:" + (window.NAV_UID || "x");
const WAIT = 15, NEAR = 300, SKIP = 60;           // минут на точке, метров до точки, минут не предлагать пустую точку
let st = { cur: null, skip: {}, went: 0, arr: 0, log: [] }, pos = null, gpsOff = false;
try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
const berlin = (d) => { const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d), g = (t) => p.find((x) => x.type === t).value; return { h: +g("hour"), m: +g("minute"), we: /Sat|Sun/.test(g("weekday")) }; };
const dist = (a, b) => { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.hypot(x, y) * 6371; };
const drive = (p) => { if (!pos) return null; const k = dist(pos, p.ll) * 1.35; return Math.max(1, Math.round((Math.min(k, 9) / 26 + Math.max(0, k - 9) / 70) * 60)); };   // минут, грубо: город 26 км/ч, дальше трасса 70
// доля заказов в аэропорт: час дня × место; место уточняется отметками водителя
function chance(p, at) {
  const t = berlin(at), i = t.h, j = (t.h + 1) % 24, f = t.m / 60, h = M.hour[i] * (1 - f) + M.hour[j] * f;
  let a = p.a, e = p.e; for (const l of st.log) if (l.p === p.id) { a += l.air; e += l.x; }
  return Math.min(0.6, h * (a + M.k) / (e + M.k));
}
function ranked() {
  const now = Date.now();
  return M.points.map((p) => { const d = drive(p); return { p, d, c: chance(p, new Date(now + (d || 15) * 60000)) }; })
    .map((x) => ({ ...x, s: x.c * Math.exp(-(x.d || 0) / 45) })).sort((a, b) => b.s - a.s);
}
// пустая точка отдыхает час, вместе с соседними ближе 1,2 км: заказы там те же
const free = (id) => { const p = M.points.find((q) => q.id === id); return !M.points.some((q) => st.skip[q.id] > Date.now() - SKIP * 60000 && dist(p.ll, q.ll) < 1.2); };
function pick() { const r = ranked(); let x = r.find((q) => free(q.p.id)); if (!x) { st.skip = {}; x = r[0]; } st.cur = x.p.id; st.went = st.arr = 0; save(); }
function draw() {
  if (!M.points.some((p) => p.id === st.cur) || st.went && Date.now() - st.went > 3 * 3600000 || !st.went && !st.arr && $("ask").hidden) pick();
  const r = ranked(), x = r.find((q) => q.p.id === st.cur), p = x.p, n = Math.round(x.c * 100), low = x.c < 0.07;
  $("clock").textContent = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date());
  $("kick").textContent = low ? "На аэропорт сейчас не рассчитывай" : st.arr ? "Вы на месте" : "Лучшее место на аэропорт сейчас"; $("kick").classList.toggle("warn", low);
  $("name").textContent = p.name;
  $("dist").textContent = st.arr ? p.where : x.d === null ? p.where + (gpsOff ? " · включите геопозицию, чтобы учитывать дорогу" : "") : p.where + " · примерно " + x.d + " мин езды";
  if (pos && dist(pos, [48.3538, 11.7861]) < 4) $("dist").textContent += " · вы в аэропорту: раньше следующий заказ чаще всего приходил прямо здесь";
  $("chance").textContent = "Из 100 обычных заказов отсюда в это время в аэропорт едут примерно " + n + ".";
  const left = st.arr ? Math.ceil(WAIT - (Date.now() - st.arr) / 60000) : null;
  $("timer").hidden = left === null; $("timer").textContent = left > 0 ? "Ждём ещё " + left + " мин" : "15 минут прошло. Пусто? Жмите «Пусто, дальше»";
  $("go").href = "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=" + p.ll.join(",");
  $("go").hidden = !!st.arr;
  $("areas").textContent = [...r].sort((a, b) => b.c - a.c).map((q) => q.p.area).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4).join(" · ");
}
const next = () => { $("ask").hidden = true; $("acts").hidden = false; st.went = st.arr = 0; st.cur = null; save(); draw(); locate(); window.scrollTo(0, 0); };
const mark = (air) => { const p = M.points.find((q) => q.id === st.cur); st.log.push({ p: p.id, t: Date.now(), air, x: Math.round(chance(p, new Date()) * 1000) / 1000 }); st.log = st.log.slice(-2000); };
function locate() {
  if (!navigator.geolocation) { gpsOff = true; return draw(); }
  navigator.geolocation.getCurrentPosition((g) => { pos = [g.coords.latitude, g.coords.longitude]; gpsOff = false;
    const p = M.points.find((q) => q.id === st.cur); if (p && st.arr && dist(pos, p.ll) > 1) { st.arr = st.went = 0; st.cur = null; save(); }   // уехал с точки: выбираем заново отсюда
    else if (p && !st.arr && dist(pos, p.ll) * 1000 <= NEAR) { st.arr = Date.now(); save(); } draw(); },
    () => { gpsOff = true; draw(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}
$("go").onclick = () => { st.went = Date.now(); save(); };
$("empty").onclick = () => { if (st.arr) mark(0); st.skip[st.cur] = Date.now(); next(); };   // если на точке не были, это не наблюдение
$("took").onclick = () => { if (!st.arr) return next();   // заказ по дороге: к точке не относится
  $("acts").hidden = true; $("ask").hidden = false; };
$("toAir").onclick = () => { mark(1); next(); };
$("toOther").onclick = () => { mark(0); next(); };
document.addEventListener("visibilitychange", () => { if (!document.hidden) { draw(); locate(); } });
setInterval(() => { if (!document.hidden) { draw(); } }, 15000); setInterval(() => { if (!document.hidden) locate(); }, 60000);
draw(); locate();
})();
