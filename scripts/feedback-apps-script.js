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
      if (f.status === "blocked") attempt_("b" + id, "Заблокированный пытался войти в приложение квоты\nИмя: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—") + "\nTelegram ID: " + id, clean_(b.name, 80), id, "");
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

// Попытки входа без доступа: сообщение владельцу + строка в листе «Попытки входа» (не чаще раза в 10 минут на одно и то же)
function attempt_(key, text, who, id, firm) {
  const cache = CacheService.getScriptCache();
  if (!cache.get("lg" + key)) {
    cache.put("lg" + key, "1", 600);
    try { sh_("Попытки входа", ["Время", "Кто", "Что", "Telegram ID", "Фирма"]).appendRow([new Date(), clean_(who, 80), clean_(text.split("\n")[0], 200), id ? "'" + id : "", clean_(firm || "", 60)]); } catch (e) { console.error(e); }
  }
  alert_(key, text);
}

// ---- Фирмы (версия для автопарков): хозяин видит квоты своих водителей
function sh_(name, head) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let s = ss.getSheetByName(name);
  if (!s) { s = ss.insertSheet(name); s.appendRow(head); s.setFrozenRows(1); }
  return s;
}
const fleetsSh_ = () => sh_("Фирмы", ["Код", "Название", "Ключ владельца", "Владелец TG", "Создано"]);
const driversSh_ = () => sh_("Водители", ["TG ID", "Фирма", "Имя", "Username", "Статус", "Согласие", "Создано", "Последний вход"]);
const QUOTA_HEAD = ["TG ID", "Фирма", "Неделя", "Принято", "Выполнено", "По дням", "Обновлено", "Максимум по дням", "Квота Uber %", "Выполнено (шеф)", "Старт квоты Uber %", "Старт (водитель) %",
  "Резервации", "Выполнено к ср 17:00", "Резервации к ср 17:00", "Резервации (шеф)"];   // M–P; «Принято» (D) — только Octopy, резервации прибавляются при расчёте
const quotasSh_ = () => sh_("Квоты", QUOTA_HEAD);
function quotaHead_(s) {                       // подписать новые столбцы в уже существующем листе
  const g = s.getRange(1, 1, 1, QUOTA_HEAD.length), h = g.getValues()[0];
  if (h.some((x) => x === "")) g.setValues([h.map((x, i) => x === "" ? QUOTA_HEAD[i] : x)]);
}
function resOf_(q) {                           // резервации за неделю: цифра шефа главнее; у водителя — не меньше, чем было к среде
  const n = (i) => q.length > i && q[i] !== "" && q[i] != null ? Number(q[i]) || 0 : null, boss = n(15);
  return boss !== null ? boss : Math.max(n(12) || 0, n(14) || 0);
}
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
  if (f && String(f.key) === "OFF-" + String(b.key)) attempt_("k" + f.code, "Шеф фирмы «" + f.name + "» пытался открыть свою панель — она отключена", "шеф " + f.name, "", f.code);
  else attempt_("k" + String(b.code || "").slice(0, 10), "Попытка открыть панель фирмы с неверной ссылкой (код " + clean_(b.code, 10) + ")", "неизвестный", "", clean_(b.code, 10));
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
      try { const ds = driversSh_(); if (ds.getRange(1, 8).getValue() === "") ds.getRange(1, 8).setValue("Последний вход"); ds.getRange(d.row, 8).setValue(new Date()); } catch (e) { console.error(e); }   // вход водителя фирмы (лист «Доступ» для фирм не используется)
      if (d.status === "blocked") attempt_("fb" + id, "Заблокированный водитель фирмы «" + f.name + "» пытался войти\nИмя: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—") + "\nTelegram ID: " + id, clean_(b.name, 80), id, f.code);
      return { status: d.status, fleet: f.name };
    }
    driversSh_().appendRow([id, f.code, clean_(b.name, 80), clean_(b.username, 40), "pending", b.consent ? new Date() : "", new Date()]);
  } finally { lock.releaseLock(); }
  if (f.owner) send_(f.owner, "Neuer Fahrer möchte Zugang zu „" + f.name + "“\nName: " + (clean_(b.name, 80) || "—") + "\nUsername: " + (b.username ? "@" + clean_(b.username, 40) : "—"),   // шефу — по-немецки
    { reply_markup: { inline_keyboard: [[{ text: "✅ Freigeben", callback_data: "fok:" + f.code + ":" + id }, { text: "⛔ Sperren", callback_data: "fno:" + f.code + ":" + id }]] } });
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
  if (!d || d.status !== "ok") { attempt_("r" + id, "Данные квоты пришли от водителя без доступа (фирма " + f.code + ", Telegram ID " + id + ")", "водитель", id, f.code); return { ok: false, status: d ? d.status : "none" }; }
  const week = clean_(b.week, 20).replace(/^'/, ""), acc = Math.max(0, Math.min(5000, Number(b.accepted) || 0));
  let done = b.done === "" || b.done == null ? "" : Math.max(0, Math.min(5000, Number(b.done) || 0));
  const per = perMap_(b.per || []);
  const sn = b.start === "" || b.start == null ? NaN : Number(String(b.start).replace(",", "."));   // квота Uber за понедельник, которую вписал водитель (столбец L)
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
    if ((sn >= 0 && sn <= 100) || (b.start === "" && q && q.v[11] !== "" && q.v[11] != null)) {   // пусто = водитель стёр; старые страницы поле не присылают
      const q2 = q || quotaRow_(s, id, f.code, week); if (q2) s.getRange(q2.row, 12).setValue(b.start === "" ? "" : sn);
    }
    const ex = [b.res, b.wed, b.wres];         // резервации, выполнено и резервации к среде 17:00: поля нет = не трогать, "" = водитель стёр
    if (ex.some((x) => x !== undefined && x !== null)) {
      const q3 = quotaRow_(s, id, f.code, week);
      if (q3) {
        quotaHead_(s);
        s.getRange(q3.row, 13, 1, 3).setValues([ex.map((x, i) => {
          const was = q3.v.length > 12 + i && q3.v[12 + i] != null ? q3.v[12 + i] : "";
          if (x === undefined || x === null) return was;
          return x === "" ? "" : isNaN(Number(x)) ? was : Math.max(0, Math.min(5000, Math.round(Number(x))));
        })]);
      }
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
function fleetRes_(b) {                         // резервации, которые шеф вписывает сам (столбец P) — главнее цифры водителя
  const f = fleetAuth_(b);
  if (!f) return { ok: false };
  const id = String(b.tg_id || "").replace(/\D/g, ""), week = String(b.week || "").replace(/[^\d-]/g, "").slice(0, 10);
  const v = b.res === "" || b.res == null ? "" : Math.max(0, Math.min(5000, Math.round(Number(b.res) || 0)));
  if (!id || !week || !driver_(id, f.code)) return { ok: false };
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const s = quotasSh_(), q = quotaRow_(s, id, f.code, week); quotaHead_(s);
    if (q) s.getRange(q.row, 16).setValue(v);
    else if (v !== "") s.appendRow([id, f.code, "'" + week, "", "", "", new Date(), "", "", "", "", "", "", "", "", v]);
  } finally { lock.releaseLock(); }
  return { ok: true };
}
function fleetWeeks_(qs, id, code) {            // история водителя по неделям (последние 10) для панели шефа
  const by = {};
  qs.forEach((q) => { if (String(q[0]) === String(id)) by[wk_(q[2])] = q; });   // последняя строка недели — действующая
  return Object.keys(by).filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w)).sort().slice(-10).map((w) => {
    const q = by[w], m = weekMax_(qs, id, code, w), v = (i) => q.length > i && q[i] !== "" && q[i] != null ? Number(q[i]) : "";
    return { week: w, acc: Math.max(sum_(m), Number(q[3]) || 0), done: v(4), doneBoss: v(9), start: v(10), startDrv: v(11), res: v(12), wed: v(13), wres: v(14), resBoss: v(15), per: perArr_(m) };
  });
}
function fleetRows_(code) {
  const ds = rows_(driversSh_()).filter((r) => r[1] === code), qs = rows_(quotasSh_()).filter((r) => r[1] === code);
  return ds.map((r) => {
    const mine = qs.filter((q) => String(q[0]) === String(r[0])).sort((a, c) => (a[6] < c[6] ? 1 : -1))[0];
    const max = mine ? weekMax_(qs, r[0], code, wk_(mine[2])) : {};
    let prevAcc = 0;                            // принятые за прошлую неделю — вес стартовой квоты
    if (mine) { const d = new Date(wk_(mine[2]) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 7); const pw = d.toISOString().slice(0, 10);
      prevAcc = sum_(weekMax_(qs, r[0], code, pw)); qs.forEach((q) => { if (String(q[0]) === String(r[0]) && wk_(q[2]) === pw) prevAcc = Math.max(prevAcc, Number(q[3]) || 0); });
      const pq = qs.filter((q) => String(q[0]) === String(r[0]) && wk_(q[2]) === pw).pop(); if (pq) prevAcc += resOf_(pq); }
    const x = (i) => mine && mine.length > i && mine[i] != null ? mine[i] : "";
    return { id: String(r[0]), name: r[2], username: r[3], status: r[4], consent: !!r[5],
      week: mine ? wk_(mine[2]) : "", accepted: mine ? mine[3] : null, done: mine ? mine[4] : null, per: mine ? mine[5] : "",
      maxPer: mine ? JSON.stringify(perArr_(max)) : "", maxAcc: mine ? Math.max(sum_(max), Number(mine[3]) || 0) : null,
      uber: mine && mine.length > 8 ? mine[8] : "", doneBoss: mine && mine.length > 9 ? mine[9] : "", start: mine && mine.length > 10 ? mine[10] : "", startDrv: mine && mine.length > 11 ? mine[11] : "", res: x(12), wed: x(13), wres: x(14), resBoss: x(15), resAll: mine ? resOf_(mine) : 0, weeks: fleetWeeks_(qs, r[0], code), prevAcc: prevAcc, at: mine && mine[6] instanceof Date ? mine[6].toISOString() : "" };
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
      const cur = d.week === wk && ((d.accepted !== "" && d.accepted != null) || d.resAll > 0);
      let line = "\n• " + (d.name || "—") + ": ";
      if (!cur) { line += "keine Daten diese Woche – App öffnen lassen"; out += line; continue; }
      const acc = (Number(d.maxAcc) || Number(d.accepted) || 0) + d.resAll, dd = d.doneBoss !== "" && d.doneBoss != null ? d.doneBoss : d.done, done = dd === "" || dd == null ? null : Number(dd);
      line += "angenommen " + acc + (d.resAll ? " (davon " + d.resAll + (d.resAll === 1 ? " Reservierung)" : " Reservierungen)") : "") + (done == null ? ", durchgeführt nicht eingetragen" : ", durchgeführt " + done + ", Quote " + (acc ? Math.round(1000 * done / acc) / 10 : 0) + " %");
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

// ---- Напоминание каждую среду в 17:00 (Мюнхен): вписать выполненные и резервации
// Telegram разрешает боту писать только тем, кто сам нажал «Старт» (ссылка 🔔 в приложении). Кому не дошло — владелец получает список.
// Сначала только владелец и Кирилл; всем водителям и шефам — после wedForAll().
const WED_T = {   // [сообщение, кнопка, ответ на «Старт»]
  ru: ["🔔 Среда, 17:00 — впишите выполненные заказы и резервации.", "Открыть приложение", "✅ Готово: каждую среду в 17:00 бот напомнит вписать выполненные заказы и резервации."],
  de: ["🔔 Mittwoch, 17 Uhr – bitte durchgeführte Fahrten und Reservierungen eintragen.", "App öffnen", "✅ Fertig: Jeden Mittwoch um 17 Uhr erinnert dich der Bot an durchgeführte Fahrten und Reservierungen."],
  en: ["🔔 Wednesday, 5 pm – please enter your completed trips and reservations.", "Open the app", "✅ Done: every Wednesday at 5 pm the bot will remind you to enter completed trips and reservations."],
  tr: ["🔔 Çarşamba 17:00 – tamamlanan yolculukları ve rezervasyonları gir.", "Uygulamayı aç", "✅ Tamam: bot her çarşamba 17:00'de hatırlatacak."],
  ar: ["🔔 الأربعاء 17:00 – أدخل الرحلات المنجزة والحجوزات.", "افتح التطبيق", "✅ تم: سيذكّرك البوت كل أربعاء الساعة 17:00."],
  uk: ["🔔 Середа, 17:00 — впишіть виконані замовлення та резервації.", "Відкрити застосунок", "✅ Готово: щосереди о 17:00 бот нагадає вписати виконані замовлення та резервації."],
  ro: ["🔔 Miercuri, 17:00 – introdu cursele efectuate și rezervările.", "Deschide aplicația", "✅ Gata: botul îți va aminti în fiecare miercuri la 17:00."],
  pl: ["🔔 Środa, 17:00 – wpisz wykonane przejazdy i rezerwacje.", "Otwórz aplikację", "✅ Gotowe: bot przypomni w każdą środę o 17:00."],
  sq: ["🔔 E mërkurë, 17:00 – shkruaj udhëtimet e kryera dhe rezervimet.", "Hap aplikacionin", "✅ Gati: boti do të të kujtojë çdo të mërkurë në 17:00."],
};
const WED_URL = "https://taxicheck.eu", WED_KIRILL = "5877227998";
function pageSave_(b) {                         // какую страницу и язык открывает водитель — для кнопки напоминания (только у кого доступ есть)
  const id = String(b.tg_id || "").replace(/\D/g, "").slice(0, 20), pg = String(b.page || "").replace(/index\.html$/, ""), l = String(b.lang || "");
  if (!id || !/^\/q\/[a-z0-9-]{1,40}\/$/.test(pg) || !WED_T[l]) return;
  try { if (P.getProperty("PG_" + id) !== pg + "|" + l) P.setProperty("PG_" + id, pg + "|" + l); } catch (e) { console.error(e); }
}
function wedList_() {                           // [{id, name, page, lang}] без повторов
  const all = P.getProperty("WED_ALL") === "1", owner = String(P.getProperty("OWNER_CHAT_ID") || ""), out = {};
  const put = (id, name, page, lang) => { id = String(id); if (!id || out[id]) return; const p = String(P.getProperty("PG_" + id) || "").split("|"); out[id] = { id: id, name: name, page: p[0] || page, lang: p[1] || lang }; };
  put(owner, "владелец", "/q/lab-ccb89aa5/", "ru");
  const onK = (id) => String(P.getProperty("PG_" + id) || "").indexOf("/q/kirill-7f3a/") === 0;   // по ссылке Кирилла (например, его папа Андрей)
  const may = (id) => all || String(id) === WED_KIRILL || onK(id), pg = (id, d) => String(id) === WED_KIRILL ? "/q/kirill-7f3a/" : d;
  rows_(accSheet_()).forEach((r) => { if (r[5] === "ok" && may(r[0])) put(r[0], r[1], pg(r[0], "/q/driver-78d1/"), "ru"); });
  rows_(driversSh_()).forEach((r) => { if (r[4] === "ok" && may(r[0]) && fleet_(r[1]) && !fleetOff_(r[1])) put(r[0], r[2], pg(r[0], "/q/fuhr-c7392bd3/"), String(r[0]) === WED_KIRILL ? "ru" : "de"); });
  return Object.keys(out).map((k) => out[k]);
}
function wedSend_(x) {
  const w = WED_T[x.lang] || WED_T.de;
  try { const r = send_(x.id, w[0], { reply_markup: { inline_keyboard: [[{ text: w[1], url: WED_URL + x.page }]] } }); return !!r && r.getResponseCode() === 200; }
  catch (e) { console.error(e); return false; }
}
function wedReminder() {
  if (killed_()) return;
  const owner = String(P.getProperty("OWNER_CHAT_ID") || ""), bad = [];
  wedList_().forEach((x) => { if (!wedSend_(x)) bad.push(x.name || x.id); });
  if (P.getProperty("WED_ALL") === "1") {       // шефам — коротко, по-немецки
    const seen = {};
    rows_(fleetsSh_()).forEach((f) => {
      const o = String(f[3] || ""); if (!o || o === owner || seen[o] || fleetOff_(f[0])) return; seen[o] = 1;
      const r = send_(o, "🔔 Mittwoch, 17 Uhr: Ihre Fahrer wurden erinnert, durchgeführte Fahrten und Reservierungen einzutragen.");
      if (!r || r.getResponseCode() !== 200) bad.push("шеф " + f[1]);
    });
  }
  if (bad.length && owner) send_(owner, "Напоминание не дошло: " + bad.join(", ") + ".\nИм нужно один раз открыть бота и нажать «Старт»: https://t.me/TaxiCheckEU_bot?start=quota");
}
function wedTest() { const o = wedList_()[0]; Logger.log("владельцу отправлено: " + (o ? wedSend_(o) : "нет владельца")); }   // проверка: письмо только владельцу
function wedPreview() { Logger.log(JSON.stringify(wedList_(), null, 1)); }                                                     // кому уйдёт (ничего не отправляет)
function wedForAll() { P.setProperty("WED_ALL", "1"); }        // после проверки: все водители и шефы
function wedOnlyUs() { P.deleteProperty("WED_ALL"); }          // обратно: только владелец и Кирилл
function installWedReminder() {                 // один раз запустить в редакторе. Google запускает неточно: между 17:00 и 17:30, но не раньше 17:00
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "wedReminder").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("wedReminder").timeBased().onWeekDay(ScriptApp.WeekDay.WEDNESDAY).atHour(17).nearMinute(15).inTimezone("Europe/Berlin").create();
}

// ---- Сайт: список опубликованных
// ---- Статистика владельца для ChatGPT: отдельная таблица, только цифры (без имён, Telegram ID, пассажиров, сессий)
const STATS_ID = "1-kbUvTGgtxIpr3503Miazr9Z9f1qqfta_8BAfelocqM"; // «TaxiCheck — статистика (для ChatGPT)»
function stats_(week, st) {
  const n = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v))) ? "" : Math.max(-100000, Math.min(100000, Number(v)));
  const sh = SpreadsheetApp.openById(STATS_ID).getSheets()[0];
  const row = [week, n(st.accepted), n(st.done), n(st.week_pct), n(st.week_can_skip), n(st.week_need), n(st.uber_monday),
    n(st.total_pct), n(st.total_can_skip), n(st.total_need), n(st.claude_2w_pct), new Date(), n(st.reservations)];   // «Принято» — уже вместе с резервациями
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
  if (sh.getRange(1, 13).getValue() === "") sh.getRange(1, 13).setValue("Из них резервации");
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
  else if (st === "blocked") attempt_("nb" + id, "Заблокированный пытался войти в Navigator\nИмя: " + (name || "—") + "\nTelegram ID: " + id, name, id, "");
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

// ---- Navigator: общий журнал замеров, события и анализ факторов спроса.
// Каждая запись из приложения сама получает факторы: день недели, час, месяц, сезон, праздники и школьные каникулы Баварии
// (openholidaysapi.org), погоду в этот час (Open-Meteo, без ключа), события из листа «Navigator-события».
// Анализ: лист «Navigator-анализ» с таблицами и графиками (функция navReport, раз в сутки — installNavReport).
const NAV_TZ = "Europe/Berlin";
const NAVLOG_HEAD = ["ID записи", "TG ID", "Водитель", "Дата", "Начало", "День недели", "Выходной", "Час", "Месяц", "Сезон",
  "Праздник", "Канун праздника", "Школьные каникулы", "Точка", "Название точки", "Минут онлайн", "Предложений", "В MUC", "Принято", "Выполнено",
  "Категория", "Доход €", "Заметка", "Способ", "Температура °C", "Осадки мм/ч", "Снег см/ч", "Ветер км/ч", "Погода", "Светло",
  "События", "Прогноз предл./ч", "Факт предл./ч", "Статус", "Записано"];
const NAVEV_HEAD = ["ID", "Дата", "С", "До", "Тип", "Точка или место", "Название", "Источник", "Добавил", "Создано", "Статус"];
const NL = {}; NAVLOG_HEAD.forEach((h, i) => { NL[h] = i; });
const navLogSh_ = () => sh_("Navigator-журнал", NAVLOG_HEAD);
const navEvSh_ = () => sh_("Navigator-события", NAVEV_HEAD);
const navYmd_ = (d) => Utilities.formatDate(d, NAV_TZ, "yyyy-MM-dd");
const navStr_ = (v) => v instanceof Date ? navYmd_(v) : String(v == null ? "" : v).replace(/^'/, "");
const navTime_ = (v) => v instanceof Date ? Utilities.formatDate(v, NAV_TZ, "HH:mm") : String(v == null ? "" : v).replace(/^'/, "");
const NAV_WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const NAV_SEASON = ["зима", "зима", "весна", "весна", "весна", "лето", "лето", "лето", "осень", "осень", "осень", "зима"];
function navUser_(b) { const r = navCheck_(b); return r.status === "ok" ? r : null; }
function navFetch_(url) {
  try { const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true }); return r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null; }
  catch (e) { return null; }
}
function navHolidays_(year) {                     // праздники и школьные каникулы Баварии за год (хранятся в свойствах скрипта)
  const key = "NAVHOL_" + year, saved = P.getProperty(key);
  if (saved) return JSON.parse(saved);
  const q = "countryIsoCode=DE&subdivisionCode=DE-BY&languageIsoCode=DE&validFrom=" + year + "-01-01&validTo=" + year + "-12-31";
  const pub = navFetch_("https://openholidaysapi.org/PublicHolidays?" + q), sch = navFetch_("https://openholidaysapi.org/SchoolHolidays?" + q);
  const name = (x) => ((x.name || []).find((n) => n.language === "DE") || (x.name || [])[0] || {}).text || "";
  const out = { pub: {}, school: [] };
  (pub || []).forEach((x) => {
    const by = x.nationwide || (x.subdivisions || []).some((s) => String(s.code).indexOf("DE-BY") === 0);
    if (by && !/Friedensfest/i.test(name(x))) out.pub[x.startDate] = name(x);
  });
  (sch || []).forEach((x) => out.school.push([x.startDate, x.endDate, name(x)]));
  if (pub && sch) P.setProperty(key, JSON.stringify(out));
  return out;
}
function navDay_(date) {                          // факторы дня
  const d = new Date(date + "T12:00:00Z"), y = d.getUTCFullYear(), h = navHolidays_(y);
  const next = navYmd_(new Date(d.getTime() + 86400000)), hn = next.slice(0, 4) === String(y) ? h : navHolidays_(y + 1);
  const pub = h.pub[date] || "", wd = d.getUTCDay();
  const school = (h.school.find((s) => date >= s[0] && date <= s[1]) || [])[2] || "";
  const eve = hn.pub[next] ? "канун: " + hn.pub[next] : (/-12-24$|-12-31$/.test(date) ? "канун" : "");
  return { wd: NAV_WD[wd], weekend: (wd === 0 || wd === 6 || pub) ? "да" : "нет", month: d.getUTCMonth() + 1, season: NAV_SEASON[d.getUTCMonth()], pub: pub, eve: eve, school: school };
}
const NAV_WMO = (c) => c == null || c === "" ? "" : c === 0 ? "ясно" : c <= 3 ? "облачно" : c <= 48 ? "туман" : c <= 57 ? "морось" : c <= 67 ? "дождь" : c <= 77 ? "снег" : c <= 82 ? "ливень" : c <= 86 ? "снегопад" : "гроза";
function navWeather_(date) {                      // погода по часам в Мюнхене за день: {час: [темп, осадки, снег, ветер, код, светло]}
  const key = "NAVW_" + date, saved = P.getProperty(key), cache = CacheService.getScriptCache();
  if (saved) return JSON.parse(saved);
  const c = cache.get(key); if (c) return JSON.parse(c);
  const old = (Date.now() - new Date(date + "T00:00:00Z").getTime()) / 86400000 > 80;
  const url = "https://" + (old ? "archive-api.open-meteo.com/v1/archive" : "api.open-meteo.com/v1/forecast") +
    "?latitude=48.14&longitude=11.58&timezone=Europe%2FBerlin&start_date=" + date + "&end_date=" + date +
    "&hourly=temperature_2m,precipitation,snowfall,wind_speed_10m,weather_code,is_day";
  const j = navFetch_(url); if (!j || !j.hourly) return {};
  const H = j.hourly, out = {};
  (H.time || []).forEach((t, i) => { out[Number(t.slice(11, 13))] = [H.temperature_2m[i], H.precipitation[i], H.snowfall[i], H.wind_speed_10m[i], H.weather_code[i], H.is_day[i]]; });
  if (date < navYmd_(new Date(Date.now() - 86400000))) P.setProperty(key, JSON.stringify(out));   // прошедший день — навсегда
  else cache.put(key, JSON.stringify(out), 3 * 3600);
  return out;
}
function navEvents_() {
  return rows_(navEvSh_()).map((r) => ({ id: String(r[0]), date: navStr_(r[1]), from: navTime_(r[2]), to: navTime_(r[3]), type: String(r[4]), place: String(r[5]), name: String(r[6]), src: String(r[7]), by: String(r[8]), st: String(r[10] || "") }))
    .filter((e) => e.st !== "удалено" && /^\d{4}-\d\d-\d\d$/.test(e.date));
}
const navMin_ = (t) => /^\d\d:\d\d$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null;
function navEventsFor_(evs, date, time, minutes, point) {   // события, которые совпали с замером (вокруг конца события спрос выше: +2 ч)
  const a = navMin_(time), b = a + Number(minutes || 0);
  return evs.filter((e) => {
    if (e.date !== date) return false;
    if (/^ABC-\d+$/.test(e.place) && e.place !== point) return false;
    const f = navMin_(e.from); if (f === null || a === null) return true;
    const t = navMin_(e.to); const s = f - 60, en = (t === null ? f + 180 : t) + 120;
    return a < en && b > s;
  }).map((e) => e.type + ": " + e.name);
}
const navInt_ = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : null; };
function navLog_(b) {
  const u = navUser_(b); if (!u) return { ok: false, status: "auth" };
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 200) : [];
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const s = navLogSh_(), have = new Set(rows_(s).map((r) => String(r[0]))), evs = navEvents_(), ids = [], add = [];
    for (const x of rows) {
      const id = String(x.id || "");
      if (!/^[a-z0-9]{6,24}$/.test(id)) continue;
      if (have.has(id)) { ids.push(id); continue; }
      const date = String(x.date || ""), time = String(x.time || ""), point = String(x.point || "");
      const min = navInt_(x.minutes, 1440), off = navInt_(x.offers, 1000), air = navInt_(x.airport, 1000), acc = navInt_(x.accepted, 1000), done = navInt_(x.completed, 1000);
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time) || !/^ABC-\d+$/.test(point) || !min || off === null || air === null || acc === null || done === null || air > off || acc > Math.max(off, 1) || done > acc) continue;
      const day = navDay_(date), h = Number(time.slice(0, 2)), w = navWeather_(date)[h] || [];
      const rev = x.revenue === "" || x.revenue == null ? "" : Math.max(0, Number(String(x.revenue).replace(",", "."))) || "";
      const fc = x.forecast === "" || x.forecast == null || isNaN(Number(x.forecast)) ? "" : Math.round(Number(x.forecast) * 100) / 100;
      add.push([id, "'" + u.id, clean_(u.name, 60), "'" + date, "'" + time, day.wd, day.weekend, h, day.month, day.season,
        day.pub, day.eve, day.school, point, clean_(x.pointName, 80), min, off, air, acc, done,
        clean_(x.category, 30), rev, clean_(x.note, 400), x.method === "timer" ? "секундомер" : "форма",
        w[0] == null ? "" : w[0], w[1] == null ? "" : w[1], w[2] == null ? "" : w[2], w[3] == null ? "" : w[3], NAV_WMO(w[4]), w[5] == null ? "" : (w[5] ? "да" : "нет"),
        navEventsFor_(evs, date, time, min, point).join("; "), fc, Math.round(off * 6000 / min) / 100, "ok", new Date()]);
      have.add(id); ids.push(id);
    }
    if (add.length) s.getRange(s.getLastRow() + 1, 1, add.length, NAVLOG_HEAD.length).setValues(add);
    return { ok: true, ids: ids };
  } finally { lock.releaseLock(); }
}
function navDel_(b) {
  const u = navUser_(b); if (!u) return { ok: false, status: "auth" };
  const s = navLogSh_(), r = rows_(s), id = String(b.id || "");
  for (let i = 0; i < r.length; i++) if (String(r[i][0]) === id && navStr_(r[i][1]) === String(u.id)) { s.getRange(i + 2, NL["Статус"] + 1).setValue("удалено"); return { ok: true }; }
  return { ok: true };
}
const NAV_EVTYPES = ["Футбол", "Концерт", "Выставка / конференция", "Фестиваль / Октоберфест / рынок", "Забастовка / сбой S-Bahn, MVV", "Закрытие Stammstrecke / дорог", "Вылеты MUC", "Прилёты MUC", "Поезда", "Погода / каникулы", "Другое"];
function navEvent_(b) {
  const u = navUser_(b); if (!u) return { ok: false, status: "auth" };
  const e = b.event || {}, date = String(e.date || ""), from = String(e.from || ""), to = String(e.to || "");
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || (from && !/^\d\d:\d\d$/.test(from)) || (to && !/^\d\d:\d\d$/.test(to)) || !clean_(e.name, 200)) return { ok: false };
  const id = Utilities.getUuid().slice(0, 8);
  navEvSh_().appendRow([id, "'" + date, from ? "'" + from : "", to ? "'" + to : "", NAV_EVTYPES.indexOf(e.type) >= 0 ? e.type : "Другое",
    clean_(e.place, 80), clean_(e.name, 200), clean_(e.source, 250), clean_(u.name, 60), new Date(), "ok"]);
  return { ok: true, id: id };
}
function navEventList_(b) {
  if (!navUser_(b)) return { ok: false, status: "auth" };
  const from = navYmd_(new Date(Date.now() - 14 * 86400000));
  return { ok: true, events: navEvents_().filter((e) => e.date >= from).sort((a, c) => (a.date + a.from).localeCompare(c.date + c.from)).slice(0, 200), types: NAV_EVTYPES };
}
// Анализ: для каждого фактора — часы наблюдений, предложений в час, MUC в час. Одинаковый расчёт для приложения и листа «Navigator-анализ».
function navAnalyse_() {
  const evs = navEvents_(), G = {}, base = {}, acc = { n: 0, min: 0, err: 0, fc: 0, act: 0 }, drivers = {};
  let tot = { min: 0, offers: 0, airport: 0, n: 0 };
  const put = (g, k, r) => { const m = (G[g] = G[g] || {}); const t = (m[k] = m[k] || { min: 0, offers: 0, airport: 0, n: 0 }); t.min += r.min; t.offers += r.off; t.airport += r.air; t.n++; };
  for (const x of rows_(navLogSh_())) {
    if (String(x[NL["Статус"]]) === "удалено") continue;
    const date = navStr_(x[NL["Дата"]]), time = navTime_(x[NL["Начало"]]), point = String(x[NL["Точка"]]);
    const r = { min: Number(x[NL["Минут онлайн"]]) || 0, off: Number(x[NL["Предложений"]]) || 0, air: Number(x[NL["В MUC"]]) || 0 };
    if (!r.min) continue;
    const h = Number(x[NL["Час"]]), we = String(x[NL["Выходной"]]) === "да";
    const pr = x[NL["Осадки мм/ч"]], sn = Number(x[NL["Снег см/ч"]]) || 0, tc = x[NL["Температура °C"]];
    const weather = pr === "" ? "нет данных" : sn > 0 ? "снег" : Number(pr) >= 0.2 ? "дождь" : "сухо";
    const temp = tc === "" ? "нет данных" : tc < 0 ? "ниже 0°" : tc < 10 ? "0–10°" : tc < 20 ? "10–20°" : "20° и выше";
    const hol = x[NL["Праздник"]] ? "праздник" : x[NL["Канун праздника"]] ? "канун праздника" : x[NL["Школьные каникулы"]] ? "школьные каникулы" : "обычный день";
    const ev = navEventsFor_(evs, date, time, r.min, point).length ? "есть событие" : "нет событий";
    const fri = (String(x[NL["День недели"]]) === "пт" || String(x[NL["День недели"]]) === "сб") && (h >= 21 || h < 4);
    put("Час суток", String(h).padStart(2, "0") + ":00", r); put("Будни / выходные", we ? "выходные и праздники" : "будни", r);
    put("День недели", String(x[NL["День недели"]]), r); put("Точка", point, r); put("Погода", weather, r); put("Температура", temp, r);
    put("Праздники и каникулы", hol, r); put("События", ev, r); put("Сезон", String(x[NL["Сезон"]]), r); put("Месяц", String(x[NL["Месяц"]]).padStart(2, "0"), r);
    put("Светло / темно", x[NL["Светло"]] === "" ? "нет данных" : x[NL["Светло"]] === "да" ? "светло" : "темно", r);
    put("Ночь пт/сб", fri ? "ночь пт/сб 21–04" : "остальное время", r);
    const bk = point + "|" + (we ? 1 : 0) + "|" + h, bt = (base[bk] = base[bk] || { min: 0, offers: 0, airport: 0 });
    bt.min += r.min; bt.offers += r.off; bt.airport += r.air;
    tot.min += r.min; tot.offers += r.off; tot.airport += r.air; tot.n++; drivers[String(x[NL["TG ID"]])] = 1;
    const fc = x[NL["Прогноз предл./ч"]];
    if (fc !== "" && fc != null && r.min >= 10) { /* замеры короче 10 мин в проверку точности не берём */ const act = r.off * 60 / r.min; acc.n++; acc.min += r.min; acc.err += Math.abs(Number(fc) - act) * r.min; acc.fc += Number(fc) * r.min; acc.act += act * r.min; }
  }
  const today = navYmd_(new Date()), day = navDay_(today);
  return { ok: true, total: tot, drivers: Object.keys(drivers).length, groups: G, base: base,
    accuracy: acc.min ? { n: acc.n, hours: acc.min / 60, mae: acc.err / acc.min, fc: acc.fc / acc.min, act: acc.act / acc.min } : null,
    today: { date: today, pub: day.pub, eve: day.eve, school: day.school, weekend: day.weekend, events: navEvents_().filter((e) => e.date === today) }, at: new Date().toISOString() };
}
function navStats_(b) { if (!navUser_(b)) return { ok: false, status: "auth" }; return navAnalyse_(); }
// Лист «Navigator-анализ»: таблицы по каждому фактору + графики. Запуск вручную или раз в сутки (installNavReport).
function navReport() {
  const a = navAnalyse_(), ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let s = ss.getSheetByName("Navigator-анализ"); if (!s) s = ss.insertSheet("Navigator-анализ");
  s.getCharts().forEach((c) => s.removeChart(c)); s.clear();
  const t = a.total;
  s.getRange(1, 1, 4, 1).setValues([["Navigator — анализ спроса. Обновлено: " + Utilities.formatDate(new Date(), NAV_TZ, "dd.MM.yyyy HH:mm")],
    ["Всего: " + Math.round(t.min / 6) / 10 + " ч наблюдений, " + t.n + " записей, водителей: " + a.drivers + ". Факторы с наблюдениями меньше 3 ч — мало данных, вывод не делать."],
    ["Предложений в час = все предложения / часы онлайн на точке, включая нулевые замеры. Среднее по всем: " + (t.min ? Math.round(t.offers * 6000 / t.min) / 100 : "—") + "."],
    [a.accuracy ? "Точность прогноза: прогноз " + a.accuracy.fc.toFixed(2) + " / факт " + a.accuracy.act.toFixed(2) + " предл./ч, средняя ошибка " + a.accuracy.mae.toFixed(2) + " (" + a.accuracy.n + " замеров)." : "Точность прогноза: замеров с прогнозом пока нет."]]);
  s.getRange(1, 1).setFontWeight("bold");
  let row = 6, col = 1;
  const order = ["Час суток", "Будни / выходные", "День недели", "Точка", "Погода", "Температура", "Праздники и каникулы", "События", "Ночь пт/сб", "Светло / темно", "Сезон", "Месяц"];
  const wdo = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
  for (const g of order) {
    const m = a.groups[g] || {}; let keys = Object.keys(m);
    keys.sort(g === "День недели" ? (x, y) => wdo.indexOf(x) - wdo.indexOf(y) : (x, y) => x.localeCompare(y, "ru"));
    const vals = [[g, "Предложений/ч", "MUC/ч", "Часов", "Записей"]].concat(keys.map((k) => [k, Math.round(m[k].offers * 6000 / m[k].min) / 100, Math.round(m[k].airport * 6000 / m[k].min) / 100, Math.round(m[k].min / 6) / 10, m[k].n]));
    if (vals.length === 1) vals.push(["нет данных", 0, 0, 0, 0]);
    s.getRange(row, col, vals.length, 5).setValues(vals); s.getRange(row, col, 1, 5).setFontWeight("bold").setBackground("#e8f0e3");
    s.insertChart(s.newChart().setChartType(Charts.ChartType.COLUMN).addRange(s.getRange(row, col, vals.length, 3)).setNumHeaders(1)
      .setPosition(row, col + 6, 0, 0).setOption("title", g + ": предложений и MUC в час").setOption("legend", { position: "bottom" }).setOption("height", 260).setOption("width", 560).build());
    row += Math.max(vals.length, 13) + 2;
  }
  s.setColumnWidth(1, 190);
}
function installNavReport() {                     // один раз запустить в редакторе: анализ обновляется каждый день около 05:00
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "navReport").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("navReport").timeBased().everyDays(1).atHour(5).inTimezone(NAV_TZ).create();
  navReport();
}

// ---- Статистика заказов из Octopy: только индексы откуда/куда, день, час и цена. Имена, адреса, Telegram ID не хранятся
const ORD_HEAD = ["Ключ", "День", "Час", "Цена €", "Откуда", "Куда", "Аэропорт", "Записано"];   // Аэропорт: «в», «из» или пусто
const ordersSh_ = () => sh_("Заказы", ORD_HEAD);
function ordKey_(id, mid) {                       // необратимый ключ: заказ не записывается дважды, водителя по нему не узнать
  let k = P.getProperty("ORD_SECRET"); if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); P.setProperty("ORD_SECRET", k); }
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id + ":" + mid, k)).slice(0, 22);
}
function orders_(b) {
  const id = String(b.tg_id || "").replace(/\D/g, "").slice(0, 20);
  if (!id || b.consent !== true || !Array.isArray(b.items)) return { ok: false };
  if (killed_()) return { ok: false, status: "killed" };
  const own = id === String(P.getProperty("OWNER_CHAT_ID"));   // пока только владелец; остальные — после его слова и галочки водителя
  if (!own) return { ok: false, status: "off" };
  const rows = [], now = new Date();
  b.items.slice(0, 300).forEach((x) => {
    const mid = String(x.m || "").replace(/\D/g, "").slice(0, 15), day = String(x.d || ""), h = Number(x.h);
    if (!mid || !/^20\d\d-\d\d-\d\d$/.test(day) || !(h >= 0 && h <= 23)) return;
    const eur = x.p === null || x.p === "" || x.p === undefined || !(Number(x.p) >= 0 && Number(x.p) <= 2000) ? "" : Math.round(Number(x.p) * 100) / 100;
    const plz = (z) => /^\d{4,5}$/.test(String(z || "")) ? "'" + z : "";
    rows.push([ordKey_(id, mid), "'" + day, Math.floor(h), eur, plz(x.f), plz(x.t), x.a === "to" ? "в" : x.a === "from" ? "из" : "", now]);
  });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let added = 0;
  try {
    const s = ordersSh_(), n = s.getLastRow(), seen = {};
    if (n > 1) s.getRange(2, 1, n - 1, 1).getValues().forEach((r) => { seen[r[0]] = 1; });
    const fresh = rows.filter((r) => !seen[r[0]] && (seen[r[0]] = 1));
    if (fresh.length) s.getRange(n + 1, 1, fresh.length, ORD_HEAD.length).setValues(fresh);
    added = fresh.length;
  } finally { lock.releaseLock(); }
  return { ok: true, added: added };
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
  if (b.type === "access") { const r = accRequest_(b); if (r.status === "ok") pageSave_(b); return out_(r); }
  if (b.type === "nav_login") return out_(navLogin_(b));
  if (b.type === "nav_check") return out_(navCheck_(b));
  if (b.type === "nav_start") return out_(navStart_(b));
  if (b.type === "nav_poll") return out_(navPoll_(b));
  if (b.type === "nav_log") return out_(navLog_(b));
  if (b.type === "nav_del") return out_(navDel_(b));
  if (b.type === "nav_event") return out_(navEvent_(b));
  if (b.type === "nav_events") return out_(navEventList_(b));
  if (b.type === "nav_stats") return out_(navStats_(b));
  if (b.type === "report") return out_(report_(b));
  if (b.type === "orders") return out_(orders_(b));
  if (b.type === "fleet_list") return out_(fleetList_(b));
  if (b.type === "fleet_uber") return out_(fleetUber_(b));
  if (b.type === "fleet_done") return out_(fleetDone_(b));
  if (b.type === "fleet_res") return out_(fleetRes_(b));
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
      api_("answerCallbackQuery", { callback_query_id: c.id, text: done ? "Erledigt" : "Nicht gefunden" });
      api_("editMessageReplyMarkup", { chat_id: c.message.chat.id, message_id: c.message.message_id, reply_markup: { inline_keyboard: [[{ text: cp[0] === "fok" ? "✅ Freigegeben" : "⛔ Gesperrt", callback_data: "x" }]] } });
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
    if (f && pr[1] === String(f.key)) { fleetsSh_().getRange(f.row, 4).setValue(chat); send_(chat, "Fertig: Anfragen neuer Fahrer von „" + f.name + "“ kommen ab jetzt hierher."); }
    else send_(chat, "Der Code passt nicht.");
    return;
  }
  if (m.text.indexOf("/start nav_") === 0) { navBotLogin_(m, navNonce_(m.text.slice(11).trim())); return; }
  if (m.text === "/start quota") { send_(chat, (WED_T[lc] || WED_T.en)[2]); return; }   // теперь бот может писать этому водителю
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

// ---- Разовое отключение фирмы Салама (Q8DVAE) 22.12.2026 00:01, кроме Кирилла (5877227998). Вернуть: salamOn()
const SALAM_ = { code: "Q8DVAE", owner: "8862920027", keep: "5877227998", ids: ["1126662379", "6369983362", "6376252047"] };
function salamSet_(off) {
  const fs = fleetsSh_(), f = fleet_(SALAM_.code); if (!f) return "нет фирмы";
  const key = String(f.key).replace(/^OFF-/, "");
  fs.getRange(f.row, 3).setValue(off ? "OFF-" + key : key);
  fs.getRange(f.row, 4).setValue(off ? "" : SALAM_.owner);
  const st = off ? "blocked" : "ok", ds = driversSh_(), dr = rows_(ds);
  for (let i = 0; i < dr.length; i++) if (dr[i][1] === SALAM_.code && SALAM_.ids.indexOf(String(dr[i][0])) >= 0) ds.getRange(i + 2, 5).setValue(st);
  const as = accSheet_(), ar = rows_(as);
  for (let i = 0; i < ar.length; i++) if (SALAM_.ids.indexOf(String(ar[i][0])) >= 0) as.getRange(i + 2, 6).setValue(st);
  return "ok";
}
function salamOff() {
  const r = salamSet_(true), owner = P.getProperty("OWNER_CHAT_ID");
  if (owner) send_(owner, r === "ok" ? "⛔ Салам и его водители отключены (Кирилл работает). Вернуть — скажи Claude «верни Салама»." : "Отключение Салама не удалось: " + r);
}
function salamOn() { return salamSet_(false); }
function installSalamOff() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === "salamOff").forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("salamOff").timeBased().at(new Date("2026-12-21T23:01:00Z")).create();
}
