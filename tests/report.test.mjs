// 화재피해 조사서(재산) 생성 — 제5장 제1절 아파트 예시의 표·합산과 같은지 확인
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calcItem, calcCase } from "../src/engine.js";
import { buildReport, summaryTSV, SECTIONS } from "../src/report.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const D = { rules: load("rules.json"), householdGoods: load("householdGoods.json"), lossRate: load("lossRate.json") };
const ctx = { rules: D.rules, householdGoods: D.householdGoods };

function make(c) {
  const entries = c.items.map((it) => ({ it, r: calcItem(it, ctx) }));
  return buildReport(c, entries, calcCase(c.items, ctx), D);
}

const apt = {
  name: "제5장 아파트", fireDate: "2026-12-23", address: "", items: [
    { category: "building", method: "standard", label: "00층 000호", use: "아파트", struct: "철근콘크리트조 슬래브지붕(고층형)(3)",
      unitPrice: 704, area: 66, elapsed: 10, life: 75, lossTable: "building", lossOption: "B5", lossRate: 40 },
    { category: "facility", method: "simple", unitPrice: 704, area: 66, ratio: 0.05, elapsed: 10, life: 75, lossTable: "facility", lossOption: "F0", lossRate: 100 },
    { category: "householdGoods", method: "simple", houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400, lossTable: "householdGoods", lossOption: "H1", lossRate: 100 },
  ],
};

test("서식 번호 [1]~[8]이 모두 정의됨", () => {
  assert.deepEqual(SECTIONS.map((s) => s.no), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(SECTIONS.find((s) => s.no === 4).tables.length, 2, "가재도구는 간이평가와 개별 두 표");
});

test("제1절 아파트 — 건물 표 한 줄이 예시와 같음", () => {
  const rep = make(apt);
  const b = rep.sections.find((s) => s.no === 1);
  assert.deepEqual(b.tables[0].rows[0], ["구체적", "아파트", "철근콘크리트조 슬래브지붕(고층형)(3)", "66", "704", "10", "75", "89.33", "40", "16,603"]);
  assert.equal(b.total, 16603);
  assert.ok(b.explain[0].lines.some((l) => l.includes("1-(0.8×10/75) = 89.33%")));
});

test("제1절 아파트 — 부대설비 재설비비 2,323천원, 피해액 2,075", () => {
  const rep = make(apt);
  const f = rep.sections.find((s) => s.no === 2);
  assert.deepEqual(f.tables[0].rows[0], ["간이평가", "전기설비와 위생설비", "66", "704", "2,323", "10", "75", "89.33", "100", "2,075"]);
  assert.ok(f.explain[0].lines.some((l) => l.includes("2,323.2천원")));
});

test("제1절 아파트 — 가재도구 간이평가 기준액·가중치", () => {
  const rep = make(apt);
  const g = rep.sections.find((s) => s.no === 4);
  assert.equal(g.tables.length, 1, "간이평가 표만 나옴");
  assert.equal(g.tables[0].cols, 11);
  assert.deepEqual(g.tables[0].rows[0], ["간이평가", "21,125", "10%", "14,835", "30%", "16,196", "20%", "31,386", "40%", "100", "22,357"]);
});

test("제1절 아파트 — 잔존물 41,035 → 4,104, 총 45,139", () => {
  const rep = make(apt);
  assert.equal(rep.debris.base, 41035);
  assert.equal(rep.debris.amount, 4104);
  assert.equal(rep.debris.process, "건물 16,603 + 부대설비 2,075 + 가재도구 22,357 = 41,035천원");
  assert.deepEqual([rep.total.realEstate, rep.total.movable, rep.total.total], [20546, 24593, 45139]);
  assert.ok(rep.total.process[0].includes("18,678 × 1.1 = 20,546"));
});

test("피해가 없는 대상의 서식은 넣지 않고, 전에 받아 둔 공시지가는 적지 않는다", () => {
  const site = { titleIdx: 0, fetchedAt: "2026-12-20T00:00:00Z", titles: [{ dongNm: "101동", mainPurps: "공동주택", strct: "철근콘크리트구조" }], unit: { dongNm: "101동", hoNm: "1203호", area: 84.97 }, land: { price: 2350000, year: "2026" } };
  const rep = make({ name: "빈 사건", items: [], site });
  assert.deepEqual(rep.sections, []);
  assert.deepEqual(rep.info.map(([k]) => k), ["대상명", "화재일", "소재지", "건축물 현황", "전유면적"]);
  assert.ok(!JSON.stringify(rep).includes("공시지가"));
});

test("예술품은 잔존물 산정대상에서 빠지고 동산에 그대로 더함", () => {
  const c = { name: "혼합", items: [
    { category: "furniture", method: "individual", label: "프로젝터", price: 1000, qty: 1, elapsed: 2, life: 5, lossTable: "furniture", lossOption: "U1", lossRate: 100 },
    { category: "artwork", method: "appraisal", label: "서화", value: 5000, qty: 1, lossRate: 100 },
  ] };
  const rep = make(c);
  assert.ok(rep.debris.excludedNote.includes("예술품 5,000"));
  assert.equal(rep.sections.find((s) => s.no === 7).tables[0].rows[0][0], "감정가");
  assert.ok(rep.total.process[1].includes("제외 대상 5,000"));
  const tsv = summaryTSV(rep);
  assert.equal(tsv.split("\n")[0].split("\t").length, 8);
});

test("손해율 조정 사유가 산출과정에 들어감", () => {
  const c = { name: "조정", items: [{ ...apt.items[0], lossRate: 45, lossOption: "B5", lossReason: "천장 일부 철골 노출" }] };
  const rep = make(c);
  const lines = rep.sections[0].explain[0].lines.join("\n");
  assert.ok(lines.includes("기본 40%에서 조정 — 사유: 천장 일부 철골 노출"), lines);
});

test("가재도구 간이평가: 손해율을 비율로 직접 정할 수 있고(제4장) 근거가 산출과정에 들어감", async () => {
  const { checkLossRate } = await import("../src/engine.js");
  const it = { category: "householdGoods", method: "simple", houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400, lossTable: "householdGoods", lossOption: "H5", lossRate: 30, lossReason: "전체 40점 중 12점" };
  const s = make({ name: "비율", items: [it] }).sections[0];
  assert.equal(s.tables[0].rows[0].at(-1), "6,707"); // 22,357 × 30%
  assert.ok(s.explain[0].lines.includes("손해율 30%: 수리할 수 있는 물건의 수량·가격 비율로 정함 — 근거: 전체 40점 중 12점"), s.explain[0].lines.join("\n"));
  const ok = (v) => { const r = checkLossRate(D.lossRate, "householdGoods", "H5", v); return [r.ok, !!r.adjusted]; };
  assert.deepEqual([ok(30), ok(0), ok(101)], [[true, true], [false, false], [false, false]], "근거를 꼭 적게 하고 1~100%만 받는다");
  assert.deepEqual(D.lossRate.householdGoods.options.filter((o) => o.methods).map((o) => [o.id, o.methods.join()]), [["H5", "simple"]]);
});

test("앞 산정방식에서 넣은 값은 조사서에 적히지 않고, 건물 수리비는 '기타'로 구분한다", async () => {
  const { activeItem } = await import("../src/forms.js");
  const old = { category: "machinery", method: "book", label: "선반", value: 100, price: 900, qty: 3, elapsed: 5, elapsedNote: "2020-01-01 ~ 2026-12-20", life: 10, quotes: [111, 222], lossTable: "machinery", lossOption: "M1", lossRate: 100 };
  const s = make({ name: "방식 바꿈", items: [activeItem(old)] }).sections[0];
  assert.deepEqual(s.tables[0].rows[0], ["회계장부", "선반", "", "100", "", "", "", "", "100", "100"]);
  assert.ok(!/견적|경과연수|2020/.test(s.explain[0].lines.join()), s.explain[0].lines.join());
  const b = make({ name: "건물 수리", items: [{ category: "building", method: "repair", label: "창호", quotes: [100, 120], replacementCost: 1000, elapsed: 5, life: 50 }] }).sections[0];
  assert.equal(b.tables[0].rows[0][0], "기타(수리비)");
  assert.ok(b.explain[0].lines.some((l) => l === "감가 여부: 재건축비 1,000천원의 20%인 200천원과 비교"), b.explain[0].lines.join("\n"));
});

test("모든 피해대상·산정방식에서 조사서가 만들어지고 NaN·undefined가 없음", async () => {
  const { CATEGORIES } = await import("../src/forms.js");
  const sample = { unitPrice: 500, area: 20, ratio: 0.1, units: 10, elapsed: 5, life: 40, remainingLife: 10, appraisal: 3000,
    bookValue: 2000, damagedUnits: 3, totalUnits: 10, originalCost: 4000, priceIndexPct: 120, price: 800, qty: 2, value: 1500,
    quotes: [300, 340], replacementCost: 900, houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400,
    annualSales: 120000, turnover: 8, cost: 250, before: 5000, residual: 1200, spec: "규격", year: "2020", use: "용도", struct: "구조" };
  const items = [];
  for (const cat of CATEGORIES) for (const m of cat.methods) {
    const lf = m.fields.find((f) => f.type === "loss");
    const it = { category: cat.id, method: m.id, label: `${cat.name}-${m.name}`, ...sample };
    if (lf) { const o = D.lossRate[lf.table].options[0]; Object.assign(it, { lossTable: lf.table, lossOption: o.id, lossRate: o.value }); }
    else it.lossRate = 100;
    items.push(it);
  }
  const rep = make({ name: "전체", items });
  assert.equal(rep.sections.reduce((a, s) => a + s.tables.reduce((b, t) => b + t.rows.length, 0), 0), items.length, "모든 항목이 표에 들어감");
  const text = JSON.stringify(rep);
  assert.ok(!/NaN|undefined|null/.test(text), text.match(/.{60}(NaN|undefined|null).{20}/)?.[0]);
  assert.equal(rep.summary.rows.length, items.length);
});
