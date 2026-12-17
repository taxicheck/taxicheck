import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions";
import { T, LANGS, RTL } from "./i18n.js";

const API_ID = 38382964;
const API_HASH = "__API_HASH__";
const BOT = "octopy_de_bot";
const ACCESS_URL = "https://script.google.com/macros/s/AKfycbyNZMyH5wZ6bfYBWSS2fMqQX2I8mugu4t9ZHB3BMFZBDE8nLOzMoZKzqrl_OvayQ9bH1w/exec";
// Octopy schickt nur Aufträge: jede eingehende Nachricht = ein angenommener Auftrag (Preis links, rechts, "Unbekannt", andere Sprachen – egal)
const ORDER_RE = /\S/;
const LAB = /\/q\/lab-/.test(location.pathname);   // Versuchsseite nur für den Inhaber
const LS = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

// ---------- language ----------
function pickLang() {
  try { const u = (new URLSearchParams(location.search).get("lang") || "").toLowerCase(); if (LANGS[u]) { LS.set("tq_lang", u); return u; } } catch {}
  const saved = LS.get("tq_lang");
  if (saved && LANGS[saved]) return saved;
  for (const l of navigator.languages || [navigator.language || "en"]) {
    const c = (l || "").slice(0, 2).toLowerCase();
    if (LANGS[c]) return c;
  }
  return "en";
}
let lang = pickLang();
const t = (k, vars = {}) => (T[lang][k] || T.en[k] || k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? "");

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.includes(lang) ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll("[data-ph]").forEach((el) => { el.placeholder = t(el.dataset.ph); });
  const sel = document.getElementById("lang");
  sel.value = lang;
  if (lastReport) renderReport(lastReport);
}

// ---------- week ----------
function weekStart(now = new Date()) {
  const d = new Date(now.getTime() - 4 * 3600e3);
  const dow = (d.getDay() + 6) % 7; // Mon=0
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow, 4, 0, 0, 0);
  return m;
}
const weekKey = (ws) => `tq_done_${ws.getFullYear()}-${ws.getMonth() + 1}-${ws.getDate()}`;

// ---------- UI helpers ----------
const $ = (id) => document.getElementById(id);
function show(id) {
  ["screen-intro", "screen-phone", "screen-code", "screen-pass", "screen-main", "screen-loading", "screen-wait", "screen-blocked"].forEach((s) => {
    $(s).hidden = s !== id;
  });
}
function err(msg) { const e = $("error"); e.textContent = msg || ""; e.hidden = !msg; }
function waitFor(buttonId, inputId) {
  return new Promise((resolve) => {
    const b = $(buttonId);
    const h = () => { const v = $(inputId).value.trim(); if (!v) return; b.removeEventListener("click", h); resolve(v); };
    b.addEventListener("click", h);
    $(inputId).onkeydown = (e) => { if (e.key === "Enter") h(); };
  });
}

// ---------- telegram ----------
let client = null;
let lastReport = null;

function makeClient() {
  const s = new StringSession(LS.get("tq_session", ""));
  return new TelegramClient(s, API_ID, API_HASH, {
    connectionRetries: 5,
    useWSS: true,
    deviceModel: "TaxiCheck Quota (web)",
    appVersion: "1.0",
    systemVersion: navigator.platform || "web",
  });
}

function saveFleet() {
  const code = ($("in-fleet").value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code && !$("in-consent").checked) { err(t("need_consent")); return false; }
  if (code) { LS.set("tq_fleet", code); LS.set("tq_consent", "1"); } else { LS.del("tq_fleet"); }
  return true;
}

function normPhone(v) {
  let x = (v || "").replace(/[^\d+]/g, "");
  if (x.startsWith("00")) x = "+" + x.slice(2);
  else if (x.startsWith("0")) x = "+49" + x.slice(1);
  else if (!x.startsWith("+")) x = "+" + x;
  return x;
}
function errText(e) {
  const m = e?.errorMessage || e?.message || String(e || "");
  const map = { PHONE_NUMBER_INVALID: "e_phone", PHONE_CODE_INVALID: "e_code", PHONE_CODE_EMPTY: "e_code", PHONE_CODE_EXPIRED: "e_expired",
    PASSWORD_HASH_INVALID: "e_pass", PHONE_NUMBER_BANNED: "e_banned", PHONE_NUMBER_FLOOD: "e_flood", SESSION_PASSWORD_NEEDED: "pass_label" };
  for (const k in map) if (m.includes(k)) return t(map[k]);
  if (/FLOOD/.test(m)) { const s = (m.match(/(\d+)/) || [])[1]; return t("e_flood") + (s ? " (" + Math.ceil(s / 60) + " min)" : ""); }
  if (/PHONE_MIGRATE|NETWORK|timeout|Not connected|disconnect/i.test(m)) return t("e_net");
  return t("err_generic") + " " + m;
}
const PENDING_MS = 15 * 60e3;
function getPending() { try { const p = JSON.parse(LS.get("tq_pending", "null")); return p && Date.now() - p.at < PENDING_MS ? p : null; } catch { return null; } }

async function login() {
  err("");
  if (!saveFleet()) return;
  LS.del("tq_pending"); LS.del("tq_session");
  client = makeClient();
  show("screen-loading");
  try { await client.connect(); } catch (e) { err(errText(e)); show("screen-intro"); return; }
  show("screen-phone");
  while (true) {
    const phone = normPhone(await waitFor("btn-phone", "in-phone"));
    $("in-phone").value = phone; err(""); $("btn-phone").disabled = true;
    try {
      const r = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone);
      LS.set("tq_session", client.session.save());
      LS.set("tq_pending", JSON.stringify({ phone, hash: r.phoneCodeHash, at: Date.now() }));
      $("btn-phone").disabled = false;
      break;
    } catch (e) { $("btn-phone").disabled = false; err(errText(e)); }
  }
  await enterCode();
}

async function enterCode() {
  const p = getPending();
  if (!p) { show("screen-intro"); return; }
  show("screen-code"); $("in-code").value = "";
  $("code-phone").textContent = p.phone;
  while (true) {
    const code = (await waitFor("btn-code", "in-code")).replace(/\D/g, "");
    err(""); $("btn-code").disabled = true;
    try {
      const r = await client.invoke(new Api.auth.SignIn({ phoneNumber: p.phone, phoneCodeHash: p.hash, phoneCode: code }));
      $("btn-code").disabled = false;
      if (r instanceof Api.auth.AuthorizationSignUpRequired) { err(t("e_noacc")); LS.del("tq_pending"); show("screen-intro"); return; }
      break;
    } catch (e) {
      $("btn-code").disabled = false;
      const m = e?.errorMessage || e?.message || "";
      if (m.includes("SESSION_PASSWORD_NEEDED")) { await enterPassword(); return; }
      err(errText(e));
      if (/EXPIRED/.test(m)) { LS.del("tq_pending"); show("screen-intro"); return; }
    }
  }
  await finishLogin();
}

async function enterPassword() {
  show("screen-pass"); $("in-pass").value = "";
  while (true) {
    const pw = await waitFor("btn-pass", "in-pass");
    err(""); $("btn-pass").disabled = true;
    try {
      await client.signInWithPassword({ apiId: API_ID, apiHash: API_HASH }, { password: async () => pw, onError: (e) => { throw e; } });
      $("btn-pass").disabled = false;
      break;
    } catch (e) { $("btn-pass").disabled = false; err(errText(e)); $("in-pass").value = ""; }
  }
  await finishLogin();
}

async function finishLogin() {
  LS.del("tq_pending");
  LS.set("tq_session", client.session.save());
  await openMain();
}

// Tageskey: ab der Woche 21.12.2026 nach Ortszeit; ältere Wochen behalten UTC-Keys (sonst zählt der Server Tagesmaxima doppelt)
const LOCAL_KEYS_FROM = new Date(2026, 11, 21, 4, 0, 0);
const dayKey = (d, weekSince) => (weekSince >= LOCAL_KEYS_FROM ? ymd(d) : d.toISOString().slice(0, 10));
async function countAccepted(since) {
  const entity = await client.getEntity(BOT);
  const perDay = new Map();
  let total = 0;
  for await (const m of client.iterMessages(entity, { limit: 3000 })) {
    const d = new Date(m.date * 1000);
    if (d < since) break;
    if (m.out || !m.message) continue;
    if (ORDER_RE.test(m.message)) {
      total++;
      const key = dayKey(d, since);
      perDay.set(key, (perDay.get(key) || 0) + 1);
    }
  }
  return { total, perDay: [...perDay.entries()].sort() };
}

// ---------- Vorwochen: angenommen je Uber-Woche (Mo 04:00 – Mo 04:00), durchgeführt trägt man aus Uber Driver ein ----------
async function countWeeks(n) {
  const entity = await client.getEntity(BOT), cur = weekStart();
  const weeks = []; for (let i = 1; i <= n; i++) weeks.push({ since: new Date(cur.getTime() - i * 7 * 864e5), until: new Date(cur.getTime() - (i - 1) * 7 * 864e5), total: 0, per: new Map() });
  const oldest = weeks[weeks.length - 1].since;
  let minD = Infinity, sawOlder = false;
  for await (const m of client.iterMessages(entity, { limit: 5000 })) {
    const d = new Date(m.date * 1000);
    if (d < oldest) { sawOlder = true; break; }
    minD = Math.min(minD, d.getTime());
    if (m.out || !m.message || !ORDER_RE.test(m.message)) continue;
    const w = weeks.find((x) => d >= x.since && d < x.until); if (!w) continue;
    w.total++; const k = dayKey(d, w.since); w.per.set(k, (w.per.get(k) || 0) + 1);
  }
  // Woche ist nur vollständig, wenn der Octopy-Chat schon vor ihrem Beginn existierte (sonst: angenommen zu niedrig → Quote zu gut)
  weeks.forEach((w) => { w.complete = sawOlder || minD < w.since.getTime(); });
  return weeks;
}
let histWeeks = [];
let prevWeeks = null;             // 2 Vorwochen für die rollierende 14-Tage-Schätzung
const UBER_K = 1;                // keine Korrektur: nur echte Zahlen (nach Zählung aller Octopy-Nachrichten weicht es ~1 Punkt ab; Gelb bis 53 % deckt das ab)
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function renderHist() {
  const fd = new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit" }), nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  $("hist-body").innerHTML = histWeeks.map((w, i) => {
    const v = LS.get(weekKey(w.since)) || "";
    const pct = !w.total || !w.complete ? t("no_octopy") : v !== "" ? nf.format(100 * UBER_K * Number(v) / w.total) + " %" : "–";
    return `<div style="display:flex;gap:8px;align-items:center;margin:8px 0"><div style="flex:1"><b>${fd.format(w.since)}–${fd.format(new Date(w.until.getTime() - 864e5))}</b><br><span class="small">${t("accepted_label")}: ${w.total}</span></div><input data-hw="${i}" type="number" inputmode="numeric" min="0" style="width:90px" placeholder="${t("hist_done")}" value="${v}"><b style="width:64px;text-align:right">${pct}</b></div>`;
  }).join("");
  let a = 0, d = 0, ok = true;
  let n = 0, miss = 0;
  histWeeks.forEach((w) => { if (!w.total || !w.complete) { miss++; return; } const v = LS.get(weekKey(w.since)); if (v === null || v === "") ok = false; else { a += w.total; d += Number(v); n++; } });
  $("hist-sum").innerHTML = (ok && a ? `<b>${t("hist_sum", { n })}: ${nf.format(100 * UBER_K * d / a)} %</b> (${t("of", { d, a })})` : t("hist_need")) + (miss ? `<br><span class="small">${t("hist_miss", { n: miss })}</span>` : "");
  $("hist-body").querySelectorAll("input[data-hw]").forEach((inp) => inp.onchange = () => {
    const w = histWeeks[+inp.dataset.hw]; LS.set(weekKey(w.since), inp.value.trim()); renderHist(); sendHist(w);
  });
}
function sendHist(w) {                       // nur der Inhaber schickt Vorwochen an den Server (Fahrer-Seiten bleiben unberührt)
  if (!isOwner || !me || !w.complete) return;   // unvollständige Woche (Octopy erst später verbunden) nicht an den Server
  const v = LS.get(weekKey(w.since)) || "";
  const body = { type: "report", tg_id: String(me.id), fleet: "OWNER", week: ymd(w.since), accepted: w.total, done: v === "" ? "" : Number(v), per: [...w.per.entries()].sort() };
  fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }).catch(() => {});
}
async function showHist() {
  err(""); $("btn-hist").disabled = true; $("status").textContent = t("loading");
  try { histWeeks = await countWeeks(4); $("hist").hidden = false; renderHist(); histWeeks.forEach(sendHist); $("hist").scrollIntoView({ behavior: "smooth" }); }
  catch (e) { err(t("err_generic") + " " + (e?.errorMessage || e?.message || e)); }
  finally { $("btn-hist").disabled = false; $("status").textContent = ""; }
}

async function refresh() {
  err("");
  $("btn-refresh").disabled = true;
  $("status").textContent = t("loading");
  try {
    const since = weekStart();
    const { total, perDay } = await countAccepted(since);
    const pk = "tq_prevacc_" + weekKey(since);
    if (!LS.get(pk)) { try { const [w] = await countWeeks(1); if (w.total) LS.set(pk, String(w.total)); } catch (_) {} }
    try {
      if (isOwner) { const w4 = await countWeeks(4); prevWeeks = w4.slice(0, 2); w4.forEach(sendHist); }   // Inhaber: 4 Vorwochen gleich an den Server (für die Kalibrierung)
      else prevWeeks = await countWeeks(2);
    } catch (_) { prevWeeks = null; }
    lastReport = { since, total, perDay, at: new Date() };
    renderReport(lastReport);
  } catch (e) {
    const msg = e?.errorMessage || e?.message || String(e);
    err(/USERNAME_NOT_OCCUPIED|USERNAME_INVALID|No user has/.test(msg) ? t("err_nobot") : t("err_generic") + " " + msg);
  } finally {
    $("btn-refresh").disabled = false;
  }
}

function renderReport(r) {
  const fmtDay = new Intl.DateTimeFormat(lang, { weekday: "short", day: "2-digit", month: "2-digit" });
  const fmtTime = new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  $("week").textContent = t("week_from", { d: fmtTime.format(r.since) });
  $("accepted").textContent = r.total;
  $("days").innerHTML = "";
  for (const [k, n] of r.perDay) {
    const li = document.createElement("li");
    li.textContent = `${fmtDay.format(new Date(k + "T12:00:00"))}: ${n}`;
    $("days").appendChild(li);
  }
  if (!r.perDay.length) { const li = document.createElement("li"); li.textContent = t("no_orders"); $("days").appendChild(li); }
  $("status").textContent = t("updated", { d: fmtTime.format(r.at) });
  const wk = weekKey(r.since);
  if ($("in-done").dataset.wk === undefined) $("in-done").dataset.wk = wk;   // erster Aufbau: nichts löschen, was gerade eingetippt wurde
  else if ($("in-done").dataset.wk !== wk) { $("in-done").value = ""; $("in-start").value = ""; $("in-done").dataset.wk = wk; }   // neue Woche: alte Zahlen nicht übernehmen
  const saved = LS.get(wk);
  if (saved !== null && $("in-done").value === "") $("in-done").value = saved;
  { const ss = LS.get(wk + "_s"); if (ss !== null && $("in-start").value === "") $("in-start").value = ss; }
  calc();
}

function sendReport() {
  const fleet = LS.get("tq_fleet") || (isOwner ? "OWNER" : "");
  if (!fleet || !lastReport || !me) return;
  clearTimeout(reportTimer);
  reportTimer = setTimeout(() => {
    const d = parseInt($("in-done").value, 10), ws = lastReport.since;
    const body = { type: "report", tg_id: String(me.id), fleet, week: `${ws.getFullYear()}-${String(ws.getMonth() + 1).padStart(2, "0")}-${String(ws.getDate()).padStart(2, "0")}`,
      accepted: lastReport.total, done: isNaN(d) ? "" : d, per: lastReport.perDay };
    fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }).catch(() => {});
  }, 1500);
}

function calc() {
  sendReport();
  const box = $("result"), more = $("result-more");
  const done = parseInt($("in-done").value, 10);
  if (!lastReport) return;
  const sv = $("in-start").value.trim().replace(",", ".");
  LS.set(weekKey(lastReport.since) + "_s", sv);
  more.innerHTML = ""; $("result2").hidden = true;
  if (isNaN(done)) { box.className = "result"; box.textContent = t("enter_done"); return; }
  LS.set(weekKey(lastReport.since), String(done));
  const acc = lastReport.total;
  if (acc === 0) { box.className = "result"; box.textContent = t("no_orders"); return; }
  const K = UBER_K, nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  // C = Zähler in Uber-Werten (K × durchgeführt bzw. Startquote × Basis), T = angenommene laut Octopy
  // Puffer gegen eine Sicherheitslinie von 51,5 % statt 50 %: unser Zählstand liegt bis ~1,3 Punkte über Ubers Zahl
  const S = 0.515;
  const res = (C, T) => { const x = C / S - T; return x >= 0 ? Math.floor(x) : -Math.ceil((S * T - C) / (1 - S)); };
  const txt = (r) => (r >= 0 ? t("reserve", { n: r }) : t("below", { n: -r }));
  const pc = (C, T) => nf.format(100 * C / T) + " %";
  const dv = (w) => { const v = LS.get(weekKey(w.since)); return v === null || v === "" ? null : Number(v); };
  let C, T, how, mode = "two";
  if (prevWeeks && prevWeeks.length === 2 && prevWeeks.every((w) => w.total > 0 && w.complete && dv(w) !== null)) {
    // Uber rechnet über die letzten 14 Tage (geprüft an 3 Montagsmeldungen)
    // Basis = die 2 vollen Vorwochen (daraus kommt Ubers Montagszahl), dazu die laufende Woche; nichts fällt heraus
    const [w1, w2] = prevWeeks;
    // Wirklich: durchgeführt bleibt ganz; Uber zählt etwas mehr Angenommene als Octopy (≈ Octopy ÷ K)
    const D = done + dv(w1) + dv(w2), A = acc + w1.total + w2.total;
    T = A; C = K * D; how = t("real_note", { d: D, a: A });
  } else {
    const st = parseFloat(sv);
    // Ubers Montagszahl umfasst 2 Wochen → Gewicht = angenommene der 2 Vorwochen (fehlt eine: 2 × Vorwoche); ohne Basis keine Schätzung
    const p1 = prevWeeks && prevWeeks[0] ? prevWeeks[0].total : Number(LS.get("tq_prevacc_" + weekKey(lastReport.since))) || 0;
    const p2 = prevWeeks && prevWeeks[1] && prevWeeks[1].complete ? prevWeeks[1].total : 0;
    const W = p1 && p2 ? p1 + p2 : p1 ? 2 * p1 : 0;
    if (W && sv !== "" && !isNaN(st) && st >= 0 && st <= 100) {
      T = W + acc; C = st * W / 100 + K * done; how = t("est_note", { s: sv, w: W }); mode = "start";
    } else { T = acc; C = K * done; how = ""; }
  }
  // rot unter 50 %, gelb bis 53 % (Rechnung noch nicht bestätigt, Fehler bis ~2,7 Punkte), sonst grün
  const cls = (r, q) => "result " + (r < 0 ? "bad" : q < 53 ? "warn" : "ok");
  // Block 1: diese Woche (darauf hat der Fahrer jetzt Einfluss)
  const rw = res(K * done, acc);
  box.className = cls(rw, 100 * K * done / acc);
  const w1x = prevWeeks && prevWeeks[0], startFc = mode === "start" && w1x && w1x.total > 0 && dv(w1x) !== null;
  // im Startquote-Fall nur EINE Handlungszahl (die für Montag) – hier nur der Prozentsatz der Woche
  box.innerHTML = `<b>${t("this_week")}: ${pc(K * done, acc)}</b>` + (startFc ? "" : `<br>${txt(rw)}`);
  // Block 2: aktuelle Uber-Quote (Basis + diese Woche), eigene Farbe
  const b2 = $("result2");
  const w1s = prevWeeks && prevWeeks[0];
  if (mode === "start" && w1s && w1s.total > 0 && dv(w1s) !== null) {
    // Startquote-Fall (z. B. Kirill): Ubers Montagszahl enthält eine alte, schlechte Woche, die am Montag herausfällt.
    // Entscheidend ist daher der Montag: letzte Woche + diese Woche. Das ist die Hauptzahl; „jetzt“ nur klein darunter.
    const Cf = K * (done + dv(w1s)), Tf = acc + w1s.total, rf = res(Cf, Tf);
    b2.hidden = false; b2.className = cls(rf, 100 * Cf / Tf);
    // Octopy erst während der Vorwoche verbunden → angenommen evtl. zu niedrig → nie grün, Hinweis
    if (!w1s.complete && b2.className === "result ok") b2.className = "result warn";
    b2.innerHTML = `<b>${t("by_monday")}: ${pc(Cf, Tf)}</b><br>${rf >= 0 ? t("reserve", { n: rf }) : t("need_by_monday", { n: -rf })}<br><span class="small">${t("now_with_old", { p: pc(C, T) })}</span>` + (w1s.complete ? "" : `<br><span class="small">${t("prev_partial")}</span>`);
  } else if (mode === "start" && w1s && w1s.total > 0) {
    // Vorwoche ohne eingetragenes „durchgeführt“ → keine irreführende Riesenzahl, sondern Bitte um Eintrag
    b2.hidden = false; b2.className = "result warn";
    b2.innerHTML = `<b>${t("need_prev_done")}</b>`;
  } else if (T !== acc) {
    // Prognose: am Montag fällt die ältere Woche heraus; Basis = Vorwoche + diese Woche (Stand jetzt)
    const w1 = prevWeeks && prevWeeks[0];
    const hasFc = w1 && w1.total > 0 && w1.complete && dv(w1) !== null;
    const Cf = hasFc ? K * (done + dv(w1)) : 0, Tf = hasFc ? acc + w1.total : 0;
    // Farbe und Puffer nach der schlechteren der beiden Zahlen (jetzt / Montag) – nie falsch beruhigen
    let r = res(C, T), q = 100 * C / T;
    if (hasFc) { r = Math.min(r, res(Cf, Tf)); q = Math.min(q, 100 * Cf / Tf); }
    b2.hidden = false; b2.className = cls(r, q);
    const fc = hasFc ? `<br><span class="small">${t("monday_fc", { p: pc(Cf, Tf) })}</span>` : "";
    b2.innerHTML = `<b>${t("cur_quota")}: ${pc(C, T)}</b><br>${txt(r)}${fc}`;
  } else b2.hidden = true;
  more.innerHTML = `${t("week_real", { d: done, a: acc })}<br><span class="small">${how}</span>` + (prevWeeks === null ? `<br><span class="small">${t("prev_fail")}</span>` : "");
}

let me = null;
let fleetName = "", isOwner = false;
let reportTimer = null;
async function checkAccess() {
  if (!me) me = await client.getMe();
  const body = { type: "access", tg_id: String(me.id), name: [me.firstName, me.lastName].filter(Boolean).join(" "), username: me.username || "", fleet: LS.get("tq_fleet") || "", consent: LS.get("tq_consent") === "1" };
  const r = await fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  const j = await r.json();
  fleetName = j.fleet || ""; isOwner = !!j.owner;
  return j.status;
}

async function openMain() {
  err("");
  show("screen-loading");
  let st;
  try { st = await checkAccess(); } catch (e) { err(t("err_access")); show("screen-wait"); return; }
  if (st === "nofleet") { LS.del("tq_fleet"); await openMain(); err(t("err_nofleet")); return; }
  if (st === "blocked" || st === "killed") { show("screen-blocked"); try { await client.invoke(new Api.auth.LogOut()); } catch {} LS.del("tq_session"); return; }
  if (st !== "ok") { show("screen-wait"); return; }
  // Labor-Version: nur der Inhaber; alle anderen sehen „kein Zugang“ (Telegram-Konto bleibt angemeldet, nur diese Seite ist gesperrt)
  if (LAB && !isOwner) { show("screen-blocked"); const bp = document.querySelector("#screen-blocked p"); bp.removeAttribute("data-t"); bp.textContent = t("lab_only"); return; }
  show("screen-main");
  $("addfleet").hidden = !!LS.get("tq_fleet") || isOwner;
  $("me").textContent = [me.firstName, me.lastName].filter(Boolean).join(" ") + (fleetName ? " · " + t("fleet_of", { n: fleetName }) : "");
  await refresh();
}

async function logout() {
  try { if (client) await client.invoke(new Api.auth.LogOut()); } catch {}
  LS.del("tq_session");
  lastReport = null;
  me = null;
  $("in-done").value = "";
  show("screen-intro");
}

// ---------- start ----------
window.addEventListener("DOMContentLoaded", async () => {
  const sel = $("lang");
  for (const [code, name] of Object.entries(LANGS)) {
    const o = document.createElement("option"); o.value = code; o.textContent = name; sel.appendChild(o);
  }
  sel.onchange = () => { lang = sel.value; LS.set("tq_lang", lang); applyLang(); };
  applyLang();
  $("btn-start").onclick = login;
  if (LS.get("tq_fleet") && LS.get("tq_consent") === "1") { $("in-fleet").value = LS.get("tq_fleet"); $("in-consent").checked = LS.get("tq_consent") === "1"; }
  $("btn-refresh").onclick = refresh;
  $("btn-logout").onclick = logout;
  $("btn-check").onclick = openMain;
  $("btn-logout2").onclick = logout;
  $("btn-hist").onclick = showHist;
  $("btn-fleet2").onclick = async () => {
    const code = ($("in-fleet2").value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!code) return;
    if (!$("in-consent2").checked) { err(t("need_consent")); return; }
    LS.set("tq_fleet", code); LS.set("tq_consent", "1"); $("in-fleet").value = code; $("in-consent").checked = true;
    await openMain();
  };
  $("btn-back").onclick = () => { LS.del("tq_pending"); LS.del("tq_session"); location.reload(); };
  $("in-done").oninput = calc;
  $("in-start").oninput = calc;
  // fleet code can be prefilled from the link: ?f=CODE or #f=CODE
  try {
    const pf = (new URLSearchParams(location.search).get("f") || (location.hash.match(/[#&]f=([^&]+)/) || [])[1] || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (pf) { $("in-fleet").value = pf; LS.set("tq_fleet", pf); }
  } catch {}
  if (LS.get("tq_session")) {
    show("screen-loading");
    client = makeClient();
    try {
      await client.connect();
      if (getPending()) { await enterCode(); return; }
      if (await client.checkAuthorization()) { await openMain(); return; }
    } catch (e) { err(t("err_generic") + " " + (e?.message || e)); }
    LS.del("tq_session");
  }
  show("screen-intro");
});
