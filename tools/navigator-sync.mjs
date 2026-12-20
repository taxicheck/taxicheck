// Navigator: один исходник (tools/navigator-src) → личные ссылки в public/nav/*.
// Все ссылки получают одну и ту же версию. Запуск: node tools/navigator-sync.mjs
// Новая ссылка: создать пустую папку public/nav/<имя>-<случайные символы>/ и запустить скрипт.
import { readdirSync, copyFileSync, statSync } from "node:fs";
const src = "tools/navigator-src", dst = "public/nav";
const files = readdirSync(src);
for (const d of readdirSync(dst)) {
  if (!statSync(`${dst}/${d}`).isDirectory()) continue;
  for (const f of files) copyFileSync(`${src}/${f}`, `${dst}/${d}/${f}`);
  console.log("обновлено:", `${dst}/${d}/`);
}
