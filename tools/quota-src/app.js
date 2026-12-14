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
  show("screen-main");
  $("addfleet").hidden = !!LS.get("tq_fleet");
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
  $("btn-fleet2").onclick = async () => {
    const code = ($("in-fleet2").value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!code) return;
    if (!$("in-consent2").checked) { err(t("need_consent")); return; }
    LS.set("tq_fleet", code); LS.set("tq_consent", "1"); $("in-fleet").value = code; $("in-consent").checked = true;
    await openMain();
  };
  $("btn-back").onclick = () => { LS.del("tq_pending"); LS.del("tq_session"); location.reload(); };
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
      if (getPending()) { await enterCode(); return; }
      if (await client.checkAuthorization()) { await openMain(); return; }
    } catch (e) { err(t("err_generic") + " " + (e?.message || e)); }
    LS.del("tq_session");
  }
  show("screen-intro");
});
