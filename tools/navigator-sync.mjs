// Navigator: один исходник (tools/navigator-src) → личные ссылки в public/nav/*.
// Все ссылки получают одну и ту же версию. Запуск: node tools/navigator-sync.mjs
// Новая ссылка: скопировать туда auth.js вручную один раз (папки без auth.js не трогаются), потом запускать скрипт.
import { readdirSync, copyFileSync, statSync, existsSync } from "node:fs";
const src = "tools/navigator-src", dst = "public/nav";
const files = readdirSync(src);
for (const d of readdirSync(dst)) {
  if (!statSync(`${dst}/${d}`).isDirectory()) continue;
  if (!existsSync(`${dst}/${d}/auth.js`)) continue;              // только ссылки Navigator (зоны и другие страницы не трогаем)
  for (const f of files) copyFileSync(`${src}/${f}`, `${dst}/${d}/${f}`);
  console.log("обновлено:", `${dst}/${d}/`);
}
