import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions";
import { T, LANGS, RTL } from "./i18n.js";

const API_ID = 38382964;
const API_HASH = "__API_HASH__";
// Seiten /q/niko-… (u. ä.) lesen den REBUPRO-Bot statt Octopy – gleiche Regel: jede Nachricht = ein angenommener Auftrag
const REBU = /\/q\/(niko|rebu)-/.test(location.pathname);
const SOLO = /\/q\/(david|solo)-/.test(location.pathname);    // Einzelfahrer ohne Firma: gleiche Ansicht wie Kirill, kein Firmencode, meldet keine Zahlen an den Server
const KIRI = SOLO || /\/q\/kirill-/.test(location.pathname);   // Uber-Fenster nur Inhaber + Kirill (Salam unberührt)
const FUHR = /\/q\/fuhr-/.test(location.pathname);     // Fahrer der Firmen
const BOT = REBU ? "REBUPROBOT" : "octopy_de_bot";
const BOT_NAME = REBU ? "REBUPRO" : "Octopy";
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
const t = (k, vars = {}) => (T[lang][k] || T.en[k] || k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? "").replace(/Octopy/g, BOT_NAME);

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.includes(lang) ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = t(el.dataset.t); });
  document.querySelectorAll("[data-ph]").forEach((el) => { el.placeholder = t(el.dataset.ph); });
  const sel = document.getElementById("lang");
  sel.value = lang;
  if ($("langcap")) $("langcap").textContent = lang.toUpperCase() + " ▾";
  if (lastReport) renderReport(lastReport);
}

// ---------- week ----------
function weekStart(now = new Date()) {
  const d = new Date(now.getTime() - 4 * 3600e3);
  const dow = (d.getDay() + 6) % 7; // Mon=0
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow, 4, 0, 0, 0);
  return m;
}
// Reservierungen (Uber Reserve) kommen nicht über Octopy: der Fahrer trägt sie ein. „Durchgeführt“ aus Uber Driver enthält sie schon.
// _r = ganze Woche, _wr = bis Mittwoch 17 Uhr; angenommen = Octopy + Reservierungen
const intOr = (v) => { const n = parseInt(v, 10); return isNaN(n) || n < 0 ? null : n; };
const resOf = (since) => Math.max(intOr(LS.get(weekKey(since) + "_r")) || 0, intOr(LS.get(weekKey(since) + "_wr")) || 0);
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

// Inhaber: der Octopy-Verlauf wird pro „Aktualisieren“ nur EINMAL geladen, alle Zählungen lesen daraus (sonst 4× derselbe Verlauf → Telegram bremst)
let feed = null, refreshing = false;
const openFeed = (entity) => ({ it: client.iterMessages(entity, { limit: 8000, waitTime: 0.05 })[Symbol.asyncIterator](), buf: [], end: false });
async function* msgsOf(entity, opt) {
  if (!isOwner || !refreshing) { yield* client.iterMessages(entity, opt); return; }
  const f = feed || (feed = openFeed(entity));
  for (let i = 0; i < opt.limit; i++) {
    if (i >= f.buf.length) { if (f.end) return; const r = await f.it.next(); if (r.done) { f.end = true; return; } f.buf.push(r.value); }
    yield f.buf[i];
  }
}

// Tageskey: ab der Woche 21.12.2026 nach Ortszeit; ältere Wochen behalten UTC-Keys (sonst zählt der Server Tagesmaxima doppelt)
const LOCAL_KEYS_FROM = FUHR ? new Date(2099, 0, 1, 4, 0, 0) : new Date(2026, 11, 21, 4, 0, 0);   // Firmen-Fahrer: weiter UTC-Keys
const dayKey = (d, weekSince) => (weekSince >= LOCAL_KEYS_FROM ? ymd(d) : d.toISOString().slice(0, 10));
async function countAccepted(since) {
  const entity = await client.getEntity(BOT);
  const perDay = new Map();
  let total = 0;
  for await (const m of msgsOf(entity, { limit: 3000 })) {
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
  for await (const m of msgsOf(entity, { limit: 5000 })) {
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

// ---------- Uber-Fenster: letzte 200 angenommene bis Mittwoch 17:00 (nur Inhaber + Kirill) ----------
function lastWed17(now = new Date()) {
  const ws = weekStart(now), w = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 2, 17, 0, 0, 0);
  return w <= now ? w : new Date(w.getFullYear(), w.getMonth(), w.getDate() - 7, 17, 0, 0, 0);
}
const wed17Of = (since) => new Date(since.getFullYear(), since.getMonth(), since.getDate() + 2, 17, 0, 0, 0);
// Octopy-Nachricht: „78,09 € | Name | Map“, dann Abholung, Zeile „→“, Ziel. Ab Flughafen steht oft nur „Terminal 2“ ohne PLZ.
// Flughafen MUC: PLZ 85356 oder 85445 (Oberding), Flughafen/Airport/MUC, Terminal 1/2. 85354 ist die Stadt Freising.
const AIR_RE = /\b(?:85356|85445)\b|oberding|flughafen(?!\s*-?\s*str)|airport|\bMUC\b|\bterminal\s*[12]\b/i;
const plzOf = (x) => (x.match(/(?<![\d.,-])\d{5}(?!\d|[.,]\d)/) || (/österreich|austria/i.test(x) && x.match(/(?<!\d)\d{4}(?=\s+\p{Lu})/u)) || [""])[0];
function orderRoute(text) {
  const nl = text.indexOf("\n"), body = nl < 0 ? text : text.slice(nl + 1), k = body.search(/→|➡|->/);   // Kopfzeile mit Preis und Name bleibt außen vor
  if (k < 0) return { f: "", t: "", a: "" };
  const from = body.slice(0, k), to = body.slice(k + 1), fa = AIR_RE.test(from), ta = AIR_RE.test(to);
  return { f: plzOf(from) || (fa ? "85356" : ""), t: plzOf(to) || (ta ? "85356" : ""), a: fa === ta ? "" : fa ? "from" : "to" };
}
// ---------- Auftragsstatistik: nur PLZ (von/nach), Tag, Stunde, Preis – ohne Namen, Straßen, Telegram-ID; abschaltbar. Vorerst nur Inhaber ----------
const orderFacts = (m) => {
  const d = new Date(m.date * 1000), x = m.message, pr = x.match(/(\d{1,4}(?:[.,]\d{1,2})?)\s*€|€\s*(\d{1,4}(?:[.,]\d{1,2})?)/);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d).map((q) => [q.type, q.value]));
  return { m: m.id, d: `${parts.year}-${parts.month}-${parts.day}`, h: Number(parts.hour), p: pr ? Number((pr[1] || pr[2]).replace(",", ".")) : null, ...orderRoute(x) };
};
const ordOn = () => isOwner && LS.get("tq_ordstat") === "1";   // einmal zugestimmt → Zeile verschwindet
let ordBusy = false, ordCaught = false;   // ordCaught: neue Nachrichten seit dem letzten „Aktualisieren“ erfasst
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function putOrders(list) {
  const items = list.filter((m) => !m.out && m.message && ORDER_RE.test(m.message)).map(orderFacts);
  if (!items.length) return true;
  const r = await fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ type: "orders", tg_id: String(me.id), consent: true, items }) });
  return (await r.json()).ok === true;
}
// Schonend: je Schritt EINE Seite (100 Nachrichten), 15 s Pause, nie während „Aktualisieren“ oder im Hintergrund.
// tq_ord_top = neueste erfasste Nachricht, tq_ord_low = wie weit zurück schon gelesen, tq_ord_end = Verlauf komplett. Doppelte verwirft der Server.
async function sendOrders() {
  if (!ordOn() || ordBusy || !me) return;
  ordBusy = true;
  const num = (k) => parseInt(LS.get(k), 10) || 0, idle = () => ordOn() && !refreshing && !document.hidden;
  try {
    const entity = await client.getEntity(BOT);
    let head = 0, off = 0;                                          // neue Nachrichten seit dem letzten Mal
    for (let n = 0; n < 200 && idle(); n++) {
      const top = num("tq_ord_top"), fresh = !top || !ordCaught;
      if (!fresh && LS.get("tq_ord_end")) return;
      const from = fresh ? off : num("tq_ord_low");
      const page = [...await client.getMessages(entity, from ? { limit: 100, offsetId: from } : { limit: 100 })];
      const use = fresh && top ? page.filter((m) => m.id > top) : page;
      if (!await putOrders(use)) return;
      const low = page.length ? page[page.length - 1].id : 0;
      if (!fresh) { if (low) LS.set("tq_ord_low", String(low)); else LS.set("tq_ord_end", "1"); }
      else {
        if (!head && page.length) head = page[0].id;
        if (!top || use.length < page.length || !page.length) {     // Anschluss erreicht
          if (head) LS.set("tq_ord_top", String(Math.max(head, top)));
          if (!top && low) LS.set("tq_ord_low", String(low));
          ordCaught = true; if (!head) return;
          head = off = 0;
        } else off = low;
      }
      await nap(15000);
    }
  } catch (_) { /* nächstes Mal */ } finally { ordBusy = false; }
}
let uberWin = null;
async function countUberWin() {
  const cut = lastWed17(), entity = await client.getEntity(BOT), all = [], air = [];
  let pre = 0, stop = null, older = false;
  const far = isOwner ? new Date(cut.getFullYear(), cut.getMonth(), cut.getDate() - 22) : null;   // Inhaber: auch die drei Mi–Mi-Wochen davor
  for await (const m of msgsOf(entity, { limit: 8000 })) {
    const d = new Date(m.date * 1000);
    if (stop && d < stop) { older = true; break; }   // Woche des 200. Auftrags vollständig gezählt
    if (m.out || !m.message || !ORDER_RE.test(m.message)) continue;
    all.push(d);
    if (isOwner) { const { a } = orderRoute(m.message); if (a) air.push({ d, a }); }
    if (d < cut && ++pre === 200) { stop = weekStart(d); if (far && far < stop) stop = far; }
  }
  return { cut, all, times: all.filter((d) => d < cut), older, air };   // neueste zuerst
}
// durchgeführt im Fenster: volle Wochen exakt, angeschnittene Wochen anteilig nach angenommenen (dann „≈“)
// Reservierungen haben keine Uhrzeit: gleichmäßig verteilt – vor/nach Mi 17:00 getrennt, wenn _wr eingetragen ist, sonst über die Woche (dann „≈“)
function withRes(w) {
  const all = w.all.slice(), guess = new Set(), now = Date.now();
  const spread = (n, a, b) => { for (let i = 0; i < n; i++) all.push(new Date(a + (b - a) * (i + 0.5) / n)); };
  if (all.length) {
    const first = weekStart(all[all.length - 1]);
    for (let s = weekStart(); s >= first; s = new Date(s.getFullYear(), s.getMonth(), s.getDate() - 7, 4, 0, 0, 0)) {
      const n = resOf(s); if (!n) continue;
      const wed = wed17Of(s).getTime(), end = Math.min(now, new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7, 4, 0, 0, 0).getTime()), wr = intOr(LS.get(weekKey(s) + "_wr"));
      if (wr !== null && end > wed) { spread(wr, s.getTime(), wed); spread(n - wr, wed, end); }
      else { spread(n, s.getTime(), end); guess.add(s.getTime()); }
    }
    all.sort((a, b) => b - a);
  }
  return { cut: w.cut, older: w.older, all, times: all.filter((d) => d < w.cut), guess };
}
function uberWinCalc(raw) {
  const w = raw && withRes(raw);
  if (!w || w.times.length < 200) return null;
  const win = w.times.slice(0, 200), from = win[199];
  const dv = (since, suf = "") => { const v = LS.get(weekKey(since) + suf); return v === null || v === "" ? null : Number(v); };
  const weeks = new Map();
  for (const d of w.all) { const s = weekStart(d), k = s.getTime(); if (!weeks.has(k)) weeks.set(k, { since: s, all: [], inWin: 0 }); weeks.get(k).all.push(d); }
  win.forEach((d) => weeks.get(weekStart(d).getTime()).inWin++);
  let done = 0, approx = false;
  for (const wk of weeks.values()) {
    if (!wk.inWin) continue;
    const wed = wed17Of(wk.since), tot = dv(wk.since), wedD = dv(wk.since, "_w");
    const inWin = (d) => d >= from && d < w.cut;
    const accAll = wk.all.length, accWed = wk.all.filter((d) => d < wed).length;
    const winBefore = wk.all.filter((d) => inWin(d) && d < wed).length, winAfter = wk.all.filter((d) => inWin(d) && d >= wed).length;
    const isCutWeek = wk.since.getTime() === weekStart(w.cut).getTime();
    if (isCutWeek) {   // Woche mit dem Stichtag: nur bis Mi 17:00
      if (wedD !== null && winBefore === accWed) { done += wedD; if (w.guess.has(wk.since.getTime())) approx = true; continue; }
      if (wedD !== null && accWed) { done += wedD * winBefore / accWed; approx = true; continue; }
      if (tot === null || !accAll) return { need: true };
      done += tot * winBefore / accAll; approx = true; continue;   // (Octopy zählt die ganze Woche; anteilig)
    }
    if (tot === null) return { need: true };
    if (wk.inWin === accAll && (w.older || from > wk.since)) { done += tot; continue; }
    if (wedD !== null && accWed && accAll > accWed) {
      done += (tot - wedD) * winAfter / (accAll - accWed) + wedD * winBefore / accWed; approx = !(winAfter === accAll - accWed && winBefore === 0) || approx;
      if (winBefore || w.guess.has(wk.since.getTime())) approx = true; continue;
    }
    done += tot * wk.inWin / accAll; approx = true;
  }
  return { done: Math.round(done), from, cut: w.cut, approx };
}
let histWeeks = [];
let prevWeeks = null;             // 2 Vorwochen für die rollierende 14-Tage-Schätzung
const UBER_K = 1;                // keine Korrektur: nur echte Zahlen (nach Zählung aller Octopy-Nachrichten weicht es ~1 Punkt ab; Gelb bis 53 % deckt das ab)
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function renderHist() {
  const fd = new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit" }), nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  $("hist-body").innerHTML = histWeeks.map((w, i) => {
    const v = LS.get(weekKey(w.since)) || "";
    const rv = LS.get(weekKey(w.since) + "_r") || "", acc = w.total + resOf(w.since);
    const pct = !w.total || !w.complete ? t("no_octopy") : v !== "" ? nf.format(100 * Number(v) / acc) + " %" : "–";
    return `<div style="margin:14px 0"><div style="display:flex;gap:8px;align-items:center"><div style="flex:1"><b>${fd.format(w.since)}–${fd.format(new Date(w.until.getTime() - 864e5))}</b><br><span class="small">${t("accepted_label")}: ${w.total}</span></div><b>${pct}</b></div>`
      + `<div class="row" style="margin-top:6px"><label style="flex:1;margin:0">${t("hist_done")}<input data-hw="${i}" type="number" inputmode="numeric" min="0" value="${v}"></label><label style="flex:1;margin:0">${t("hist_res")}<input data-hr="${i}" type="number" inputmode="numeric" min="0" value="${rv}"></label></div></div>`;
  }).join("");
  let a = 0, d = 0, ok = true;
  let n = 0, miss = 0;
  histWeeks.forEach((w) => { if (!w.total || !w.complete) { miss++; return; } const v = LS.get(weekKey(w.since)); if (v === null || v === "") ok = false; else { a += w.total + resOf(w.since); d += Number(v); n++; } });
  $("hist-sum").innerHTML = (ok && a ? `<b>${t("hist_sum", { n })}: ${nf.format(100 * d / a)} %</b> (${t("of", { d, a })})` : t("hist_need")) + (miss ? `<br><span class="small">${t("hist_miss", { n: miss })}</span>` : "");
  $("hist-body").querySelectorAll("input[data-hw]").forEach((inp) => inp.onchange = () => {
    const w = histWeeks[+inp.dataset.hw]; LS.set(weekKey(w.since), inp.value.trim()); renderHist(); sendHist(w); calc();
  });
  $("hist-body").querySelectorAll("input[data-hr]").forEach((inp) => inp.onchange = () => {
    const w = histWeeks[+inp.dataset.hr]; LS.set(weekKey(w.since) + "_r", inp.value.trim()); renderHist(); sendHist(w); calc();
  });
}
// Reservierungen und Mittwochsstand: nie eingetragen = nicht mitschicken (sonst löscht ein zweites Gerät den Wert), gelöscht = ""
function addRes(body, since) {
  for (const [k, suf] of [["res", "_r"], ["wed", "_w"], ["wres", "_wr"]]) { const v = LS.get(weekKey(since) + suf); if (v !== null) body[k] = intOr(v) ?? ""; }
  return body;
}
function sendHist(w) {                       // nur der Inhaber schickt Vorwochen an den Server (Fahrer-Seiten bleiben unberührt)
  if (!isOwner || !me || !w.complete) return;   // unvollständige Woche (Octopy erst später verbunden) nicht an den Server
  const v = LS.get(weekKey(w.since)) || "";
  const body = { type: "report", tg_id: String(me.id), fleet: "OWNER", week: ymd(w.since), accepted: w.total, done: v === "" ? "" : Number(v), per: [...w.per.entries()].sort() };
  fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(addRes(body, w.since)) }).catch(() => {});
}
async function showHist() {
  err(""); $("btn-hist").disabled = true; $("status").textContent = t("loading");
  try { histWeeks = await countWeeks(4); $("hist").hidden = false; renderHist(); histWeeks.forEach(sendHist); $("hist").scrollIntoView({ behavior: "smooth" }); }
  catch (e) { err(t("err_generic") + " " + (e?.errorMessage || e?.message || e)); }
  finally { $("btn-hist").disabled = false; $("status").textContent = ""; }
}

const REFRESH_MAX = 40000;
async function refresh() {
  if (!isOwner) return refreshRun(() => true);
  if (refreshing) return;
  // Inhaber: der Knopf darf nie hängen bleiben – nach 40 s freigeben, Verbindung erneuern, Eingaben sind längst gespeichert
  let alive = true, timer;
  refreshing = true; feed = null;
  { const k = weekKey(weekStart()); if (new Date() >= wed17Of(weekStart()) && intOr(LS.get(k + "_w")) !== null) LS.set(k + "_wl", "1"); }   // Mittwochsstand eingetragen → Felder zu
  const late = new Promise((r) => { timer = setTimeout(() => r("late"), REFRESH_MAX); });
  try {
    if (await Promise.race([refreshRun(() => alive), late]) === "late") {
      alive = false; $("btn-refresh").disabled = false; $("status").textContent = "";
      if (lastReport) renderReport(lastReport);
      err(t("o_slow"));
      client.disconnect().then(() => client.connect()).catch(() => {});
    }
  } finally { clearTimeout(timer); refreshing = false; feed = null; }
}
async function refreshRun(live) {
  err("");
  $("btn-refresh").disabled = true;
  $("status").textContent = t("loading");
  try {
    const since = weekStart();
    const { total, perDay } = await countAccepted(since);
    if (!live()) return;
    const pk = "tq_prevacc_" + weekKey(since);
    if (!LS.get(pk)) { try { const [w] = await countWeeks(1); if (w.total) LS.set(pk, String(w.total)); } catch (_) {} }
    try {
      if (isOwner) { const w4 = await countWeeks(4); prevWeeks = w4.slice(0, 2); w4.forEach(sendHist); }   // Inhaber: 4 Vorwochen gleich an den Server (für die Kalibrierung)
      else prevWeeks = await countWeeks(2);
    } catch (_) { prevWeeks = null; }
    if (!live()) return;
    if (isOwner || KIRI) { try { uberWin = await countUberWin(); } catch (_) { uberWin = null; } }
    if (!live()) return;
    lastReport = { since, total, perDay, at: new Date() };
    renderReport(lastReport);
    ordCaught = false; setTimeout(sendOrders, 5000);
  } catch (e) {
    if (!live()) return;
    const msg = e?.errorMessage || e?.message || String(e);
    err(/USERNAME_NOT_OCCUPIED|USERNAME_INVALID|No user has/.test(msg) ? t("err_nobot") : t("err_generic") + " " + msg);
  } finally {
    if (live()) $("btn-refresh").disabled = false;
  }
}

const WEEK_FIELDS = [["in-res", "_r"], ["in-wed", "_w"], ["in-wres", "_wr"]];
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
  for (const [id, suf] of WEEK_FIELDS) {
    const el = $(id); if (el.dataset.wk === wk) continue;
    if (el.dataset.wk === undefined && el.value !== "") LS.set(wk + suf, el.value.trim());   // schon vor dem ersten Laden eingetippt
    else el.value = LS.get(wk + suf) || "";
    el.dataset.wk = wk;
  }
  $("wed-box").hidden = new Date() < wed17Of(r.since);   // Stand Mittwoch 17:00: für alle Fahrer
  calc();
}

let STATS = {};   // nur Inhaber: fertige Zahlen fürs Statistik-Blatt (für ChatGPT), keine Personendaten
function sendReport() {
  const fleet = LS.get("tq_fleet") || (isOwner ? "OWNER" : "");
  if (!fleet || !lastReport || !me) return;
  clearTimeout(reportTimer);
  reportTimer = setTimeout(() => {
    const d = parseInt($("in-done").value, 10), ws = lastReport.since;
    const body = { type: "report", tg_id: String(me.id), fleet, week: `${ws.getFullYear()}-${String(ws.getMonth() + 1).padStart(2, "0")}-${String(ws.getDate()).padStart(2, "0")}`,
      accepted: lastReport.total, done: isNaN(d) ? "" : d, per: lastReport.perDay,
      start: $("in-start").value.trim().replace(",", ".").replace("%", "") };
    addRes(body, ws);
    if (isOwner && fleet === "OWNER") body.stats = Object.assign({}, STATS, { updated: new Date().toISOString() });
    fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }).catch(() => {});
  }, 1500);
}

// ---------- Zählung Mittwoch 17:00 bis Mittwoch 17:00 (Regel des Inhabers, 28.12.; vorerst nur seine Seite) ----------
const shiftD = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), 0, 0, 0);
const RES_FROM = new Date(2026, 11, 28);                        // davor sind Reservierungen nur geschätzt → nicht mitgezählt
function wedWeeks() {
  if (!uberWin || !uberWin.all.length) return null;
  const c0 = uberWin.cut, ws = weekStart(), g = (w, suf) => intOr(LS.get(weekKey(w) + suf));
  const oct = (a, b) => uberWin.all.filter((d) => d >= a && d < b).length;
  const res = (w, part) => { if (w < RES_FROM) return 0; const r = resOf(w), wr = g(w, "_wr"); return part === "wed" ? wr || 0 : r - (wr || 0); };
  const W0 = weekStart(c0), same = W0.getTime() === ws.getTime(), dW = g(W0, "_w"), d0 = g(W0, ""), dn = g(ws, "");
  const now = { from: c0, missWed: dW === null, blank: dn === null };
  if (dW !== null && (same || d0 !== null)) {
    if (same) { now.acc = oct(c0, new Date(8e15)) + res(W0, "after"); now.done = dn === null ? null : Math.max(0, dn - dW); }
    else { now.acc = oct(c0, dn === null ? ws : new Date(8e15)) + res(W0, "after") + (dn === null ? 0 : resOf(ws)); now.done = d0 - dW + (dn || 0); }
    if (same && dn === null) now.missWed = true;
  }
  const past = [];
  for (let i = 1; i <= 3; i++) {
    const b = shiftD(c0, -7 * (i - 1)), a = shiftD(c0, -7 * i), Wb = weekStart(b), Wa = weekStart(a);
    if (uberWin.all[uberWin.all.length - 1] > a) break;           // Chat reicht nicht so weit zurück
    const x = [g(Wa, ""), g(Wa, "_w"), g(Wb, "_w")]; if (x.some((v) => v === null)) continue;
    const acc = oct(a, b) + res(Wa, "after") + res(Wb, "wed"), done = x[0] - x[1] + x[2];
    const u = parseFloat(LS.get(weekKey(shiftD(Wb, 7)) + "_s"));
    if (acc > 0) past.push({ a, b, acc, done, uber: u >= 0 && u <= 100 ? u : null });
  }
  return { now, past };
}

let VIEW = {};   // nur Inhaber: Zahlen für die kompakte Ansicht
const compact = () => isOwner || KIRI;   // neue Ansicht: Inhaber und Kirill (28.12.), sonst niemand
function calc() { VIEW = {}; calcCore(); if (compact() && lastReport) ownRender(); }
function calcCore() {
  sendReport();
  const box = $("result"), b2 = $("result2"), more = $("result-more");
  const done = parseInt($("in-done").value, 10);
  if (!lastReport) return;
  const sv = $("in-start").value.trim().replace(",", ".").replace("%", "");
  LS.set(weekKey(lastReport.since) + "_s", sv);
  more.innerHTML = ""; b2.hidden = true;
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const pc = (d, a) => nf.format(100 * d / a) + " %";

  // Block 1: GESAMT – Start = Ubers Zahl vom Montag, dazu laufend die Aufträge dieser Woche.
  // Gewicht des Starts = angenommene Aufträge der Vorwoche (laut Octopy); ohne Vorwoche: 150.
  const st = parseFloat(sv), hasSt = sv !== "" && !isNaN(st) && st >= 0 && st <= 100;
  b2.hidden = false;
  const doneN = parseInt($("in-done").value, 10), resN = resOf(lastReport.since), accN = lastReport.total + resN;
  $("acc-res").textContent = resN ? t("with_res", { r: resN, a: accN }) : "";
  let q0 = null;
  const r1 = (v) => Math.round(v * 10) / 10;
  STATS = { week: ymd(lastReport.since), accepted: accN, done: isNaN(doneN) ? null : doneN, uber_monday: hasSt ? st : null, reservations: resN };
  const pw = prevWeeks && prevWeeks[0], pSince = pw && pw.since;
  const pSt = pw ? parseFloat(LS.get(weekKey(pSince) + "_s")) : NaN, pDone = pw ? intOr(LS.get(weekKey(pSince))) : null;
  if (!hasSt && compact() && pw && pw.total > 0 && pw.complete && pSt >= 0 && pSt <= 100 && pDone !== null) {
    // Ubers neue Zahl kommt erst im Lauf des Tages (oder später): bis dahin läuft die alte Rechnung mit Vorwoche + dieser Woche weiter
    const blank = isNaN(doneN), a = pw.total + resOf(pSince) + (blank ? 0 : accN), d = pDone + (blank ? 0 : doneN), wp = 100 * d / a;
    q0 = (pSt + wp) / 2;
    const Tf = (2 * 51.5 - pSt) / 100;
    let line = "";
    if (Tf >= 1) line = t("total_noway");
    else if (Tf > 0) { const x0 = d / Tf - a; line = x0 >= 0 ? t("total_skip", { n: Math.floor(x0) }) : t("total_need", { n: Math.ceil((Tf * a - d) / (1 - Tf)) }); }
    STATS.total_pct = r1(q0); STATS.uber_carried = pSt;
    VIEW = { st: pSt, old: true, d, a, wp, q: q0, n: Tf >= 1 ? NaN : Tf <= 0 ? null : d / Tf - a >= 0 ? Math.floor(d / Tf - a) : -Math.ceil((Tf * a - d) / (1 - Tf)) };
    b2.className = "result " + (q0 < 51.5 ? "bad" : q0 < 53 || (blank && accN > 0) ? "warn" : "ok");
    b2.innerHTML = `<b>${t("total_line", { p: nf.format(q0) + " %" })}</b>` + (line ? `<br>${line}` : "") + `<br><span class="small">${t("carry_note", { s: nf.format(pSt), w: nf.format(wp) })}</span>`;
  } else if (!hasSt) {
    b2.className = "result warn";
    b2.innerHTML = `<b>${t("enter_uber_monday")}</b>`;
  } else if (compact() && isNaN(doneN) && accN > 0) {
    q0 = st; STATS.total_pct = r1(st); VIEW = { st, q: st, only: true, n: null };
    b2.className = "result " + (st < 51.5 ? "bad" : "warn");
    b2.innerHTML = `<b>${t("total_line", { p: nf.format(st) + " %" })}</b><br><span class="small">${t("uber_monday_note")}</span>`;
  } else if (isNaN(doneN) && accN > 0) {
    // ohne „durchgeführt“ wäre die Gesamtquote nur der Start → könnte falsch beruhigen
    b2.className = "result warn";
    b2.innerHTML = `<b>${t("enter_done")}</b>`;
  } else {
    // Regel des Inhabers: Gesamt = (Uber-Zahl am Montag + Prozent dieser Woche) : 2
    const d0 = isNaN(doneN) ? 0 : doneN;
    if (accN === 0) {
      q0 = st; STATS.total_pct = r1(st); VIEW = { st, q: st, only: true, n: null };
      b2.className = "result " + (st < 51.5 ? "bad" : st < 53 ? "warn" : "ok");
      b2.innerHTML = `<b>${t("total_line", { p: nf.format(st) + " %" })}</b><br><span class="small">${t("uber_monday_note")}</span>`;
    } else {
      const wp = 100 * d0 / accN;
      q0 = (st + wp) / 2;
      // Ziel intern 51,5 % (wie bei der Woche) → nötiger Wochenanteil Tf
      const Tf = (2 * 51.5 - st) / 100;
      let line;
      if (Tf >= 1) line = t("total_noway");
      else if (Tf <= 0) line = "";
      else {
        const x0 = d0 / Tf - accN;
        line = x0 >= 0 ? t("total_skip", { n: Math.floor(x0) }) : t("total_need", { n: Math.ceil((Tf * accN - d0) / (1 - Tf)) });
        if (x0 >= 0) STATS.total_can_skip = Math.floor(x0); else STATS.total_need = Math.ceil((Tf * accN - d0) / (1 - Tf));
      }
      STATS.total_pct = r1(q0); STATS.week_pct = r1(wp);
      VIEW = { st, d: d0, a: accN, wp, q: q0, n: Tf >= 1 ? NaN : Tf <= 0 ? null : STATS.total_need ? -STATS.total_need : STATS.total_can_skip };
      b2.className = "result " + (q0 < 51.5 ? "bad" : q0 < 53 ? "warn" : "ok");
      b2.innerHTML = `<b>${t("total_line", { p: nf.format(q0) + " %" })}</b>` + (line ? `<br>${line}` : "") + `<br><span class="small">${t("total_note", { s: nf.format(st), w: nf.format(wp) })}</span>`;
    }
  }

  // Block 2: nur diese Woche – echte Zahlen, keine Annahmen
  if (isNaN(done)) {
    box.className = "result"; box.textContent = t("enter_done");
    if (isOwner) box.innerHTML = `<b>${t("week_open", { a: accN })}</b>` + (pw && pw.total > 0 && pDone !== null ? `<br>${t("last_week", { d: pDone, a: pw.total + resOf(pSince), p: pc(pDone, pw.total + resOf(pSince)) })}` : "") + `<br><span class="small">${t("enter_done")}</span>`;
    return;
  }
  LS.set(weekKey(lastReport.since), String(done));
  const acc = accN;
  if (acc === 0) { box.className = "result"; box.textContent = t("no_orders"); return; }
  // Ziel „über 50 %“; intern 51,5 %, weil unser Zählstand ~1 Punkt über Ubers Zahl liegt (bleibt unsichtbar, nur etwas vorsichtiger)
  const S = 0.515, x = done / S - acc;
  const r = x >= 0 ? Math.floor(x) : -Math.ceil((S * acc - done) / (1 - S));
  STATS.week_pct = r1(100 * done / acc); if (r >= 0) STATS.week_can_skip = r; else STATS.week_need = -r;
  const uberLow = q0 !== null && q0 < 51.5;
  let wc = r < 0 ? "bad" : 100 * done / acc < 53 ? "warn" : "ok";
  if (uberLow && wc === "ok") wc = "warn";   // Uber noch unter 50 % → eine gute Woche ist nicht „alles in Ordnung“
  box.className = "result " + wc;
  box.innerHTML = `<b>${t("week_line", { d: done, a: acc, p: pc(done, acc) })}</b><br>` + (r >= 0 ? t("week_skip", { n: r }) : t("week_need", { n: -r }))
    + (uberLow ? `<br><span class="small">${t("uber_low_hint")}</span>` : "") + (done > acc ? `<br><span class="small">${t("done_gt_acc")}</span>` : "");

  // Nur zur Information (unter „Подробнее“): Schätzungen über Vorwochen – nicht bestätigt
  const dv = (w) => { const v = LS.get(weekKey(w.since)); return v === null || v === "" ? null : Number(v); };
  const wa = (w) => w.total + resOf(w.since);   // angenommen der Vorwoche mit Reservierungen
  const info = [];
  const w1 = prevWeeks && prevWeeks[0], w2 = prevWeeks && prevWeeks[1];
  if (w1 && w1.total > 0 && dv(w1) !== null) info.push(t("info_monday", { p: pc(done + dv(w1), acc + wa(w1)) }));
  if (w1 && w2 && w1.total > 0 && w2.total > 0 && dv(w1) !== null && dv(w2) !== null) info.push(t("info_3w", { p: pc(done + dv(w1) + dv(w2), acc + wa(w1) + wa(w2)) }));
  if (prevWeeks === null) info.push(t("prev_fail"));
  // Nur für den Inhaber: zweite Logik zum Vergleich (2 volle Wochen = Vorwoche + diese Woche)
  if (isOwner && w1 && w1.total > 0 && dv(w1) !== null && acc > 0) STATS.claude_2w_pct = r1(100 * (done + dv(w1)) / (acc + wa(w1)));
  if (isOwner && w1 && w1.total > 0 && dv(w1) !== null && !b2.hidden && acc > 0)
    b2.innerHTML += `<br><span class="small">${t("claude_2w", { p: pc(done + dv(w1), acc + wa(w1)), d: done + dv(w1), a: acc + wa(w1) })}</span>`;
  if (isOwner || KIRI) {
    const u = uberWinCalc(uberWin), fdt = new Intl.DateTimeFormat(lang, { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    let line = "";
    if (u && u.need) line = t("uwin_need");
    else if (u) { STATS.uber_win_pct = r1(u.done / 2); line = t("uwin", { c: fdt.format(u.cut), f: fdt.format(u.from), d: u.done, p: (u.approx ? "≈" : "") + pc(u.done, 200) }); }
    VIEW.win = line;
    if (line) { if (!b2.hidden) b2.innerHTML += `<br><span class="small">${line}</span>`; else info.unshift(line); }
  }
  more.innerHTML = info.length ? `<span class="small">${t("info_head")}</span><br>` + info.join("<br>") : `<span class="small">${t("info_none")}</span>`;
}

let me = null;
let fleetName = "", isOwner = false;
let reportTimer = null;
async function checkAccess() {
  if (!me) me = await client.getMe();
  const body = { type: "access", tg_id: String(me.id), name: [me.firstName, me.lastName].filter(Boolean).join(" "), username: me.username || "", fleet: LS.get("tq_fleet") || "", consent: LS.get("tq_consent") === "1", lang };
  if (!LAB) body.page = location.pathname;   // für den Knopf in der Mittwochs-Erinnerung
  const r = await fetch(ACCESS_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  const j = await r.json();
  fleetName = j.fleet || ""; isOwner = !!j.owner;
  return j.status;
}

// Inhaber und Kirill: kompakte Ansicht – alles auf einem Bildschirm, Erklärungen eingeklappt. Andere Fahrer sehen ihre Seite unverändert.
const OWN_CSS = `
.own .sub,.own #screen-main>:not(#own){display:none}
.own header{margin-bottom:10px}.own h1{font-size:19px;white-space:nowrap}
.own #langbox{position:relative;color:var(--muted);font-size:14px;padding:8px 2px 8px 14px}.own #langbox select{position:absolute;inset:0;width:100%;height:100%;opacity:0;font-size:16px}
.own #error{margin-bottom:10px}
#own button{font-family:inherit}
#own a.f[hidden]{display:none}
#own .two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#own .tile{margin:0;padding:10px 12px;text-align:start;background:var(--card);color:var(--text);border-radius:14px;border-top:4px solid #2c4060;font-weight:400;font-size:14px;line-height:1.3;display:flex;flex-direction:column;justify-content:flex-start}
#own .tile.ok{border-top-color:var(--ok)}#own .tile.warn{border-top-color:var(--warn)}#own .tile.bad{border-top-color:var(--bad)}
#own .tile b{font-size:35px;font-weight:800;line-height:1.2;white-space:nowrap}#own .tile small{font-size:13px;color:var(--muted)}#own .tile i{font-style:normal;font-size:12px;color:var(--accent);margin-top:auto;padding-top:4px}
#own .why{background:#0c1626;border-radius:12px;padding:10px 12px;margin-top:10px;font-size:14px;line-height:1.5}
#own .rows{background:var(--card);border-radius:14px;padding:2px 12px;margin-top:10px}
#own .r{display:flex;align-items:center;gap:8px;min-height:50px;border-bottom:1px solid #24364f;font-size:15px}#own .r:last-child{border:0}#own .r[hidden]{display:none}
#own .r label{flex:1;margin:0;font-size:15px;color:var(--text)}#own .r input{width:84px;flex:none;padding:6px;font-size:18px;text-align:center;border-radius:10px}#own .r b{font-size:20px}
#own #btn-res-plus{width:46px;flex:none;margin:0;padding:5px 0;font-size:22px;line-height:1.2;border-radius:10px}
#own #btn-refresh{margin-top:10px;padding:12px}
#own #status{margin:6px 0 0;text-align:center;font-size:12px}
#own .f{border-top:1px solid #24364f;font-size:14px;color:var(--muted)}#own .f:first-of-type{border-top:0}#own .f>summary,#own a.f{display:block;padding:10px 2px;cursor:pointer;list-style:none}#own .f>summary::-webkit-details-marker{display:none}#own .f>summary::before{content:"▸ "}#own .f[open]>summary::before{content:"▾ "}
#own label.f{display:flex;gap:10px;align-items:center;margin:0;padding:9px 2px;line-height:1.35}#own label.f input{width:20px;height:20px;flex:none;margin:0}
#own-air table{width:100%;border-collapse:collapse;margin-top:4px}#own-air td{padding:5px 0;border-top:1px solid #24364f;color:var(--text)}
#own-weds table{width:100%;border-collapse:collapse;margin-top:4px}#own-weds td{padding:5px 0;border-top:1px solid #24364f;color:var(--text)}#own-weds tr:first-child td{border:0;color:var(--muted)}
#own a.f{color:var(--muted);text-decoration:none}#own .in{padding:0 2px 12px;line-height:1.5}#own .in ul{margin-bottom:10px}`;
let ownOpen = "";
function ownLayout() {
  if (!compact() || $("own")) return;
  const css = document.createElement("style"); css.textContent = OWN_CSS; document.head.append(css);
  document.body.classList.add("own");
  const o = document.createElement("div"); o.id = "own";
  o.innerHTML = `<div class="two"><button type="button" class="tile" id="own-t" aria-expanded="false"></button><button type="button" class="tile" id="own-w" aria-expanded="false"></button></div>
<div class="why" id="own-why" hidden></div>
<div class="rows"><div class="r"><label data-t="o_acc"></label><b id="own-acc">–</b></div>
<div class="r" id="r-res"><label for="in-res" data-t="o_res"></label></div><div class="r" id="r-done"><label for="in-done" data-t="o_done"></label></div>
<div class="r" id="r-wed"><label for="in-wed" data-t="o_wed"></label></div><div class="r" id="r-wres"><label for="in-wres" data-t="o_wres"></label></div>
<div class="r" id="r-wlock" hidden><label data-t="o_wlock"></label><b id="own-wl"></b></div>
<div class="r" id="r-start"><label for="in-start" data-t="o_uber"></label></div></div>
<div id="own-btn"></div>
<a class="f" id="wed-bell" href="https://t.me/TaxiCheckEU_bot?start=quota" target="_blank" rel="noopener" data-t="bell"></a>
<details class="f"><summary data-t="o_help"></summary><div class="in" id="own-help"></div></details>
<details class="f"><summary data-t="o_past"></summary><div class="in" id="own-past"></div></details>
<details class="f"><summary data-t="o_more"></summary><div class="in" id="own-more"></div></details>`;
  const ver = $("screen-main").lastElementChild;                       // Versionszeile
  $("screen-main").append(o);
  for (const [r, id] of [["r-res", "in-res"], ["r-done", "in-done"], ["r-wed", "in-wed"], ["r-wres", "in-wres"], ["r-start", "in-start"]]) { const e = $(id); delete e.dataset.ph; e.placeholder = "–"; $(r).append(e); }
  const plus = document.createElement("button"), inp = $("in-res");
  plus.id = "btn-res-plus"; plus.type = "button"; plus.textContent = "+"; plus.setAttribute("aria-label", "+1");
  plus.onclick = () => { inp.value = String((intOr(inp.value) || 0) + 1); inp.oninput(); };
  $("r-res").append(plus);
  $("own-btn").append($("btn-refresh"), $("status"));
  const win = document.createElement("p"); win.id = "own-win"; win.className = "small"; win.style.margin = "10px 0 0";
  const weds = document.createElement("div"); weds.id = "own-weds"; weds.style.marginBottom = "10px";
  const airD = document.createElement("div"); airD.id = "own-air"; airD.style.marginTop = "12px";
  if (isOwner) $("own-past").append(weds);
  $("own-past").append($("days"), $("btn-hist"), $("hist"), win);
  if (isOwner) {
    const fx = document.createElement("button"); fx.id = "btn-wfix"; fx.type = "button"; fx.className = "secondary"; fx.hidden = true; fx.dataset.t = "o_wfix";
    fx.onclick = () => { if (!confirm(t("o_wask"))) return; LS.set(weekKey(lastReport.since) + "_wl", ""); ownRender(); $("in-wed").scrollIntoView({ block: "center" }); };
    $("own-past").append(fx, airD);
  }
  if (isOwner) ownStat();
  o.append($("addfleet"));
  $("own-more").append($("me"));
  if (isOwner) {                                                    // „Условия“: was gesammelt wird (Seite des Inhabers: ohne Abschalter, sein Wunsch 30.12.; vor Freigabe für andere Fahrer Widerruf klären)
    const d = document.createElement("details"); d.id = "own-terms"; d.style.margin = "8px 0";
    d.innerHTML = `<summary data-t="o_terms"></summary><p class="small" data-t="o_termstext"></p>`;
    $("own-more").append(d);
  }
  $("own-more").append(ver, $("btn-logout"));
  const box = document.createElement("div"), cap = document.createElement("span"); box.id = "langbox"; cap.id = "langcap";
  $("lang").before(box); box.append(cap, $("lang"));
  for (const k of ["t", "w"]) $("own-" + k).onclick = () => { ownOpen = ownOpen === k ? "" : k; ownRender(); };
  applyLang();
}
function ownStat() {                                                 // Zeile nur, solange nicht zugestimmt; einmal tippen → weg
  if (ordOn() || $("own-stat")) return;
  const lb = document.createElement("label"), cb = document.createElement("input"), tx = document.createElement("span");
  lb.className = "f"; lb.id = "own-stat"; cb.type = "checkbox"; tx.dataset.t = "o_stat"; tx.textContent = t("o_stat");
  cb.onchange = () => { LS.set("tq_ordstat", "1"); lb.remove(); sendOrders(); };
  lb.append(cb, tx); $("wed-bell").after(lb);
}
function ownRender() {
  if (!$("own") || !lastReport) return;
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }), p1 = (v) => nf.format(v) + " %", V = VIEW, S = STATS;
  const st = (id) => ($(id).className.match(/ok|warn|bad/) || [""])[0], T0 = $("own-t"), W0 = $("own-w");
  const lim = (n) => n === null || n === undefined ? "" : isNaN(n) ? t("o_noway") : n >= 0 ? t("o_skip", { n }) : t("o_need", { n: -n });
  const tile = (el, k, cls, cap, num, sub) => {
    el.className = "tile " + cls; el.setAttribute("aria-expanded", String(ownOpen === k));
    el.innerHTML = `<small>${cap}</small><b>${num}</b><span>${sub}</span><i>${ownOpen === k ? t("o_close") : t("o_tap")}</i>`;
  };
  const acc = S.accepted, done = S.done, noDone = done === null, oct = lastReport.total, res = S.reservations;
  const ww = isOwner ? wedWeeks() : null, dm = (d) => new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit" }).format(d);
  // Mi 17:00 bis Montag: die gerade beendete Periode bleibt sichtbar (diese Zahl vergleicht man montags mit Uber), sonst wäre die Kachel leer
  const fin = ww && weekStart(ww.now.from).getTime() === weekStart().getTime() ? ww.past.find((x) => x.b.getTime() === ww.now.from.getTime()) : null;
  if (fin) { const q = 100 * fin.done / fin.acc; tile(T0, "t", q < 51.5 ? "bad" : q < 53 ? "warn" : "ok", t("o_wper", { a: dm(fin.a), b: dm(fin.b) }), p1(q), t("o_of", { d: fin.done, a: fin.acc })); }
  if (ww) {
    const n = ww.now, has = !n.missWed && n.acc > 0 && n.done !== null, q = has ? 100 * n.done / n.acc : null;
    const k = has ? Math.floor(n.done / 0.515 - n.acc) : null, need = has && k < 0 ? Math.ceil((0.515 * n.acc - n.done) / 0.485) : 0;
    if (!fin) tile(T0, "t", q === null ? "" : q < 51.5 ? "bad" : q < 53 || n.blank ? "warn" : "ok", t("o_wtotal", { d: dm(n.from) }), q === null ? "–" : p1(q), n.missWed ? t("o_wmiss") : !has ? t("o_wnew") : lim(k >= 0 ? k : -need));
    $("own-weds").innerHTML = ww.past.length ? `<b>${t("o_wpast")}</b><table><tr><td></td><td>${t("o_ours")}</td><td>Uber</td></tr>` + ww.past.map((x) => `<tr><td>${dm(x.a)}–${dm(x.b)}</td><td>${p1(100 * x.done / x.acc)} <small>(${x.done}/${x.acc})</small></td><td>${x.uber === null ? "–" : p1(x.uber)}</td></tr>`).join("") + "</table>" : "";
  } else tile(T0, "t", V.q === undefined ? "" : st("result2"), t("o_total"), V.q === undefined ? "–" : p1(V.q), V.q === undefined ? t("o_nouber") : lim(V.n));
  const wn = S.week_can_skip !== undefined ? S.week_can_skip : S.week_need !== undefined ? -S.week_need : null, wp = !noDone && acc > 0 ? 100 * done / acc : null;
  tile(W0, "w", wp === null ? "" : st("result"), t("o_week", { d: new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit" }).format(lastReport.since) }), wp === null ? "–" : p1(wp),
    noDone ? t("o_nodone", { a: acc }) : t("o_of", { d: done, a: acc }));
  const why = $("own-why"); why.hidden = !ownOpen;
  if (ownOpen === "t" && fin) {
    const n = ww.now;
    why.innerHTML = `${t("o_wspan", { a: dm(fin.a), b: dm(fin.b) })}<br>${t("o_wacc")}: <b>${fin.acc}</b><br>${t("o_wdone")}: <b>${fin.done}</b><br>${fin.done} : ${fin.acc} = <b>${p1(100 * fin.done / fin.acc)}</b><br>${t("o_wmon")}`
      + (n.acc > 0 && n.done !== null ? `<br><br>${t("o_wfrom", { d: dm(n.from) })}: ${t("o_of", { d: n.done, a: n.acc })}` : "");
  } else if (ownOpen === "t" && ww) {
    const n = ww.now;
    why.innerHTML = `${t("o_wfrom", { d: dm(n.from) })}<br>` + (n.missWed ? t("o_wmiss") : `${t("o_wacc")}: <b>${n.acc}</b><br>${t("o_wdone")}: <b>${n.done ?? "–"}</b>` + (n.acc > 0 && n.done !== null ? `<br>${n.done} : ${n.acc} = <b>${p1(100 * n.done / n.acc)}</b>` : "") + (n.blank ? `<br>${t("o_wblank")}` : "")) + (S.uber_monday !== null ? `<br>${t("o_wuber")}: <b>${p1(S.uber_monday)}</b>` : "");
  } else if (ownOpen === "t") why.innerHTML = V.q === undefined ? t("o_nouber") : V.only ? `${t("o_unew")}: <b>${p1(V.st)}</b>`
    : `${t(V.old ? "o_uold" : "o_unew")}: <b>${p1(V.st)}</b><br>${t(V.old ? "o_both" : "o_this")}: ${t("o_of", { d: V.d, a: V.a })} = <b>${p1(V.wp)}</b><br>${t("o_avg")}: <b>${p1(V.q)}</b>`;
  if (ownOpen === "w") why.innerHTML = `${t("o_acc")}: ${oct} + ${t("o_res").toLowerCase()}: ${res} = <b>${acc}</b><br>${t("o_done")}: <b>${noDone ? "–" : done}</b>` + (wn !== null ? `<br>${lim(wn)}` : "") + (!noDone && done > acc ? `<br>${t("o_gt")}` : "");
  $("own-acc").textContent = oct;
  const early = new Date() < wed17Of(lastReport.since), wk = weekKey(lastReport.since), lock = isOwner && !early && LS.get(wk + "_wl") === "1" && intOr(LS.get(wk + "_w")) !== null;
  $("r-wed").hidden = $("r-wres").hidden = early || lock;
  $("r-wlock").hidden = !lock; if ($("btn-wfix")) $("btn-wfix").hidden = !lock;
  if (lock) $("own-wl").textContent = t("o_wlockv", { d: intOr(LS.get(wk + "_w")), r: intOr(LS.get(wk + "_wr")) || 0 });
  $("own-help").innerHTML = t("o_helptext") + "<br><br>" + t("intro3");
  if (isOwner && uberWin && uberWin.all.length) {
    const B = [[4, 8], [9, 12], [13, 16], [17, 20], [21, 3]], inB = (d, [a, b]) => { const h = d.getHours(); return a <= b ? h >= a && h <= b : h >= a || h <= b; };
    const n = (b, a) => uberWin.air.filter((x) => x.a === a && (!b || inB(x.d, b))).length, all = uberWin.all;
    const row = (c, b, tot) => `<tr><td>${c}</td><td>${n(b, "to")}</td><td>${n(b, "from")}</td><td>${tot}</td></tr>`;
    $("own-air").innerHTML = `<b>${t("o_air")}</b><br>${t("o_air_since", { d: dm(all[all.length - 1]) })}<table>` +
      `<tr><td></td><td>${t("o_air_to")}</td><td>${t("o_air_from")}</td><td>${t("o_air_all")}</td></tr>` +
      B.map((b) => row(`${b[0]}–${b[1]} ${t("o_hr")}`, b, all.filter((d) => inB(d, b)).length)).join("") + row(`<b>${t("o_air_sum")}</b>`, null, all.length) + "</table>";
  }
  $("own-win").textContent = V.win ? t("o_check") + ": " + V.win : "";
}

// Einmalige Korrektur vertippter Felder auf Wunsch des Inhabers (28.12.); greift nur, solange genau der falsche Wert drinsteht
function ownFix() {
  if (!isOwner) return;
  const k = weekKey(new Date(2026, 11, 28)), k7 = weekKey(new Date(2026, 11, 7));
  if (!LS.get("tq_fix2812")) {
    if (["", null, undefined, "51"].includes(LS.get(k + "_s"))) LS.set(k + "_s", "63");
    if (LS.get(k) === "83") LS.set(k, "5");
    if (LS.get(k7) === "35") LS.set(k7, "96");
    LS.set("tq_fix2812", "1");
  }
  if (!LS.get("tq_fix2812b")) {
    const kv = weekKey(new Date(2026, 11, 21));
    if (LS.get(kv) === "83") LS.set(kv, "85");
    LS.set("tq_fix2812b", "1");
  }
  if (!LS.get("tq_fix3012")) {                                  // 30.12. abends versehentlich 29 → 28 geändert; um 17:18 waren 29 gespeichert
    if (LS.get(k + "_w") === "28") LS.set(k + "_w", "29");
    LS.set("tq_fix3012", "1");
  }
  if (!LS.get("tq_fix2812c")) {                                 // „bis Mi 17:00“ der Vorwochen, laut Uber-Verlauf
    for (const [m, d, v] of [[10, 30, 32], [11, 7, 31], [11, 14, 26], [11, 21, 31]]) { const kw = weekKey(new Date(2026, m, d)) + "_w"; if (intOr(LS.get(kw)) === null) LS.set(kw, String(v)); }
    LS.set(weekKey(new Date(2026, 11, 14)) + "_s", "50");
    LS.set("tq_fix2812c", "1");
  }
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
  ownFix();
  ownLayout();
  $("addfleet").hidden = !!LS.get("tq_fleet") || isOwner || SOLO;
  if (SOLO && $("wed-bell")) $("wed-bell").hidden = true;          // der Bot erinnert ihn (noch) nicht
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
  for (const [id, suf] of WEEK_FIELDS) $(id).oninput = () => {
    if (lastReport) {
      const k = weekKey(lastReport.since); LS.set(k + suf, $(id).value.trim());
      if (id === "in-res" && LS.get(k + "_wr") && new Date() < wed17Of(lastReport.since)) { LS.set(k + "_wr", ""); $("in-wres").value = ""; }   // Rest vom „+“-Zähler (27.12.) darf die Zahl nicht festhalten
    }
    calc();
  };
  // fleet code can be prefilled from the link: ?f=CODE or #f=CODE
  try {
    const pf = (new URLSearchParams(location.search).get("f") || (location.hash.match(/[#&]f=([^&]+)/) || [])[1] || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (pf && !SOLO) { $("in-fleet").value = pf; LS.set("tq_fleet", pf); }
  } catch {}
  if (SOLO) {
    LS.del("tq_fleet"); $("in-fleet").value = ""; $("in-consent").checked = false;
    $("in-fleet").hidden = true; document.querySelector("label[for=in-fleet]").style.display = "none"; const i2 = document.querySelector("[data-t=intro2]"); i2.dataset.t = "intro2s"; i2.textContent = t("intro2s"); $("in-consent").closest("label").style.display = "none";
  }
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
