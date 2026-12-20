// TaxiCheck · Отзывы с сайта и из Telegram-бота @TaxiCheckEU_bot
// Одна Google-таблица, один скрипт, без сервера.
//
// Установка (один раз):
// 1. script.google.com → Новый проект «TaxiCheck Отзывы» → вставить этот файл целиком.
// 2. Настройки проекта (шестерёнка) → Свойства скрипта → добавить TELEGRAM_TOKEN = код от @BotFather.
// 3. Начать развёртывание → Новое развёртывание → Веб-приложение. Запуск от имени: «Я», доступ: «Все».
//    Скопировать адрес веб-приложения → в src/lib/data.js → FEEDBACK_URL.
// 4. В редакторе выбрать функцию setWebhook → «Выполнить» (один раз).
// 5. В Telegram написать боту /owner — бот запомнит владельца (только первый раз).
//
// Доступ к /q/ (TaxiCheck Quota): новый пользователь → запрос владельцу с кнопками «Пустить» / «Заблокировать».
// Модерация: каждый новый отзыв приходит владельцу в Telegram с кнопками «Опубликовать» / «Удалить».
// На сайте видны только опубликованные. В таблице можно вручную поменять статус: ok / pending / deleted.

const SHEET = "Отзывы";
const SPREADSHEET_ID = "1HqyrW-k6mujxcsaTOKBS2kV078juC3CxHRuefqNaNXs"; // таблица «TaxiCheck — Отзывы» в Google Drive
const HEAD = ["ID", "Время", "Источник", "Раздел", "Где", "Сервис", "Когда", "Цена €", "Текст", "Язык", "Статус"];
const P = PropertiesService.getScriptProperties();
const WEBAPP_URL = "https://script.google.com/macros/s/AKfycbyNZMyH5wZ6bfYBWSS2fMqQX2I8mugu4t9ZHB3BMFZBDE8nLOzMoZKzqrl_OvayQ9bH1w/exec"; // адрес веб-приложения (развёртывание «Отзывы v1»)

function sheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let s = ss.getSheetByName(SHEET);
  if (!s) { s = ss.insertSheet(SHEET); s.appendRow(HEAD); s.setFrozenRows(1); }
  return s;
}
const clean_ = (v, n) => { const t = String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n || 120); return /^[=+\-@]/.test(t) ? "'" + t : t; };
const out_ = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);

function add_(r) {
  const id = Utilities.getUuid().slice(0, 8);
  sheet_().appendRow([id, new Date(), r.src, clean_(r.scope, 40), clean_(r.where, 80), clean_(r.app, 60), clean_(r.when, 40),
    r.price ? Number(String(r.price).replace(",", ".")) || "" : "", clean_(r.text, 1500), clean_(r.lang, 5), "pending"]);
  notifyOwner_(id, r);
  return id;
}

function setStatus_(id, st) {
  const s = sheet_(), ids = s.getRange(2, 1, Math.max(s.getLastRow() - 1, 1), 1).getValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === id) { s.getRange(i + 2, 11).setValue(st); return true; }
  return false;
}

// ---- Доступ к приложению квоты (/q/)
const ACC = "Доступ";
function accSheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let s = ss.getSheetByName(ACC);
  if (!s) { s = ss.insertSheet(ACC); s.appendRow(["TG ID", "Имя", "Username", "Первый запрос", "Последний вход", "Статус"]); s.setFrozenRows(1); }
  return s;
}
function accFind_(id) {
  const s = accSheet_(), n = s.getLastRow();
  if (n < 2) return null;
  const ids = s.getRange(2, 1, n - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return { row: i + 2, status: s.getRange(i + 2, 6).getValue() };
  return null;
}
function accRequest_(b) {
  const id = String(b.tg_id || "").replace(/\D/g, "").slice(0, 20);
  if (!id) return { status: "error" };
  if (killed_()) return { status: "killed" };
  if (b.fleet) return fleetJoin_(b, id);
  if (id === String(P.getProperty("OWNER_CHAT_ID"))) return { status: "ok", owner: true };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = accSheet_(), f = accFind_(id);
    if (f) {
      s.getRange(f.row, 5).setValue(new Date());
      if (f.status === "blocked") alert_("b" + id, "Заблокированный пытался войти в приложение квоты\nИмя: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—") + "\nTelegram ID: " + id);
      return { status: f.status };
    }
    s.appendRow([id, clean_(b.name, 80), clean_(b.username, 40), new Date(), new Date(), "pending"]);
  } finally { lock.releaseLock(); }
  const owner = P.getProperty("OWNER_CHAT_ID");
  if (owner) send_(owner, "Запрос доступа к приложению квоты\nИмя: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—") + "\nTelegram ID: " + id,
    { reply_markup: { inline_keyboard: [[{ text: "✅ Пустить", callback_data: "aok:" + id }, { text: "⛔ Заблокировать", callback_data: "ano:" + id }]] } });
  return { status: "pending" };
}
function accSet_(id, st) {
  const f = accFind_(id);
  if (!f) return false;
  accSheet_().getRange(f.row, 6).setValue(st);
  return true;
}

// ---- Защита: общий рубильник и тревоги владельцу
const killed_ = () => P.getProperty("KILL") === "1";
function alert_(key, text) {
  const owner = P.getProperty("OWNER_CHAT_ID"), cache = CacheService.getScriptCache();
  if (!owner || cache.get("al" + key)) return;
  cache.put("al" + key, "1", 600);                               // не чаще раза в 10 минут на одно и то же
  send_(owner, "⚠️ " + text);
}

// ---- Фирмы (версия для автопарков): хозяин видит квоты своих водителей
function sh_(name, head) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.appendRow(head); s.setFrozenRows(1); }
  return s;
}
const fleetsSh_ = () => sh_("Фирмы", ["Код", "Название", "Ключ владельца", "Владелец TG", "Создано"]);
const driversSh_ = () => sh_("Водители", ["TG ID", "Фирма", "Имя", "Username", "Статус", "Согласие", "Создано"]);
const quotasSh_ = () => sh_("Квоты", ["TG ID", "Фирма", "Неделя", "Принято", "Выполнено", "По дням", "Обновлено", "Максимум по дням", "Квота Uber %", "Выполнено (шеф)"]);
const fleetOff_ = (code) => P.getProperty("FOFF_" + String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "")) === "1";
function rows_(s) { const n = s.getLastRow(); return n < 2 ? [] : s.getRange(2, 1, n - 1, s.getLastColumn()).getValues(); }
function fleet_(code) {
  code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const r = rows_(fleetsSh_());
  for (let i = 0; i < r.length; i++) if (r[i][0] === code) return { row: i + 2, code: code, name: r[i][1], key: r[i][2], owner: String(r[i][3] || "") };
  return null;
}
function fleetAuth_(b) {
  const f = fleet_(b.code);
  if (killed_()) return null;
  if (f && String(b.key) === String(f.key)) return fleetOff_(f.code) ? null : f;
  alert_("k" + String(b.code || "").slice(0, 10), "Попытка открыть панель фирмы с неверной ссылкой (код " + clean_(b.code, 10) + ")");
  return null;
}
function driver_(id, code) {
  const r = rows_(driversSh_());
  for (let i = 0; i < r.length; i++) if (String(r[i][0]) === String(id) && r[i][1] === code) return { row: i + 2, status: r[i][4] };
  return null;
}
function rnd_(n, abc) { let o = ""; for (let i = 0; i < n; i++) o += abc[Math.floor(Math.random() * abc.length)]; return o; }
function fleetCreate_(name) {
  const code = rnd_(6, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"), key = rnd_(20, "abcdefghijkmnpqrstuvwxyz23456789");
  fleetsSh_().appendRow([code, clean_(name, 80), key, "", new Date()]);
  return { code: code, key: key };
}
function fleetJoin_(b, id) {
  const f = fleet_(b.fleet);
  if (!f) return { status: "nofleet" };
  if (fleetOff_(f.code)) return { status: "killed" };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const d = driver_(id, f.code);
    if (d) {
      if (d.status === "blocked") alert_("fb" + id, "Заблокированный водитель фирмы «" + f.name + "» пытался войти\nИмя: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—") + "\nTelegram ID: " + id);
      return { status: d.status, fleet: f.name };
    }
    driversSh_().appendRow([id, f.code, clean_(b.name, 80), clean_(b.username, 40), "pending", b.consent ? new Date() : "", new Date()]);
  } finally { lock.releaseLock(); }
  if (f.owner) send_(f.owner, "Новый водитель просит доступ к «" + f.name + "»\nИмя: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—"),
    { reply_markup: { inline_keyboard: [[{ text: "✅ Пустить", callback_data: "fok:" + f.code + ":" + id }, { text: "⛔ Заблокировать", callback_data: "fno:" + f.code + ":" + id }]] } });
  return { status: "pending", fleet: f.name };
}
function fleetSetDriver_(code, id, st) {
  const d = driver_(id, code);
  if (!d) return false;
  driversSh_().getRange(d.row, 5).setValue(st);
  return true;
}
// неделю Google-таблица сама превращает в дату — приводим к виду 2026-12-07
function wk_(v) { return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd") : String(v || "").replace(/^'/, ""); }
function perMap_(j) { const m = {}; try { (typeof j === "string" ? JSON.parse(j || "[]") : (j || [])).forEach((x) => { m[String(x[0])] = Number(x[1]) || 0; }); } catch (e) {} return m; }
function perArr_(m) { return Object.keys(m).sort().map((k) => [k, m[k]]); }
const sum_ = (m) => Object.keys(m).reduce((a, k) => a + m[k], 0);
function weekMax_(rows, id, code, week) {    // максимум по дням по всем строкам водителя за неделю (старые строки до обновления тоже учитываются)
  const m = {};
  rows.forEach((r) => { if (String(r[0]) === String(id) && r[1] === code && wk_(r[2]) === week) [r[5], r[7]].forEach((j) => { const p = perMap_(j); Object.keys(p).forEach((k) => { if (!(k in m) || p[k] > m[k]) m[k] = p[k]; }); }); });
  return m;
}
function quotaRow_(s, id, code, week) {        // последняя строка этого водителя за неделю (старые дубли не трогаем)
  const r = rows_(s);
  for (let i = r.length - 1; i >= 0; i--) if (String(r[i][0]) === id && r[i][1] === code && wk_(r[i][2]) === week) return { row: i + 2, v: r[i] };
  return null;
}
function report_(b) {
  const id = String(b.tg_id || "").replace(/\D/g, "");
  const isOwn = b.fleet === "OWNER" && id && id === String(P.getProperty("OWNER_CHAT_ID"));   // личные цифры владельца
  const f = isOwn ? { code: "OWNER" } : fleet_(b.fleet);
  if (!id || !f) return { ok: false };
  if (killed_()) return { ok: false, status: "killed" };
  if (!isOwn && fleetOff_(f.code)) return { ok: false, status: "killed" };
  const d = isOwn ? { status: "ok" } : driver_(id, f.code);
  if (!d || d.status !== "ok") { alert_("r" + id, "Данные квоты пришли от водителя без доступа (фирма " + f.code + ", Telegram ID " + id + ")"); return { ok: false, status: d ? d.status : "none" }; }
  const week = clean_(b.week, 20).replace(/^'/, ""), acc = Math.max(0, Math.min(5000, Number(b.accepted) || 0));
  let done = b.done === "" || b.done == null ? "" : Math.max(0, Math.min(5000, Number(b.done) || 0));
  const per = perMap_(b.per || []);
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = quotasSh_(), q = quotaRow_(s, id, f.code, week);
    // максимум по каждому дню: если водитель потом сотрёт сообщения Octopy, посчитанное не пропадёт
    const max = weekMax_(rows_(s), id, f.code, week);
    Object.keys(per).forEach((k) => { if (!(k in max) || per[k] > max[k]) max[k] = per[k]; });
    const maxJ = clean_(JSON.stringify(perArr_(max)).slice(0, 400), 400), perJ = clean_(JSON.stringify(perArr_(per)).slice(0, 400), 400);
    if (q) {
      if (done === "") done = q.v[4];            // пустое поле не затирает уже вписанное
      s.getRange(q.row, 4, 1, 5).setValues([[acc, done, perJ, new Date(), maxJ]]);
    } else {
      s.appendRow([id, f.code, "'" + week, acc, done, perJ, new Date(), maxJ, "", ""]);
    }
  } finally { lock.releaseLock(); }
  if (isOwn && b.stats && typeof b.stats === "object") { try { stats_(week, b.stats); } catch (x) { console.error(x); } }
  return { ok: true };
}
function fleetUber_(b) {                        // официальная квота Uber, которую шеф вписывает сам
  const f = fleetAuth_(b);
  if (!f) return { ok: false };
  const id = String(b.tg_id || "").replace(/\D/g, ""), week = String(b.week || "").replace(/[^\d-]/g, "").slice(0, 10);
  const v = b.uber === "" || b.uber == null ? "" : Math.max(0, Math.min(100, Number(String(b.uber).replace(",", ".")) || 0));
  if (!id || !week || !driver_(id, f.code)) return { ok: false };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = quotasSh_(), q = quotaRow_(s, id, f.code, week);
    if (q) s.getRange(q.row, 9).setValue(v);
    else s.appendRow([id, f.code, "'" + week, "", "", "", new Date(), "", v, ""]);
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function fleetDone_(b) {                        // выполненные поездки, которые шеф вписывает сам (из Uber Fleet) — главнее цифры водителя
  const f = fleetAuth_(b);
  if (!f) return { ok: false };
  const id = String(b.tg_id || "").replace(/\D/g, ""), week = String(b.week || "").replace(/[^\d-]/g, "").slice(0, 10);
  const v = b.done === "" || b.done == null ? "" : Math.max(0, Math.min(5000, Math.round(Number(b.done) || 0)));
  if (!id || !week || !driver_(id, f.code)) return { ok: false };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = quotasSh_(), q = quotaRow_(s, id, f.code, week);
    if (q) s.getRange(q.row, 10).setValue(v);
    else s.appendRow([id, f.code, "'" + week, "", "", "", new Date(), "", "", v]);
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function fleetStart_(b) {                       // квота Uber на начало недели, которую шеф вписывает сам (столбец K)
  const f = fleetAuth_(b);
  if (!f) return { ok: false };
  const id = String(b.tg_id || "").replace(/\D/g, ""), week = String(b.week || "").replace(/[^\d-]/g, "").slice(0, 10);
  const v = b.start === "" || b.start == null ? "" : Math.max(0, Math.min(100, Number(String(b.start).replace(",", ".")) || 0));
  if (!id || !week || !driver_(id, f.code)) return { ok: false };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = quotasSh_(), q = quotaRow_(s, id, f.code, week);
    if (q) s.getRange(q.row, 11).setValue(v);
    else s.appendRow([id, f.code, "'" + week, "", "", "", new Date(), "", "", "", v]);
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function fleetRows_(code) {
  const ds = rows_(driversSh_()).filter((r) => r[1] === code), qs = rows_(quotasSh_()).filter((r) => r[1] === code);
  return ds.map((r) => {
    const mine = qs.filter((q) => String(q[0]) === String(r[0])).sort((a, c) => (a[6] < c[6] ? 1 : -1))[0];
    const max = mine ? weekMax_(qs, r[0], code, wk_(mine[2])) : {};
    let prevAcc = 0;                            // принятые за прошлую неделю — вес стартовой квоты
    if (mine) { const d = new Date(wk_(mine[2]) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 7); const pw = d.toISOString().slice(0, 10);
      prevAcc = sum_(weekMax_(qs, r[0], code, pw)); qs.forEach((q) => { if (String(q[0]) === String(r[0]) && wk_(q[2]) === pw) prevAcc = Math.max(prevAcc, Number(q[3]) || 0); }); }
    return { id: String(r[0]), name: r[2], username: r[3], status: r[4], consent: !!r[5],
      week: mine ? wk_(mine[2]) : "", accepted: mine ? mine[3] : null, done: mine ? mine[4] : null, per: mine ? mine[5] : "",
      maxPer: mine ? JSON.stringify(perArr_(max)) : "", maxAcc: mine ? Math.max(sum_(max), Number(mine[3]) || 0) : null,
      uber: mine && mine.length > 8 ? mine[8] : "", doneBoss: mine && mine.length > 9 ? mine[9] : "", start: mine && mine.length > 10 ? mine[10] : "", prevAcc: prevAcc, at: mine && mine[6] instanceof Date ? mine[6].toISOString() : "" };
  });
}
function fleetList_(b) {
  const f = fleetAuth_(b);
  if (!f) return { ok: false };
  return { ok: true, name: f.name, drivers: fleetRows_(f.code) };
}

// ---- Ежедневная сводка шефу в Telegram (запускается по расписанию, см. installFleetDigest)
function weekNow_() { const d = new Date(Date.now() - 4 * 3600e3), dow = (d.getDay() + 6) % 7; return Utilities.formatDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow), Session.getScriptTimeZone(), "yyyy-MM-dd"); }
function fleetDigest() {
  if (killed_()) return;
  const wk = weekNow_();
  for (const x of rows_(fleetsSh_())) {
    const code = x[0], owner = String(x[3] || "");
    if (!owner || fleetOff_(code)) continue;
    const ds = fleetRows_(code).filter((d) => d.status === "ok");
    if (!ds.length) continue;
    let out = "📊 Tagesübersicht " + x[1] + " (Woche ab " + wk.split("-").reverse().join(".") + ")\n";
    for (const d of ds) {
      const cur = d.week === wk && d.accepted !== "" && d.accepted != null;
      let line = "\n• " + (d.name || "—") + ": ";
      if (!cur) { line += "keine Daten diese Woche – App öffnen lassen"; out += line; continue; }
      const acc = Number(d.maxAcc) || Number(d.accepted) || 0, dd = d.doneBoss !== "" && d.doneBoss != null ? d.doneBoss : d.done, done = dd === "" || dd == null ? null : Number(dd);
      line += "angenommen " + acc + (done == null ? ", durchgeführt nicht eingetragen" : ", durchgeführt " + done + ", Quote " + (acc ? Math.round(1000 * done / acc) / 10 : 0) + " %");
      if (done != null && acc && 2 * done < acc) line += " ⚠️ unter 50 %";
      if (Number(d.maxAcc) > Number(d.accepted)) line += " ⚠️ " + (Number(d.maxAcc) - Number(d.accepted)) + " Octopy-Nachrichten gelöscht";
      if (!d.at || Date.now() - new Date(d.at).getTime() > 24 * 3600e3) line += " · App seit über 24 Std. nicht geöffnet";
      out += line;
    }
    send_(owner, out);
  }
}
function installFleetDigest() {                 // один раз запустить в редакторе: сводка каждый день около 20:00
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "fleetDigest").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("fleetDigest").timeBased().everyDays(1).atHour(20).create();
}

// ---- Сайт: список опубликованных
// ---- Статистика владельца для ChatGPT: отдельная таблица, только цифры (без имён, Telegram ID, пассажиров, сессий)
const STATS_ID = "1-kbUvTGgtxIpr3503Miazr9Z9f1qqfta_8BAfelocqM"; // «TaxiCheck — статистика (для ChatGPT)»
function stats_(week, st) {
  const n = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v))) ? "" : Math.max(-100000, Math.min(100000, Number(v)));
  const sh = SpreadsheetApp.openById(STATS_ID).getSheets()[0];
  const row = [week, n(st.accepted), n(st.done), n(st.week_pct), n(st.week_can_skip), n(st.week_need), n(st.uber_monday),
    n(st.total_pct), n(st.total_can_skip), n(st.total_need), n(st.claude_2w_pct), new Date()];
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
  const last = sh.getLastRow();
  const weeks = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues().map((r) => wk_(r[0]));
  const i = weeks.indexOf(week);
  row[0] = "'" + week;
  if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  } finally { lock.releaseLock(); }
}

// ---- Navigator München: отдельный вход через официальный Telegram Login (проверка подписи на сервере).
// Свой лист «Navigator» и свои кнопки — доступы квоты не трогаются.
const navSh_ = () => sh_("Navigator", ["TG ID", "Имя", "Username", "Первый запрос", "Последний вход", "Статус", "Токены (SHA-256)"]);
const hex_ = (bytes) => bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, "0")).join("");
const sha_ = (str) => hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8));
function navVerify_(a) {                                   // https://core.telegram.org/widgets/login#checking-authorization
  const token = P.getProperty("TELEGRAM_TOKEN");
  if (!token || !a || !a.hash || !a.id || !a.auth_date) return false;
  if (Date.now() / 1000 - Number(a.auth_date) > 86400) return false;
  const dcs = Object.keys(a).filter((k) => k !== "hash" && a[k] !== undefined && a[k] !== null && a[k] !== "").sort().map((k) => k + "=" + a[k]).join("\n");
  const key = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8);
  const mac = hex_(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, Utilities.newBlob(dcs).getBytes(), key));
  return mac === String(a.hash).toLowerCase();
}
function navFind_(pred) { const r = rows_(navSh_()); for (let i = 0; i < r.length; i++) if (pred(r[i])) return { row: i + 2, r: r[i] }; return null; }
function navLogin_(b) {
  const a = b.auth || {};
  if (!navVerify_(a)) return { status: "bad_login" };
  if (killed_()) return { status: "killed" };
  return navIssue_(String(a.id).replace(/\D/g, ""), clean_([a.first_name, a.last_name].filter(Boolean).join(" "), 80), clean_(a.username || "", 40));
}
function navIssue_(id, name, user) {                       // id уже проверен: подпись Telegram или сообщение боту
  const owner = id === String(P.getProperty("OWNER_CHAT_ID"));
  const tok = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, ""), th = sha_(tok);
  let st, isNew = false;
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = navSh_(), f = navFind_((r) => String(r[0]) === id);
    if (f) {
      st = owner ? "ok" : String(f.r[5]);
      const toks = String(f.r[6] || "").split(",").filter(Boolean).slice(-4); toks.push(th);   // до 5 устройств
      s.getRange(f.row, 2, 1, 6).setValues([[name, user, f.r[3], new Date(), st, toks.join(",")]]);
    } else {
      st = owner ? "ok" : "pending"; isNew = !owner;
      s.appendRow([id, name, user, new Date(), new Date(), st, th]);
    }
  } finally { lock.releaseLock(); }
  if (isNew) navAsk_(id, name, user);
  else if (st === "blocked") alert_("nb" + id, "Заблокированный пытался войти в Navigator\nИмя: " + (name || "—") + "\nTelegram ID: " + id);
  return { status: st, token: tok, name: name, admin: owner, id: id };
}
function navAsk_(id, name, user) {
  const owner = P.getProperty("OWNER_CHAT_ID");
  if (owner) send_(owner, "Запрос доступа к Navigator München\nИмя: " + (name || "—") + "\nUsername: " + (user ? "@" + user : "—") + "\nTelegram ID: " + id + " (проверен Telegram)",
    { reply_markup: navKb_(id, "pending") });
}
const navKb_ = (id, st) => ({ inline_keyboard: [[{ text: (st === "ok" ? "✅ Пущен" : "✅ Принять"), callback_data: "nok:" + id }, { text: (st === "blocked" ? "⛔ Заблокирован" : "⛔ Заблокировать"), callback_data: "nno:" + id }]] });
const navNonce_ = (n) => /^[A-Za-z0-9]{24,48}$/.test(String(n || "")) ? String(n) : "";
function navStart_(b) {                                    // приложение открывает t.me/бот?start=nav_<nonce> и ждёт
  const n = navNonce_(b.nonce); if (!n) return { ok: false };
  CacheService.getScriptCache().put("nv" + n, "wait", 600);
  return { ok: true };
}
function navPoll_(b) {
  const n = navNonce_(b.nonce), c = CacheService.getScriptCache(); if (!n) return { status: "none" };
  const v = c.get("nv" + n);
  if (!v) return { status: "expired" };
  if (v === "wait") return { status: "wait" };
  c.remove("nv" + n);                                      // токен отдаётся один раз
  return JSON.parse(v);
}
function navBotLogin_(m, n) {
  const c = CacheService.getScriptCache();
  if (c.get("nv" + n) !== "wait") { send_(String(m.chat.id), "Ссылка входа устарела. Откройте Navigator и нажмите «Войти» ещё раз."); return; }
  const f = m.from, r = navIssue_(String(f.id), clean_([f.first_name, f.last_name].filter(Boolean).join(" "), 80), clean_(f.username || "", 40));
  c.put("nv" + n, JSON.stringify(r), 600);
  send_(String(m.chat.id), r.status === "ok" ? "✅ Вход в Navigator выполнен. Вернитесь в приложение." : r.status === "pending" ? "Запрос отправлен Игорю. Вернитесь в Navigator — после одобрения нажмите «Проверить ещё раз»." : "Доступ к Navigator закрыт.");
}
function navCheck_(b) {
  const tok = String(b.token || "");
  if (tok.length < 40) return { status: "none" };
  const th = sha_(tok), f = navFind_((r) => String(r[6] || "").split(",").indexOf(th) >= 0);
  if (!f) return { status: "none" };
  if (killed_()) return { status: "killed" };
  const owner = String(f.r[0]) === String(P.getProperty("OWNER_CHAT_ID"));
  return { status: owner ? "ok" : String(f.r[5]), name: String(f.r[1]), admin: owner, id: String(f.r[0]) };
}
function navSet_(id, st) {
  const f = navFind_((r) => String(r[0]) === String(id));
  if (!f) return false;
  navSh_().getRange(f.row, 6).setValue(st);
  return true;
}

function doGet(e) {
  if (e && e.parameter && e.parameter.access) { const f = accFind_(e.parameter.access); return out_({ status: String(e.parameter.access) === String(P.getProperty("OWNER_CHAT_ID")) ? "ok" : f ? f.status : "none" }); }
  const scope = e && e.parameter && e.parameter.scope, s = sheet_(), n = s.getLastRow();
  if (n < 2) return out_({ items: [] });
  const items = s.getRange(2, 1, n - 1, 11).getValues()
    .filter((r) => r[10] === "ok" && (!scope || r[3] === scope))
    .slice(-200).reverse()
    .map((r) => ({ d: r[1] instanceof Date ? r[1].toISOString().slice(0, 10) : "", where: r[4], app: r[5], when: r[6], price: r[7], text: r[8] }));
  return out_({ items: items });
}

// ---- Сайт и Telegram: приём
function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents || "{}"); } catch (x) { return out_({ ok: false }); }
  if (b.update_id !== undefined) { try { tg_(b); } catch (x) { console.error(x); } return HtmlService.createHtmlOutput("ok"); } // HtmlService отвечает 200 без переадресации — иначе Telegram видит 302 и повторяет
  if (b.hp) return out_({ ok: true });                       // ловушка для ботов
  if (b.type === "access") return out_(accRequest_(b));
  if (b.type === "nav_login") return out_(navLogin_(b));
  if (b.type === "nav_check") return out_(navCheck_(b));
  if (b.type === "nav_start") return out_(navStart_(b));
  if (b.type === "nav_poll") return out_(navPoll_(b));
  if (b.type === "report") return out_(report_(b));
  if (b.type === "fleet_list") return out_(fleetList_(b));
  if (b.type === "fleet_uber") return out_(fleetUber_(b));
  if (b.type === "fleet_done") return out_(fleetDone_(b));
  if (b.type === "fleet_start") return out_(fleetStart_(b));
  if (b.type === "fleet_set") { const f = fleetAuth_(b); return out_({ ok: !!f && fleetSetDriver_(f.code, String(b.tg_id), b.status === "ok" ? "ok" : "blocked") }); }
  if (!b.text || String(b.text).trim().length < 5) return out_({ ok: false, err: "short" });
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try { add_({ src: "site", scope: b.scope, where: b.where, app: b.app, when: b.when, price: b.price, text: b.text, lang: b.lang }); }
  finally { lock.releaseLock(); }
  return out_({ ok: true });
}

// ---- Telegram
function api_(method, payload) {
  const token = P.getProperty("TELEGRAM_TOKEN");
  if (!token) return null;
  return UrlFetchApp.fetch("https://api.telegram.org/bot" + token + "/" + method,
    { method: "post", contentType: "application/json", payload: JSON.stringify(payload), muteHttpExceptions: true });
}
const send_ = (chat, text, extra) => api_("sendMessage", Object.assign({ chat_id: chat, text: text }, extra || {}));

function setWebhook() {
  const url = WEBAPP_URL; // не getService().getUrl(): из редактора он даёт тестовый адрес /dev, Telegram получает 401
  Logger.log(api_("setWebhook", { url: url, allowed_updates: ["message", "callback_query"], drop_pending_updates: true }).getContentText());
}

function notifyOwner_(id, r) {
  const owner = P.getProperty("OWNER_CHAT_ID");
  if (!owner) return;
  const t = "Новый отзыв (" + (r.src === "site" ? "сайт" : "Telegram") + ")\n" +
    "Где: " + (r.where || "—") + "\nСервис: " + (r.app || "—") + "\nКогда: " + (r.when || "—") +
    "\nЦена: " + (r.price ? r.price + " €" : "—") + "\n\n" + String(r.text).slice(0, 1500);
  send_(owner, t, { reply_markup: { inline_keyboard: [[{ text: "✅ Опубликовать", callback_data: "ok:" + id }, { text: "🗑 Удалить", callback_data: "del:" + id }]] } });
}

const Q = {
  ru: { hi: "Здравствуйте! Это TaxiCheck. Расскажите о поездке на такси — после проверки отзыв появится на taxicheck.eu.\nВ каком городе вы ехали?", app: "Каким сервисом? (такси, Uber, Bolt, FREE NOW, трансфер…)", when: "Когда это было? (например: март 2026)", price: "Сколько заплатили, в евро? Если не помните — напишите «-».", text: "Что произошло? Опишите поездку: маршрут, водитель, машина, что понравилось или нет.", done: "Спасибо! Отзыв отправлен на проверку.", again: "Чтобы оставить ещё один отзыв, отправьте /start" },
  de: { hi: "Hallo! Hier ist TaxiCheck. Erzählen Sie von Ihrer Taxifahrt – nach Prüfung erscheint sie auf taxicheck.eu.\nIn welcher Stadt sind Sie gefahren?", app: "Mit welchem Dienst? (Taxi, Uber, Bolt, FREE NOW, Transfer…)", when: "Wann war das? (z. B. März 2026)", price: "Wie viel haben Sie bezahlt, in Euro? Wenn unbekannt: «-».", text: "Was ist passiert? Beschreiben Sie die Fahrt: Strecke, Fahrer, Auto, was gut oder schlecht war.", done: "Danke! Ihr Bericht wird geprüft.", again: "Für einen weiteren Bericht: /start" },
  en: { hi: "Hello! This is TaxiCheck. Tell us about your taxi ride – after review it will appear on taxicheck.eu.\nWhich city did you ride in?", app: "Which service? (taxi, Uber, Bolt, FREE NOW, transfer…)", when: "When was it? (e.g. March 2026)", price: "How much did you pay, in euros? If you don't remember, send «-».", text: "What happened? Describe the ride: route, driver, car, what was good or bad.", done: "Thank you! Your review is waiting for approval.", again: "To leave another review, send /start" },
};
const STEPS = ["where", "app", "when", "price", "text"];

function tg_(u) {
  const cache = CacheService.getScriptCache();
  if (cache.get("u" + u.update_id)) return;                 // Telegram может прислать одно и то же дважды
  cache.put("u" + u.update_id, "1", 21600);

  if (u.callback_query) {
    const c = u.callback_query, owner = P.getProperty("OWNER_CHAT_ID");
    const cp = String(c.data).split(":");
    if (cp[0] === "fok" || cp[0] === "fno") {
      const f = fleet_(cp[1]);
      if (!f || String(c.from.id) !== f.owner) return;
      const done = fleetSetDriver_(f.code, cp[2], cp[0] === "fok" ? "ok" : "blocked");
      api_("answerCallbackQuery", { callback_query_id: c.id, text: done ? "Готово" : "Не найдено" });
      api_("editMessageReplyMarkup", { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: { inline_keyboard: [[{ text: cp[0] === "fok" ? "✅ Пущен" : "⛔ Заблокирован", callback_data: "x" }]] } });
      return;
    }
    if (String(c.from.id) !== owner) return;
    const [act, id] = String(c.data).split(":");
    if (act === "nok" || act === "nno") {                  // Navigator: решение можно менять сколько угодно раз
      const st = act === "nok" ? "ok" : "blocked", done = navSet_(id, st);
      api_("answerCallbackQuery", { callback_query_id: c.id, text: done ? (st === "ok" ? "Navigator: доступ открыт" : "Navigator: заблокирован") : "Не найдено" });
      if (done) api_("editMessageReplyMarkup", { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: navKb_(id, st) });
      return;
    }
    if (act === "aok" || act === "ano") {
      const done = accSet_(id, act === "aok" ? "ok" : "blocked");
      api_("answerCallbackQuery", { callback_query_id: c.id, text: done ? (act === "aok" ? "Доступ открыт" : "Заблокирован") : "Не найдено" });
      api_("editMessageReplyMarkup", { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: { inline_keyboard: [[{ text: act === "aok" ? "✅ Пущен" : "⛔ Заблокирован", callback_data: "x" }]] } });
      return;
    }
    const ok = setStatus_(id, act === "ok" ? "ok" : "deleted");
    api_("answerCallbackQuery", { callback_query_id: c.id, text: ok ? (act === "ok" ? "Опубликовано" : "Удалено") : "Не найдено" });
    api_("editMessageReplyMarkup", { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: { inline_keyboard: [[{ text: act === "ok" ? "✅ Опубликовано" : "🗑 Удалено", callback_data: "x" }]] } });
    return;
  }
  const m = u.message;
  if (!m || !m.text || m.chat.type !== "private") return;
  const chat = String(m.chat.id), lc = String(m.from.language_code || "en").slice(0, 2);
  const lang = Q[lc] ? lc : "en", q = Q[lang], key = "s" + chat;

  if (m.text === "/owner") {
    if (!P.getProperty("OWNER_CHAT_ID")) { P.setProperty("OWNER_CHAT_ID", chat); send_(chat, "Готово: вы владелец. Новые отзывы будут приходить сюда."); }
    else send_(chat, P.getProperty("OWNER_CHAT_ID") === chat ? "Вы уже владелец." : q.again);
    return;
  }
  if ((m.text === "/kill" || m.text === "/revive") && chat === String(P.getProperty("OWNER_CHAT_ID"))) {
    if (m.text === "/kill") { P.setProperty("KILL", "1"); send_(chat, "⛔ Приложение квоты выключено: у всех пользователей при следующем открытии вход удалится. Включить обратно: /revive"); }
    else { P.deleteProperty("KILL"); send_(chat, "✅ Приложение квоты снова работает."); }
    return;
  }
  if (m.text.indexOf("/fleet ") === 0 && chat === String(P.getProperty("OWNER_CHAT_ID"))) {
    const name = m.text.slice(7).trim(), f = fleetCreate_(name);
    send_(chat, "Фирма «" + name + "» создана.\n\nКод для водителей: " + f.code +
      "\n\nСсылка для хозяина (никому больше не давать):\nhttps://taxicheck.eu/q/fleet/#" + f.code + ":" + f.key +
      "\n\nЧтобы хозяину приходили запросы водителей, пусть он напишет этому боту:\n/boss " + f.code + "-" + f.key);
    return;
  }
  if (m.text === "/fleets" && chat === String(P.getProperty("OWNER_CHAT_ID"))) {
    const r = rows_(fleetsSh_()), ds = rows_(driversSh_());
    if (!r.length) { send_(chat, "Фирм пока нет."); return; }
    let out = "Фирмы:\n";
    for (const x of r) { const code = x[0], n = ds.filter((d) => d[1] === code).length; out += "\n" + code + " — " + x[1] + " — " + (fleetOff_(code) ? "⛔ выключена" : "✅ вкл") + " — водителей: " + n; }
    out += "\n\nВыключить фирму: /fleetoff КОД\nВключить: /fleeton КОД\nВодители фирмы: /drivers КОД";
    send_(chat, out);
    return;
  }
  if ((m.text.indexOf("/fleetoff ") === 0 || m.text.indexOf("/fleeton ") === 0) && chat === String(P.getProperty("OWNER_CHAT_ID"))) {
    const off = m.text.indexOf("/fleetoff ") === 0, code = m.text.slice(off ? 10 : 9).trim().toUpperCase().replace(/[^A-Z0-9]/g, ""), f = fleet_(code);
    if (!f) { send_(chat, "Фирма с кодом " + code + " не найдена."); return; }
    if (off) { P.setProperty("FOFF_" + code, "1"); send_(chat, "⛔ Фирма «" + f.name + "» выключена: панель хозяина и вход его водителей закрыты. Включить обратно: /fleeton " + code); }
    else { P.deleteProperty("FOFF_" + code); send_(chat, "✅ Фирма «" + f.name + "» снова работает."); }
    return;
  }
  if (m.text.indexOf("/drivers ") === 0 && chat === String(P.getProperty("OWNER_CHAT_ID"))) {
    const code = m.text.slice(9).trim().toUpperCase().replace(/[^A-Z0-9]/g, ""), f = fleet_(code);
    if (!f) { send_(chat, "Фирма с кодом " + code + " не найдена."); return; }
    const ds = rows_(driversSh_()).filter((d) => d[1] === code);
    if (!ds.length) { send_(chat, "У фирмы «" + f.name + "» пока нет водителей."); return; }
    let out = "Водители «" + f.name + "»:\n";
    for (const d of ds) out += "\n" + (d[2] || "—") + (d[3] ? " @" + d[3] : "") + " — " + d[4] + " — ID " + d[0];
    out += "\n\nЗакрыть вход водителю: /droff " + code + " ID\nОткрыть: /dron " + code + " ID";
    send_(chat, out);
    return;
  }
  if ((m.text.indexOf("/droff ") === 0 || m.text.indexOf("/dron ") === 0) && chat === String(P.getProperty("OWNER_CHAT_ID"))) {
    const off = m.text.indexOf("/droff ") === 0, parts = m.text.slice(off ? 7 : 6).trim().split(/\s+/);
    const code = String(parts[0] || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), id = String(parts[1] || "").replace(/\D/g, ""), f = fleet_(code);
    if (!f || !id) { send_(chat, "Нужно: /" + (off ? "droff" : "dron") + " КОД ID"); return; }
    const ok = fleetSetDriver_(code, id, off ? "blocked" : "ok");
    send_(chat, ok ? (off ? "⛔ Водитель ID " + id + " закрыт." : "✅ Водитель ID " + id + " открыт.") : "Водитель не найден в фирме " + code + ".");
    return;
  }
  if (m.text.indexOf("/boss ") === 0) {
    const pr = m.text.slice(6).trim().split("-"), f = fleet_(pr[0]);
    if (f && pr[1] === String(f.key)) { fleetsSh_().getRange(f.row, 4).setValue(chat); send_(chat, "Готово: запросы водителей фирмы «" + f.name + "» будут приходить сюда."); }
    else send_(chat, "Код не подошёл.");
    return;
  }
  if (m.text.indexOf("/start nav_") === 0) { navBotLogin_(m, navNonce_(m.text.slice(11).trim())); return; }
  if (m.text.indexOf("/start") === 0) { cache.put(key, JSON.stringify({ step: 0, lang: lang }), 3600); send_(chat, q.hi); return; }

  const st = JSON.parse(cache.get(key) || "null");
  if (!st) { send_(chat, q.again); return; }
  st[STEPS[st.step]] = m.text === "-" ? "" : m.text;
  st.step++;
  if (st.step < STEPS.length) { cache.put(key, JSON.stringify(st), 3600); send_(chat, q[STEPS[st.step]]); return; }
  cache.remove(key);
  if (!st.text || st.text.trim().length < 5) { send_(chat, q.again); return; }
  add_({ src: "telegram", scope: "tg", where: st.where, app: st.app, when: st.when, price: st.price, text: st.text, lang: st.lang });
  send_(chat, q.done + "\n" + q.again);
}

// Проверка кода бота: в журнале будет только «ok» и имя бота, сам код не показывается
function checkToken() {
  const r = api_("getMe", {});
  if (!r) { Logger.log("Нет свойства TELEGRAM_TOKEN"); return; }
  const j = JSON.parse(r.getContentText());
  Logger.log(j.ok ? "ok: @" + j.result.username : "Код неверный: " + j.description);
}

// Состояние связи с Telegram (без кода бота)
function webhookInfo() {
  const j = JSON.parse(api_("getWebhookInfo", {}).getContentText()).result;
  Logger.log("url ok: " + (j.url === WEBAPP_URL) + ", ждут: " + j.pending_update_count + ", ошибка: " + (j.last_error_message || "нет"));
}
