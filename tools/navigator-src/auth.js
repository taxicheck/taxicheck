"use strict";
// Вход в Navigator: официальный Telegram Login → сервер TaxiCheck проверяет подпись Telegram и решение Игоря.
(function () {
  const API = "https://script.google.com/macros/s/AKfycbyNZMyH5wZ6bfYBWSS2fMqQX2I8mugu4t9ZHB3BMFZBDE8nLOzMoZKzqrl_OvayQ9bH1w/exec";
  const BOT = "TaxiCheckEU_bot", TK = "navigator-token";
  const $ = (id) => document.getElementById(id);
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
               set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: (k) => { try { localStorage.removeItem(k); } catch (e) {} } };
  const post = (body) => fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }).then((r) => r.json());
  const say = (t) => { $("gateText").textContent = t; };
  const NK = "navigator-nonce";
  let polling = null;
  function showLogin(text) {
    say(text || "Нажмите кнопку — откроется Telegram, там нажмите «Старт» (Start) и вернитесь сюда.");
    $("tgBtn").innerHTML = '<button id="tgGo">Войти через Telegram</button><p><small id="tgAlt"></small></p>';
    $("tgGo").onclick = goTelegram;
    if (ls.get(NK)) startPolling();
  }
  async function goTelegram() {
    const a = new Uint8Array(24); crypto.getRandomValues(a);
    const n = Array.from(a, (x) => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 56]).join("");
    try { const r = await post({ type: "nav_start", nonce: n }); if (!r.ok) throw 0; } catch (e) { return say("Нет связи с сервером. Попробуйте ещё раз."); }
    ls.set(NK, n);
    $("tgAlt").innerHTML = 'Если Telegram не открылся: <a href="https://t.me/' + BOT + '?start=nav_' + n + '">открыть бота</a>';
    say("В Telegram нажмите «Старт» (Start), потом вернитесь сюда — вход произойдёт сам.");
    startPolling();
    location.href = "tg://resolve?domain=" + BOT + "&start=nav_" + n;
  }
  function startPolling() {
    if (polling) return;
    const t0 = Date.now();
    const tick = async () => {
      const n = ls.get(NK);
      if (!n || Date.now() - t0 > 10 * 60 * 1000) return stopPolling();
      try {
        const r = await post({ type: "nav_poll", nonce: n });
        if (r.status === "wait") return;
        stopPolling(); ls.del(NK);
        if (r.token) { ls.set(TK, r.token); return result(r); }
        say("Ссылка входа устарела. Нажмите «Войти через Telegram» ещё раз.");
      } catch (e) {}
    };
    polling = setInterval(tick, 2500); tick();
    document.addEventListener("visibilitychange", () => { if (!document.hidden && polling) tick(); });
  }
  function stopPolling() { if (polling) clearInterval(polling); polling = null; }
  function open(r) {
    window.NAV_UID = r.id;
    $("gate").hidden = true; document.querySelector("main").hidden = false; document.querySelector("nav.nav").hidden = false;
    $("who").textContent = (r.name || "") + (r.admin ? " · админ" : "");
    const s = document.createElement("script"); s.src = window.NAV_APP || "app.js?v=7"; document.body.appendChild(s);
  }
  function result(r) {
    $("gateRetry").hidden = $("gateOut").hidden = true;
    if (r.status === "ok") return open(r);
    if (r.status === "pending") { say("Запрос отправлен Игорю. Как только он нажмёт «Принять», нажмите «Проверить ещё раз»."); $("gateRetry").hidden = $("gateOut").hidden = false; return; }
    if (r.status === "blocked") { say("Доступ закрыт."); $("gateOut").hidden = false; return; }
    if (r.status === "bad_login") return showLogin("Вход не подтверждён Telegram. Попробуйте ещё раз.");
    if (r.status === "killed") return say("Сервис временно выключен.");
    ls.del(TK); showLogin();
  }
  async function start() {
    const q = new URLSearchParams(location.search);
    if (q.get("hash") && q.get("id")) {                    // вернулись из Telegram Login
      const auth = {}; for (const k of ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"]) if (q.get(k) !== null) auth[k] = q.get(k);
      history.replaceState(null, "", location.pathname);
      say("Проверяю вход…");
      try { const r = await post({ type: "nav_login", auth: auth }); if (r.token) ls.set(TK, r.token); return result(r); }
      catch (e) { return say("Нет связи с сервером. Обновите страницу."); }
    }
    const tok = ls.get(TK);
    if (!tok) return showLogin();
    try { result(await post({ type: "nav_check", token: tok })); }
    catch (e) { say("Нет связи с сервером. Обновите страницу."); $("gateRetry").hidden = false; }
  }
  $("gateRetry").onclick = () => { say("Проверяю…"); start(); };
  $("gateOut").onclick = () => { ls.del(TK); showLogin(); };
  start();
})();
