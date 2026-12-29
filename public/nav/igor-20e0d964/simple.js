"use strict";
(() => {
const $ = (i) => document.getElementById(i), M = window.NAV_MODEL, UID = window.NAV_UID || "x", KEY = "navigator-simple:" + UID, JKEY = "navigator-muc-v1:" + UID;
const API = "https://script.google.com/macros/s/AKfycbyNZMyH5wZ6bfYBWSS2fMqQX2I8mugu4t9ZHB3BMFZBDE8nLOzMoZKzqrl_OvayQ9bH1w/exec";
const WAIT = 15, SKIP = 60, FAR = 1.2;           // минут до подсказки, минут не предлагать пустую точку, км: дальше — уже другое место
const ALL = [...M.points, ...M.stand];
let st = { cur: null, skip: {}, went: 0, log: [], shift: null }, pos = null, gpsOff = false;
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
st = { ...st, ...read(KEY, {}) }; delete st.arr;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); return true; } catch (e) { return false; } };
const parts = (d) => { const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d), g = (t) => p.find((x) => x.type === t).value; return { h: +g("hour"), m: +g("minute"), t: g("hour") + ":" + g("minute") }; };
const day = (d) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dist = (a, b) => { const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.hypot(x, y) * 6371; };
const drive = (p) => { if (!pos) return null; const k = dist(pos, p.ll) * 1.35; return Math.max(1, Math.round((Math.min(k, 9) / 26 + Math.max(0, k - 9) / 70) * 60)); };   // минут, грубо: город 26 км/ч, дальше трасса 70
const near = (ll, list) => list.map((p) => ({ p, d: dist(ll, p.ll) })).sort((a, b) => a.d - b.d)[0];
// доля заказов в аэропорт: час дня × место; место уточняется отметками водителя
function chance(p, at) {
  const t = parts(at), f = t.m / 60, h = M.hour[t.h] * (1 - f) + M.hour[(t.h + 1) % 24] * f;
  let a = p.a, e = p.e; for (const l of st.log) if (l.p === p.id) { a += l.air; e += l.x; }
  return Math.min(0.6, h * (a + M.k) / (e + M.k));
}
const ranked = () => M.points.map((p) => { const d = drive(p); return { p, d, c: chance(p, new Date(Date.now() + (d || 15) * 60000)) }; })
  .map((x) => ({ ...x, s: x.c * Math.exp(-(x.d || 0) / 45) })).sort((a, b) => b.s - a.s);
// пустая точка отдыхает час, вместе с соседними: заказы там те же
const free = (p) => !ALL.some((q) => st.skip[q.id] > Date.now() - SKIP * 60000 && dist(p.ll, q.ll) < FAR);
function pick() { const r = ranked(); let x = r.find((q) => free(q.p)); if (!x) { st.skip = {}; x = r[0]; } st.cur = x.p.id; st.went = 0; save(); }

function draw() {
  $("clock").textContent = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date());
  $("ride").hidden = !!st.shift; $("stand").hidden = !st.shift;
  if (st.shift) return drawShift();
  if (!M.points.some((p) => p.id === st.cur) || !st.went || Date.now() - st.went > 45 * 60000) pick();
  const r = ranked(), x = r.find((q) => q.p.id === st.cur), p = x.p, low = x.c < 0.07;
  $("kick").textContent = low ? "На аэропорт сейчас не рассчитывай" : "Лучшее место на аэропорт сейчас"; $("kick").classList.toggle("warn", low);
  $("name").textContent = p.name;
  $("dist").textContent = p.where + (x.d !== null ? " · примерно " + x.d + " мин езды" : gpsOff ? " · включите геопозицию, чтобы учитывать дорогу" : "");
  if (pos && dist(pos, [48.3538, 11.7861]) < 4) $("dist").textContent += " · вы в аэропорту: раньше следующий заказ чаще всего приходил прямо здесь";
  $("chance").textContent = "Из 100 обычных заказов отсюда в это время в аэропорт едут примерно " + Math.round(x.c * 100) + ".";
  $("go").href = "https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=" + p.ll.join(",");
  $("areas").textContent = [...r].sort((a, b) => b.c - a.c).map((q) => q.p.area).filter((v, i, a) => a.indexOf(v) === i).slice(0, 4).join(" · ");
}
function clock() {
  if (!st.shift) return; const s = Math.max(0, Math.floor((Date.now() - st.shift.t0) / 1000)), h = Math.floor(s / 3600), z = (n) => String(n).padStart(2, "0");
  $("time").textContent = (h ? h + ":" + z(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ":" + z(s % 60);
  $("hint").hidden = s < WAIT * 60 || st.shift.hist.includes("m");
}
function drawShift() {
  const S = st.shift, a = S.hist.filter((x) => x === "m").length, n = S.hist.length;
  $("where").value = S.point; $("nO").textContent = n - a; $("nA").textContent = a;
  $("sum").textContent = "Всего пришло заказов: " + n + ", из них в аэропорт: " + a;
  $("undo").disabled = !n;
  $("gps").textContent = S.gps == null ? (gpsOff ? "Геопозиция выключена: проверьте точку сами" : "Определяю место…") : S.gps > FAR * 1000 ? "До этой точки " + (S.gps / 1000).toFixed(1).replace(".", ",") + " км. Выберите ближайшую, если стоите не здесь" : "До точки " + S.gps + " м";
  clock();
}
$("where").innerHTML = ALL.map((p) => '<option value="' + p.id + '">' + p.name + "</option>").join("");
const byId = (id) => ALL.find((p) => p.id === id);
const setGps = () => { if (st.shift) st.shift.gps = pos ? Math.round(dist(pos, byId(st.shift.point).ll) * 1000) : null; };

function locate(done) {
  const no = () => { gpsOff = true; draw(); };
  if (!navigator.geolocation) return no();
  navigator.geolocation.getCurrentPosition((g) => { pos = [g.coords.latitude, g.coords.longitude]; gpsOff = false; if (done) done(); draw(); }, no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}
$("go").onclick = () => { st.went = Date.now(); save(); };
$("other").onclick = () => { st.skip[st.cur] = Date.now(); pick(); draw(); locate(); };
$("here").onclick = () => {
  st.shift = { t0: Date.now(), point: st.cur, hist: [], gps: null, hand: false }; $("saved").textContent = "";
  if (!save()) alert("Телефон не даёт сохранить замер."); draw(); window.scrollTo(0, 0);
  const t0 = st.shift.t0;                         // отсчёт идёт сразу, точку уточняем по GPS
  locate(() => { const S = st.shift; if (!S || S.t0 !== t0) return; if (!S.hand) S.point = near(pos, ALL).p.id; setGps(); save(); });
};
$("where").onchange = () => { st.shift.point = $("where").value; st.shift.hand = true; setGps(); save(); draw(); };
$("plus").onclick = () => { st.shift.hist.push("o"); save(); draw(); };
$("plusA").onclick = () => { st.shift.hist.push("m"); save(); draw(); };
$("undo").onclick = () => { st.shift.hist.pop(); save(); draw(); };

// ---- журнал: тот же, что в старой версии, и та же общая таблица
const journal = () => ({ version: 1, synced: [], syncBad: [], logs: [], points: [], housing: [], signals: [], notes: {}, eta: {}, ...read(JKEY, {}) });
const putJ = (j) => { try { localStorage.setItem(JKEY, JSON.stringify(j)); return true; } catch (e) { return false; } };
const api = (b) => fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...b, token: localStorage.getItem("navigator-token") }) }).then((r) => r.json());
let busy = false;
async function sync() {
  if (busy) return; const j = journal(), done = new Set([...j.synced, ...j.syncBad]), todo = j.logs.filter((l) => !done.has(l.id)).slice(0, 200);
  if (!todo.length) return; busy = true;
  try {
    const r = await api({ type: "nav_log", rows: todo.map((l) => ({ ...l, pointName: byId(l.point) ? byId(l.point).name : l.point })) });
    if (r && r.ok && Array.isArray(r.ids)) { const k = journal(), got = new Set(r.ids); k.synced = [...k.synced, ...r.ids]; k.syncBad = [...k.syncBad, ...todo.filter((l) => !got.has(l.id)).map((l) => l.id)]; putJ(k); }
  } catch (e) {} finally { busy = false; }
}
function finish(took) {
  const S = st.shift, now = new Date(); let min = Math.max(1, Math.round((now - S.t0) / 60000));
  if (min > 240) { const v = prompt("Отсчёт идёт " + Math.round(min / 60) + " ч. Сколько минут вы реально стояли?", String(min)); if (v === null) return; const n = Math.round(Number(v.replace(",", "."))); if (!(n >= 1 && n <= 1440)) return alert("Нужно число минут."); min = n; }
  const air = S.hist.filter((x) => x === "m").length, n = Math.max(S.hist.length, took ? 1 : 0), p = byId(S.point), t0 = new Date(S.t0);
  const row = { date: day(t0), time: parts(t0).t, point: S.point, minutes: String(min), offers: String(n), airport: String(air), accepted: took ? "1" : "0", completed: took ? "1" : "0", category: "Все", revenue: "", note: S.gps != null ? "GPS: " + S.gps + " м от точки" : "", method: "timer", forecast: "", id: Date.now().toString(36) + Math.random().toString(36).slice(2, 9) };
  const j = journal(); j.logs.push(row); if (!putJ(j)) return alert("Не удалось сохранить. Освободите место в телефоне, отсчёт не остановлен.");
  // прогноз учится только на отмеченных заказах и только если водитель правда был рядом
  const m = near(p.ll, M.points); if (S.hist.length && m.d < FAR && (S.gps == null || S.gps <= FAR * 1000)) st.log.push({ p: m.p.id, t: S.t0, id: row.id, air, x: Math.round(S.hist.length * chance(m.p, t0) * 1000) / 1000 });
  st.log = st.log.slice(-2000); if (!took) st.skip[S.point] = Date.now();
  st.shift = null; st.cur = null; st.went = 0; save(); draw(); locate(); window.scrollTo(0, 0);
  $("saved").innerHTML = "Записано: " + p.name + ", " + min + " мин, заказов " + n + ", в аэропорт " + air + '. <a href="#" id="del" style="color:inherit">Отменить запись</a>';
  $("del").onclick = (e) => { e.preventDefault(); const k = journal(); k.logs = k.logs.filter((l) => l.id !== row.id); putJ(k); st.log = st.log.filter((l) => l.id !== row.id); save(); api({ type: "nav_del", id: row.id }).then(() => {}, () => {}); $("saved").textContent = "Запись отменена."; };
  sync();
}
$("took").onclick = () => finish(true); $("left").onclick = () => finish(false);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { draw(); locate(); sync(); } });
window.addEventListener("online", sync);
setInterval(clock, 1000); setInterval(() => { if (!document.hidden) draw(); }, 15000); setInterval(() => { if (!document.hidden && !st.shift) locate(); sync(); }, 60000);
draw(); locate(); sync();
})();
