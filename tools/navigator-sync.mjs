// Navigator: один исходник (tools/navigator-src) → личные ссылки в public/nav/*.
// Все ссылки получают одну и ту же версию. Запуск: node tools/navigator-sync.mjs
// Новая ссылка: скопировать туда auth.js вручную один раз (папки без auth.js не трогаются), потом запускать скрипт.
import { readdirSync, copyFileSync, statSync, existsSync } from "node:fs";
const src = "tools/navigator-src", dst = "public/nav";
const files = readdirSync(src);
const only = process.argv[2];                                   // например: node tools/navigator-sync.mjs igor-
for (const d of readdirSync(dst)) {
  if (!statSync(`${dst}/${d}`).isDirectory()) continue;
  if (!existsSync(`${dst}/${d}/auth.js`)) continue;              // только ссылки Navigator (зоны и другие страницы не трогаем)
  if (only && !d.startsWith(only)) continue;
  const simple = d.startsWith("igor-");                          // у Игоря простой экран, прежний лежит рядом как old.html
  for (const f of files) copyFileSync(`${src}/${f}`, `${dst}/${d}/${simple && f === "index.html" ? "old.html" : f}`);
  if (simple) for (const f of readdirSync("tools/navigator-simple")) copyFileSync(`tools/navigator-simple/${f}`, `${dst}/${d}/${f}`);
  console.log("обновлено:", `${dst}/${d}/`);
}
