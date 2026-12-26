// 기준표(data/*.json) 검사: node tools/checkData.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const load = (f) => JSON.parse(readFileSync(join(dataDir, f), "utf8"));
let errors = 0;
const fail = (msg) => { errors++; console.error("✗", msg); };
const ok = (msg) => console.log("✓", msg);

// 1) 모든 파일이 JSON으로 읽히는지
const files = readdirSync(dataDir).filter((f) => f.endsWith(".json"));
for (const f of files) {
  try { load(f); } catch (e) { fail(`${f}: JSON 오류 ${e.message}`); }
}
ok(`JSON ${files.length}개 읽기`);

// 2) meta.json에 모든 파일이 등록됐는지
const meta = load("meta.json");
const listed = new Set(meta.files.map((x) => x.file));
for (const f of files) if (f !== "meta.json" && !listed.has(f)) fail(`meta.json에 없음: ${f}`);
for (const x of meta.files) {
  if (x.rows != null) {
    const n = load(x.file).rows.length;
    if (n !== x.rows) fail(`${x.file}: 행 수 ${n} ≠ meta ${x.rows}`);
  }
}
ok("meta.json 등록·행 수");

// 3) 가재도구 가중치 합 = 1, 구간 연속
const hg = load("householdGoods.json");
const wsum = Object.values(hg.weights).reduce((a, b) => a + b, 0);
if (Math.abs(wsum - 1) > 1e-9) fail(`가재도구 가중치 합 ${wsum}`);
for (let i = 1; i < hg.area.length; i++)
  if (hg.area[i].minM2 !== hg.area[i - 1].maxM2) fail(`면적 구간 끊김: ${hg.area[i].label}`);
for (let i = 1; i < hg.price.length; i++)
  if (hg.price[i].minManwon !== hg.price[i - 1].maxManwon) fail(`가격 구간 끊김: ${hg.price[i].label}`);
ok("가재도구 가중치·구간");

// 4) 손해율: 기본값이 조정범위 안
const lr = load("lossRate.json");
for (const [k, t] of Object.entries(lr)) {
  if (k.startsWith("_")) continue;
  for (const o of t.options)
    if (!(o.min <= (o.value ?? o.min) && (o.value ?? o.min) <= o.max)) fail(`손해율 ${k}/${o.id} 범위 밖`);
}
ok("손해율 범위");

// 4-1) 차량 시가표준액: 행 수, 가격 양수, 잔가율은 0~1에서 줄어들기만 함
const vp = load("vehiclePrice.json");
let vn = 0;
for (const [k, names] of Object.entries(vp.makers)) for (const [name, v] of Object.entries(names)) for (let i = 0; i < v.length; i += 2) { vn++; if (!(Number.isInteger(v[i + 1]) && v[i + 1] > 0)) fail(`차량 가격 이상 ${k} ${name} ${v[i]}`); }
if (vn !== vp.count) fail(`차량 행 수 ${vn} ≠ ${vp.count}`);
for (const k of ["승용", "승용외산", "승합", "화물", "영업승용", "영업승합", "영업화물", "이륜"]) {
  const r = vp.rates[k];
  if (!r || r[0] >= 1 || r.at(-1) <= 0 || r.some((x, i) => i && x > r[i - 1])) fail(`차량 잔가율 이상 ${k}`);
}
ok(`차량 시가표준액 ${vn}행·잔가율`);

// 5) 단가표: id 중복 없음, 단가·내용연수 양수
for (const f of ["buildingUnitCost.json", "priceMachinery.json", "priceTools.json", "priceGoods.json"]) {
  const rows = load(f).rows;
  const ids = new Set();
  for (const r of rows) {
    if (ids.has(r.id)) fail(`${f}: id 중복 ${r.id}`);
    ids.add(r.id);
    if (!(r.price > 0)) fail(`${f}: 단가 이상 ${r.id}`);
    if (!(Number.isInteger(r.life) && r.life > 0)) fail(`${f}: 내용연수 이상 ${r.id}`);
  }
  ok(`${f} ${rows.length}행`);
}

// 6) 별표4 예시값 점검 (매뉴얼 원문)
const b4 = load("buildingUnitCost.json").rows;
const find = (use, struct) => b4.find((r) => r.use === use && r.struct === struct);
const spot = [
  ["아파트", "철근콘크리트조 슬래브지붕(고층형)(1)", 954, 50],
  ["점포,상가", "철근콘크리트조 슬래브지붕(치장벽돌벽)(1)", 1178, 50],
  ["일반주택", "목조 목조지붕틀 소골슬레이트잇기(1)", 785, 30],
];
for (const [u, s, p, l] of spot) {
  const r = find(u, s);
  if (!r || r.price !== p || r.life !== l) fail(`별표4 점검 실패: ${u} ${s}`);
}
ok("별표4 표본 점검");

// 7) 별표10 표본
const g = load("priceGoods.json").rows.find((r) => r.item === "에어컨디셔너 벽걸이형 19㎡ (6평) 이하");
if (!g || g.price !== 502 || g.life !== 8) fail("별표10 표본(벽걸이 에어컨) 불일치");
ok("별표10 표본 점검");

console.log(errors ? `\n오류 ${errors}건` : "\n모든 검사 통과");
process.exit(errors ? 1 : 0);
