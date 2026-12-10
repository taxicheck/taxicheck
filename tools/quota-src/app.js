import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions";
import { T, LANGS, RTL } from "./i18n.js";

const API_ID = 38382964;
const API_HASH = "__API_HASH__";
const BOT = "octopy_de_bot";
const ACCESS_URL = "https://script.google.com/macros/s/AKfycbyNZMyH5wZ6bfYBWSS2fMqQX2I8mugu4t9ZHB3BMFZBDE8nLOzMoZKzqrl_OvayQ9bH1w/exec";
const ORDER_RE = /^\s*[≈~]?\s*\d+(?:[.,]\d{1,2})?\s*€\s*\|/;
const LS = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

// ---------- language ----------
function pickLang() {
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

async function login() {
  err("");
  if (!saveFleet()) return;
  client = makeClient();
  show("screen-phone");
  try {
    await client.start({
      phoneNumber: async () => { show("screen-phone"); return (await waitFor("btn-phone", "in-phone")).replace(/\s/g, ""); },
      phoneCode: async () => { show("screen-code"); $("in-code").value = ""; return await waitFor("btn-code", "in-code"); },
      password: async () => { show("screen-pass"); $("in-pass").value = ""; return await waitFor("btn-pass", "in-pass"); },
      onError: (e) => { err(t("err_generic") + " " + (e?.errorMessage || e?.message || e)); },
    });
    LS.set("tq_session", client.session.save());
    await openMain();
  } catch (e) {
    err(t("err_generic") + " " + (e?.errorMessage || e?.message || e));
    show("screen-intro");
  }
}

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
      const key = d.toISOString().slice(0, 10);
      perDay.set(key, (perDay.get(key) || 0) + 1);
    }
  }
  return { total, perDay: [...perDay.entries()].sort() };
}

async function refresh() {
  err("");
  $("btn-refresh").disabled = true;
  $("status").textContent = t("loading");
  try {
    const since = weekStart();
    const { total, perDay } = await countAccepted(since);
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
  const saved = LS.get(weekKey(r.since));
  if (saved !== null && $("in-done").value === "") $("in-done").value = saved;
  calc();
}

function sendReport() {
  const fleet = LS.get("tq_fleet");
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
  const box = $("result");
  const done = parseInt($("in-done").value, 10);
  if (!lastReport) return;
  if (isNaN(done)) { box.className = "result"; box.textContent = t("enter_done"); return; }
  LS.set(weekKey(lastReport.since), String(done));
  const acc = lastReport.total;
  if (acc === 0) { box.className = "result"; box.textContent = t("no_orders"); return; }
  const pct = (100 * done) / acc;
  const reserve = 2 * done - acc;
  const pctTxt = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(pct);
  if (reserve >= 0) {
    box.className = "result " + (reserve <= 3 ? "warn" : "ok");
    box.innerHTML = `<b>${t("quota")}: ${pctTxt} %</b><br>${t("reserve", { n: reserve })}`;
  } else {
    box.className = "result bad";
    box.innerHTML = `<b>${t("quota")}: ${pctTxt} %</b><br>${t("below", { n: -reserve })}`;
  }
}

let me = null;
let fleetName = "";
let reportTimer = null;
async function checkAccess() {
  if (!me) me = await client.getMe();
  const body = { type: "access", tg_id: String(me.id), name: [me.firstName, me.lastName].filter(Boolean).join(" "), username: me.username || "", fleet: LS.get("tq_fleet") || "", consent: LS.get("tq_consent") === "1" };
  const r = await fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  const j = await r.json();
  fleetName = j.fleet || "";
  return j.status;
}

async function openMain() {
  err("");
  show("screen-loading");
  let st;
  try { st = await checkAccess(); } catch (e) { err(t("err_access")); show("screen-wait"); return; }
  if (st === "nofleet") { LS.del("tq_fleet"); err(t("err_nofleet")); show("screen-intro"); return; }
  if (st === "blocked" || st === "killed") { show("screen-blocked"); try { await client.invoke(new Api.auth.LogOut()); } catch {} LS.del("tq_session"); return; }
  if (st !== "ok") { show("screen-wait"); return; }
  show("screen-main");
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
  if (LS.get("tq_fleet")) { $("in-fleet").value = LS.get("tq_fleet"); $("in-consent").checked = LS.get("tq_consent") === "1"; }
  $("btn-refresh").onclick = refresh;
  $("btn-logout").onclick = logout;
  $("btn-check").onclick = openMain;
  $("btn-logout2").onclick = logout;
  $("in-done").oninput = calc;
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
      if (await client.checkAuthorization()) { await openMain(); return; }
    } catch (e) { err(t("err_generic") + " " + (e?.message || e)); }
    LS.del("tq_session");
  }
  show("screen-intro");
});
