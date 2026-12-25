// 차량 시가표준액(서울 열린데이터광장 OA-22864) → data/vehiclePrice.json
//   node tools/extract/vehicle.mjs <시가표준액(차량).csv> <비영업용 잔가율.xlsx> <그외 차량 잔가율.xlsx> <연도>
// 해마다 1월에 새 파일이 나오면 다시 만든다. 특수차는 잔가율 표가 없어 뺀다.
import { readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const [csv, rate1, rate2, year] = process.argv.slice(2);
if (!year) { console.error("사용: node tools/extract/vehicle.mjs <csv> <비영업용.xlsx> <그외.xlsx> <연도>"); process.exit(2); }

function parseCsv(t) {
  const out = []; let row = [], c = "", q = false;
  const cell = () => { row.push(c.replace(/\s+/g, " ").trim()); c = ""; };
  for (const ch of t) {
    if (ch === '"') q = !q;
    else if (ch === "," && !q) cell();
    else if (ch === "\n" && !q) { cell(); out.push(row); row = []; }
    else c += ch;
  }
  if (c || row.length) { cell(); out.push(row); }
  return out;
}
// xlsx 첫 시트를 글자 표로(압축 풀기만 하면 되는 단순한 파일)
function sheetRows(file) {
  const z = readFileSync(file), F = {};
  let e = z.length - 22; while (e > 0 && z.readUInt32LE(e) !== 0x06054b50) e--;
  let p = z.readUInt32LE(e + 16);
  for (let i = z.readUInt16LE(e + 10); i > 0; i--) {
    const nl = z.readUInt16LE(p + 28), o = z.readUInt32LE(p + 42), name = z.toString("utf8", p + 46, p + 46 + nl);
    const st = o + 30 + z.readUInt16LE(o + 26) + z.readUInt16LE(o + 28), d = z.subarray(st, st + z.readUInt32LE(p + 20));
    if (name.endsWith(".xml")) F[name] = (z.readUInt16LE(p + 10) ? inflateRawSync(d) : d).toString("utf8");
    p += 46 + nl + z.readUInt16LE(p + 30) + z.readUInt16LE(p + 32);
  }
  const ss = [...(F["xl/sharedStrings.xml"] ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join(""));
  return [...F["xl/worksheets/sheet1.xml"].matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) =>
    [...r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => { const v = /<v>([^<]*)/.exec(c[2] ?? "")?.[1]; return v == null ? "" : /t="s"/.test(c[1]) ? ss[v].trim() : Number(v); }));
}
const nums = (r) => r.filter((x) => typeof x === "number").map((x) => Math.round(x * 1000) / 1000);

const rates = {};
for (const r of sheetRows(rate1)) { const k = { "승용(국산)": "승용", "승용(외산)": "승용외산", 승합: "승합", 화물: "화물" }[r[0]]; if (k) rates[k] = nums(r); }
for (const r of sheetRows(rate2)) { const k = { 승용자동차: "영업승용", 승합자동차: "영업승합", 화물자동차: "영업화물", 이륜자동차: "이륜" }[r[0]]; if (k) rates[k] = nums(r); }

const makers = {}, seen = new Set(); let count = 0, skipped = 0, special = 0;
for (const r of parseCsv(new TextDecoder("euc-kr").decode(readFileSync(csv))).slice(1)) {
  if (r.length === 1 && !r[0]) continue;
  const price = Number((r[9] ?? "").replace(/,/g, ""));
  const name = r[5] || r[7];
  if (r[3] === "특수") { special++; continue; }
  if (r.length !== 10 || !(price > 0) || !(name || r[6]) || !["승용", "승합", "화물", "이륜"].includes(r[3])) { skipped++; console.error("건너뜀:", r.join("|").slice(0, 120)); continue; }
  const k = `${r[3]}|${r[2] === "외국산" ? 1 : 0}|${r[4]}`, id = [k, name, r[6], price].join("\t");
  if (seen.has(id)) continue;
  seen.add(id); ((makers[k] ??= {})[name] ??= []).push(r[6], price); count++;
}
const out = {
  _source: `서울특별시 열린데이터광장 '시가표준액(차량)' ${year}년 (행정안전부 차량 시가표준액)`,
  _unit: "기준가격: 천원", _note: "세금용 가격 — 피해액에는 쓰지 않고 참고로만 보인다. 특수차 제외.",
  _fields: "makers['차종|외산여부|제작사'][차명] = [형식, 기준가격, 형식, 기준가격, …], rates[구분][경과연수] = 잔가율",
  year: Number(year), count, rates, makers,
};
writeFileSync(fileURLToPath(new URL("../../data/vehiclePrice.json", import.meta.url)), JSON.stringify(out));
console.log(`${count}행 (건너뜀 ${skipped}, 특수차 ${special} 제외)`, Object.entries(rates).map(([k, v]) => `${k}:${v.length}`).join(" "));
