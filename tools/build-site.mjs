// 앱 배포 묶음 만들기 — sw.js의 오프라인 파일 목록(FILES)에 있는 것만 dist/ 로 복사한다.
// 매뉴얼 PDF·테스트·중계 서버 코드·node_modules는 올리지 않는다.
//   node tools/build-site.mjs        → dist/ (Cloudflare Pages·GitHub Pages에 그대로 올림)
import { readFileSync, mkdirSync, copyFileSync, rmSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist");
const sw = readFileSync(join(root, "sw.js"), "utf8");
const list = JSON.parse(`[${/const FILES = \[([\s\S]*?)\];/.exec(sw)[1].replace(/,\s*$/, "")}]`.replace(/\s+/g, " "));
const files = [...new Set([...list.filter((f) => f !== "./"), "sw.js"])];

const missing = files.filter((f) => !existsSync(join(root, f)));
if (missing.length) { console.error("없는 파일:", missing.join(", ")); process.exit(1); }
rmSync(out, { recursive: true, force: true });
let bytes = 0;
for (const f of files) {
  mkdirSync(dirname(join(out, f)), { recursive: true });
  copyFileSync(join(root, f), join(out, f));
  bytes += statSync(join(root, f)).size;
}
console.log(`dist/ 에 ${files.length}개 파일 (${(bytes / 1024 / 1024).toFixed(1)}MB) — ${/VERSION = "([^"]+)"/.exec(sw)[1]}`);
